// Isolated world: sayfaya gömülü JSON'u ve inject.js'in ilettiği yanıtları tarar.
// Post, story/highlight ve profil verilerini hafızada tutar; popup sorunca açık olanı döner.
// Hiçbir ağ isteği yapmaz.
(() => {
  const TAG = "__grabbit_resp";
  const SAVE_TAG = "__grabbit_save";
  const PROTOCOL = 4; // popup.js ile aynı olmalı; mesaj biçimi değişince artır.
  const MAX = 300;
  const posts = new Map(); // shortcode -> post
  const reels = new Map(); // "u:<username>" | "h:<highlightId>" -> story seti
  const profiles = new Map(); // username (küçük harf) -> profil fotoğrafı
  const scanned = new WeakSet();

  function remember(map, key, value) {
    map.delete(key);
    map.set(key, value);
    while (map.size > MAX) map.delete(map.keys().next().value);
  }

  // ---------- JSON ayrıştırma ----------
  function parseMany(text) {
    if (typeof text !== "string") return [];
    let t = text.trim();
    if (t.startsWith("for (;;);")) t = t.slice(9);
    try {
      return [JSON.parse(t)];
    } catch {}
    const out = [];
    for (const line of t.split("\n")) {
      const l = line.trim();
      if (!l) continue;
      try {
        out.push(JSON.parse(l));
      } catch {}
    }
    return out;
  }

  // ---------- Kalite seçimi ----------
  const area = (o) => (o.width || 0) * (o.height || 0);

  function best(list) {
    let b = null;
    for (const c of list || []) {
      if (!c || !c.url) continue;
      if (!b || area(c) > area(b)) b = c;
    }
    return b;
  }

  function thumbOf(cands) {
    const s = (cands || []).filter((c) => c && c.url).sort((a, b) => area(a) - area(b));
    const pick = s.find((c) => (c.width || 0) >= 240) || s[s.length - 1];
    return pick ? pick.url : null;
  }

  function extOf(url, fallback) {
    try {
      const m = new URL(url).pathname.match(/\.([a-z0-9]{2,5})$/i);
      if (m) {
        const e = m[1].toLowerCase();
        if (e === "jpeg") return "jpg";
        if (["jpg", "png", "webp", "heic", "mp4", "mov"].includes(e)) return e;
      }
    } catch {}
    return fallback;
  }

  // Videonun kapak fotoğrafı: sayfanın zaten yüklediği en büyük görsel aday.
  const coverOf = (c) => (c ? { url: c.url, width: c.width || 0, height: c.height || 0, ext: extOf(c.url, "jpg") } : null);

  const mediaId = (m) => String(m.pk || String(m.id || "").split("_")[0] || "");

  // ---------- Yeni format (api/v1, xdt_*) ----------
  function itemFromV1(m) {
    const imgs = (m.image_versions2 && m.image_versions2.candidates) || [];
    const base = { id: mediaId(m), takenAt: m.taken_at || null, thumb: thumbOf(imgs) };
    const v = best(m.video_versions);
    const i = best(imgs);
    if (v) {
      return {
        ...base,
        type: "video",
        url: v.url,
        width: v.width || m.original_width || 0,
        height: v.height || m.original_height || 0,
        ext: extOf(v.url, "mp4"),
        cover: coverOf(i),
      };
    }
    if (i) return { ...base, type: "image", url: i.url, width: i.width || 0, height: i.height || 0, ext: extOf(i.url, "jpg") };
    return null;
  }

  function fromV1(n) {
    const children = Array.isArray(n.carousel_media) && n.carousel_media.length ? n.carousel_media : [n];
    const items = children.map(itemFromV1).filter(Boolean);
    if (!items.length) return null;
    const user = n.user || n.owner || {};
    return {
      shortcode: n.code,
      mediaId: mediaId(n),
      saved: typeof n.has_viewer_saved === "boolean" ? n.has_viewer_saved : undefined,
      username: user.username || "unknown",
      takenAt: n.taken_at || null,
      caption: (n.caption && n.caption.text) || "",
      items,
    };
  }

  // ---------- Eski format (shortcode_media) ----------
  function itemFromLegacy(n) {
    const res = (n.display_resources || []).map((r) => ({ url: r.src, width: r.config_width, height: r.config_height }));
    const dim = n.dimensions || {};
    const img = best(res) || (n.display_url ? { url: n.display_url, width: dim.width, height: dim.height } : null);
    const base = { id: String(n.id || ""), takenAt: n.taken_at_timestamp || null, thumb: thumbOf(res) || n.display_url || null };
    if (n.is_video && n.video_url) {
      return { ...base, type: "video", url: n.video_url, width: dim.width || 0, height: dim.height || 0, ext: extOf(n.video_url, "mp4"), cover: coverOf(img) };
    }
    if (img) return { ...base, type: "image", url: img.url, width: img.width || 0, height: img.height || 0, ext: extOf(img.url, "jpg") };
    return null;
  }

  function fromLegacy(n) {
    const edges = n.edge_sidecar_to_children && n.edge_sidecar_to_children.edges;
    const children = Array.isArray(edges) && edges.length ? edges.map((e) => e && e.node).filter(Boolean) : [n];
    const items = children.map(itemFromLegacy).filter(Boolean);
    if (!items.length) return null;
    const owner = n.owner || {};
    const capEdges = n.edge_media_to_caption && n.edge_media_to_caption.edges;
    const caption = (Array.isArray(capEdges) && capEdges[0] && capEdges[0].node && capEdges[0].node.text) || "";
    return {
      shortcode: n.shortcode,
      mediaId: String(n.id || ""),
      saved: typeof n.viewer_has_saved === "boolean" ? n.viewer_has_saved : undefined,
      username: owner.username || "unknown", takenAt: n.taken_at_timestamp || null, caption, items };
  }

  // ---------- Story / highlight ----------
  function isReel(o) {
    if (!Array.isArray(o.items) || !o.items.length || !(o.user || o.owner)) return false;
    if (!o.items.some((x) => x && (x.image_versions2 || x.video_versions))) return false;
    return !!(o.reel_type || o.expiring_at != null || o.latest_reel_media != null || /^highlight:/.test(String(o.id || "")));
  }

  function fromReel(o) {
    const user = o.user || o.owner || {};
    const id = String(o.id || "");
    const isHighlight = /^highlight:/.test(id) || o.reel_type === "highlight_reel";
    const items = o.items.map(itemFromV1).filter(Boolean);
    if (!items.length || (!isHighlight && !user.username)) return null;
    return {
      kind: isHighlight ? "highlight" : "story",
      key: isHighlight ? "h:" + id.replace(/^highlight:/, "") : "u:" + user.username.toLowerCase(),
      username: user.username || "unknown",
      title: isHighlight ? o.title || "" : "",
      items,
    };
  }

  function storeReel(r) {
    if (!r) return;
    const old = reels.get(r.key);
    if (old) {
      // Yeni gelen öğeler öncelikli; eskilerden eksik olanları koru.
      const ids = new Set(r.items.map((i) => i.id));
      const merged = r.items.concat(old.items.filter((i) => !ids.has(i.id)));
      merged.sort((a, b) => (a.takenAt || 0) - (b.takenAt || 0));
      r.items = merged;
      if (!r.title && old.title) r.title = old.title;
      if (r.username === "unknown") r.username = old.username;
    }
    remember(reels, r.key, r);
  }

  // ---------- Profil fotoğrafı ----------
  function storeProfile(o) {
    const cands = [];
    if (o.hd_profile_pic_url_info && o.hd_profile_pic_url_info.url) cands.push(o.hd_profile_pic_url_info);
    if (Array.isArray(o.hd_profile_pic_versions)) cands.push(...o.hd_profile_pic_versions);
    if (o.profile_pic_url_hd) cands.push({ url: o.profile_pic_url_hd, width: 0, height: 0 });
    const hd = best(cands);
    const key = o.username.toLowerCase();
    const old = profiles.get(key);
    if (hd) {
      remember(profiles, key, { username: o.username, url: hd.url, width: hd.width || 0, height: hd.height || 0, hd: true });
    } else if (o.profile_pic_url && (!old || !old.hd)) {
      remember(profiles, key, { username: o.username, url: o.profile_pic_url, width: 0, height: 0, hd: false });
    }
  }

  // ---------- Post hafızası ----------
  const score = (p) => p.items.length * 10 + p.items.filter((i) => i.type === "video").length;

  // Kütüphanedeki gönderilerin "hâlâ kayıtlı mı" bilgisini arka plana toplu bildir.
  // (Sadece sayfanın zaten yüklediği veriden; liste baştan sona kaydırılmak zorunda değil.)
  const sentSaved = new Map(); // shortcode -> son bildirilen saved
  let statusQueue = [];
  let statusTimer = 0;

  function sendStatus(list) {
    try {
      if (!chrome.runtime.id) return;
      chrome.runtime.sendMessage({ type: "grabbit:libStatus", list }).catch(() => {});
    } catch {}
  }

  function queueStatus(p) {
    if (typeof p.saved !== "boolean" || sentSaved.get(p.shortcode) === p.saved) return;
    sentSaved.set(p.shortcode, p.saved);
    statusQueue.push({ shortcode: p.shortcode, mediaId: p.mediaId, saved: p.saved, username: p.username });
    if (statusTimer) return;
    statusTimer = setTimeout(() => {
      statusTimer = 0;
      const list = statusQueue;
      statusQueue = [];
      sendStatus(list);
    }, 1500);
  }

  function storePost(p) {
    if (!p || !p.shortcode) return;
    queueStatus(p);
    const old = posts.get(p.shortcode);
    if (old && score(old) > score(p)) {
      if (old.username === "unknown" && p.username !== "unknown") old.username = p.username;
      if (typeof p.saved === "boolean") old.saved = p.saved;
      if (!old.mediaId && p.mediaId) old.mediaId = p.mediaId;
      if (!old.caption && p.caption) old.caption = p.caption;
      return;
    }
    if (old) {
      if (p.username === "unknown" && old.username !== "unknown") p.username = old.username;
      if (!p.caption && old.caption) p.caption = old.caption;
      if (typeof p.saved !== "boolean") p.saved = old.saved;
      if (!p.mediaId) p.mediaId = old.mediaId;
    }
    remember(posts, p.shortcode, p);
  }

  function walk(root) {
    const stack = [root];
    let steps = 0;
    while (stack.length && steps++ < 500000) {
      const o = stack.pop();
      if (!o || typeof o !== "object") continue;
      if (Array.isArray(o)) {
        for (const x of o) if (x && typeof x === "object") stack.push(x);
        continue;
      }
      if (isReel(o)) {
        storeReel(fromReel(o));
        continue;
      }
      if (typeof o.code === "string" && (o.image_versions2 || o.video_versions || o.carousel_media)) {
        storePost(fromV1(o));
        continue;
      }
      if (typeof o.shortcode === "string" && (o.display_url || o.video_url || o.edge_sidecar_to_children)) {
        storePost(fromLegacy(o));
        continue;
      }
      if (typeof o.username === "string" && (o.hd_profile_pic_url_info || o.profile_pic_url_hd || o.hd_profile_pic_versions)) {
        storeProfile(o);
      }
      for (const k in o) {
        const v = o[k];
        if (v && typeof v === "object") stack.push(v);
      }
    }
  }

  const ingest = (text) => {
    for (const obj of parseMany(text)) walk(obj);
  };

  function scanScripts() {
    for (const s of document.querySelectorAll('script[type="application/json"]')) {
      if (scanned.has(s)) continue;
      scanned.add(s);
      const t = s.textContent;
      if (t && /image_versions2|video_versions|display_url|profile_pic_url/.test(t)) ingest(t);
    }
  }

  // ---------- Sayfada ne açık? ----------
  const SC_RE = /\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,})/;
  const RESERVED = new Set(
    "explore reels direct accounts stories p reel tv about legal developer emails challenge session web api graphql ajax static data privacy terms nametag directory your_activity notifications create qp oauth lite topics locations".split(" ")
  );

  const shortcodeFromPath = (path) => {
    const m = (path || "").match(SC_RE);
    return m ? m[1] : null;
  };

  function linkShortcode(a) {
    try {
      return shortcodeFromPath(new URL(a.getAttribute("href"), location.href).pathname);
    } catch {
      return null;
    }
  }

  // Bir <article> (akıştaki post) içindeki postun shortcode'u (sadece DOM okunur).
  function articleShortcode(art) {
    for (const t of art.querySelectorAll("a time")) {
      const sc = linkShortcode(t.closest("a"));
      if (sc) return sc;
    }
    for (const a of art.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]')) {
      const sc = linkShortcode(a);
      if (sc) return sc;
    }
    return null;
  }

  // Ana akışta: ekranda en çok görünen postun shortcode'u.
  function visibleShortcode() {
    const vh = window.innerHeight;
    let bestSc = null;
    let bestVis = 0;
    for (const art of document.querySelectorAll("article")) {
      const r = art.getBoundingClientRect();
      const vis = Math.min(r.bottom, vh) - Math.max(r.top, 0);
      if (vis <= bestVis) continue;
      const sc = articleShortcode(art);
      if (sc) {
        bestVis = vis;
        bestSc = sc;
      }
    }
    return bestSc;
  }

  function route() {
    const path = location.pathname;
    const params = new URLSearchParams(location.search);
    const fromParam = (params.get("story_media_id") || "").split("_")[0] || null;
    let m;
    if ((m = path.match(/^\/stories\/highlights\/(\d+)/))) return { type: "highlight", key: "h:" + m[1], current: fromParam };
    if ((m = path.match(/^\/stories\/([^/]+)\/?(\d+)?/))) return { type: "story", key: "u:" + m[1].toLowerCase(), current: m[2] || fromParam };
    const sc = shortcodeFromPath(path);
    if (sc) return { type: "post", shortcode: sc };
    if ((m = path.match(/^\/([A-Za-z0-9._]{1,30})\/?(?:(?:reels|tagged|saved|igtv|featured)\/?)?$/)) && !RESERVED.has(m[1].toLowerCase())) {
      return { type: "profile", username: m[1] };
    }
    return { type: "feed" };
  }

  const postSet = (p) => ({
    kind: "post",
    key: p.shortcode,
    shortcode: p.shortcode,
    mediaId: p.mediaId || "",
    username: p.username,
    takenAt: p.takenAt,
    caption: p.caption || "",
    link: `https://www.instagram.com/p/${p.shortcode}/`,
    items: p.items,
  });

  // wanted: post üstündeki butondan gelen shortcode (varsa o post döner).
  function currentSet(wanted) {
    if (wanted) {
      const p = posts.get(wanted);
      return p ? { ok: true, set: postSet(p) } : { ok: false, reason: "no-data", route: "post" };
    }
    const r = route();
    if (r.type === "highlight" || r.type === "story") {
      const reel = reels.get(r.key);
      if (!reel) return { ok: false, reason: "no-data", route: r.type };
      return { ok: true, set: { ...reel, currentId: r.current || null, link: location.origin + location.pathname } };
    }
    if (r.type === "profile") {
      const p = profiles.get(r.username.toLowerCase());
      if (!p) return { ok: false, reason: "no-data", route: "profile" };
      return {
        ok: true,
        set: {
          kind: "profile",
          key: "profile:" + p.username,
          username: p.username,
          hd: p.hd,
          link: `https://www.instagram.com/${p.username}/`,
          items: [{ id: "profile", type: "image", url: p.url, width: p.width, height: p.height, ext: extOf(p.url, "jpg"), thumb: p.url }],
        },
      };
    }
    const sc = r.type === "post" ? r.shortcode : visibleShortcode();
    if (!sc) return { ok: false, reason: "no-post", route: r.type };
    const p = posts.get(sc);
    if (!p) return { ok: false, reason: "no-data", route: "post" };
    return { ok: true, set: postSet(p) };
  }

  // ---------- Dinleyiciler ----------
  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data) return;
    if (e.data[SAVE_TAG] === true) {
      const id = String(e.data.mediaId || "");
      if (!/^\d{3,30}$/.test(id)) return;
      const saved = !!e.data.saved;
      let shortcode = null;
      for (const p of posts.values()) {
        if (p.mediaId === id) {
          p.saved = saved;
          shortcode = p.shortcode;
          sentSaved.set(shortcode, saved);
          break;
        }
      }
      sendStatus([{ shortcode, mediaId: id, saved }]);
      return;
    }
    if (e.data[TAG] !== true) return;
    ingest(e.data.text);
  });

  document.addEventListener("DOMContentLoaded", scanScripts);
  window.addEventListener("load", scanScripts);

  chrome.runtime.onMessage.addListener((msg, _sender, send) => {
    if (!msg || msg.type !== "grabbit:getPost") return;
    scanScripts();
    const wanted = typeof msg.shortcode === "string" ? msg.shortcode : null;
    send({ ...currentSet(wanted), protocol: PROTOCOL });
  });

  // overlay.js (aynı izole dünya) için küçük arayüz; sayfa bunu göremez.
  self.grabbitCore = {
    route,
    articleShortcode,
    linkShortcode,
    postSetFor(sc) {
      scanScripts();
      const p = posts.get(sc);
      return p ? postSet(p) : null;
    },
  };
})();
