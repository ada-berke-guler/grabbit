// Isolated world: Instagram'ın "Kaydedilenler" sayfasında, sadece senin gördüğün küçük bir panel.
// Ekranda o an görünen gönderileri gösterir; düğmeye basınca bunları Grabbit kütüphanesine ekler.
// Instagram'ın DOM'una dokunmaz (kapalı gölge-DOM), ağ isteği yapmaz, kendiliğinden kaydırmaz.
(() => {
  const core = self.grabbitCore;
  if (!core) return;

  // /<kullanıcı>/saved/, /<kullanıcı>/saved/all-posts/, /<kullanıcı>/saved/<koleksiyon>/<id>/ ve /saved/...
  const SAVED_RE = /^(?:\/[A-Za-z0-9._]{1,30})?\/saved(?:\/([^/]+)(?:\/\d+)?)?\/?$/;
  const MIN_TILE = 70;

  const CSS = `
    :host { all: initial; }
    .p { position: fixed; top: 76px; right: 16px; width: 252px; pointer-events: auto;
      background: #fff; color: #160f45; border: 1px solid #e3e0f5; border-radius: 14px;
      box-shadow: 0 10px 30px -10px rgba(60, 30, 200, .45); font: 13px/1.4 system-ui, "Segoe UI", sans-serif;
      overflow: hidden; }
    .h { display: flex; align-items: center; gap: 8px; padding: 9px 10px 9px 12px; }
    .w { font-weight: 800; flex: 1; }
    .sub { color: #6c6896; font-size: 12px; padding: 0 12px 8px; }
    button { all: unset; box-sizing: border-box; cursor: pointer; }
    .min { width: 24px; height: 24px; border-radius: 6px; display: grid; place-items: center; opacity: .7; }
    .min:hover { opacity: 1; background: rgba(91, 52, 240, .12); }
    .g { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; padding: 0 10px; max-height: 300px; overflow-y: auto; }
    .t { position: relative; aspect-ratio: 1; border-radius: 6px; overflow: hidden; background: #eeecfb; }
    .t img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .t.have img { opacity: .45; }
    .ck { position: absolute; right: 3px; top: 3px; width: 18px; height: 18px; border-radius: 50%;
      display: grid; place-items: center; color: #fff; background: #0d8f6b; }
    .go { display: block; width: calc(100% - 20px); margin: 10px; padding: 9px 12px; border-radius: 10px; text-align: center; font-weight: 700; color: #fff;
      background: linear-gradient(135deg, #6c1ff2 0%, #3a3ae0 50%, #0aa8ef 100%); }
    .go[aria-disabled="true"] { opacity: .45; cursor: default; }
    .lib { display: block; width: calc(100% - 20px); margin: -2px 10px 10px; text-align: center; font-size: 12px; font-weight: 600; color: #4f2ff0; }
    .lib:hover { text-decoration: underline; }
    .pill { position: fixed; top: 76px; right: 16px; pointer-events: auto; padding: 8px 14px; border-radius: 999px;
      color: #fff; font: 700 12px/1 system-ui, "Segoe UI", sans-serif;
      background: linear-gradient(135deg, #6c1ff2 0%, #3a3ae0 50%, #0aa8ef 100%); box-shadow: 0 6px 18px -6px rgba(60, 30, 200, .6); }
    .toast { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); max-width: min(420px, 86vw);
      background: #160f45; color: #fff; font: 13px/1.45 system-ui, "Segoe UI", sans-serif;
      padding: 9px 14px; border-radius: 10px; box-shadow: 0 6px 20px rgba(0, 0, 0, .35); pointer-events: none; }
    [hidden] { display: none !important; }
    @media (prefers-color-scheme: dark) {
      .p { background: #100c2b; color: #f1efff; border-color: #2d2763; }
      .t { background: #211c4b; }
      .sub { color: #a7a3d6; }
    }
  `;
  const CHECK =
    '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const MINUS =
    '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 12h12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';

  const ZOOM_IN =
    '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6" fill="none" stroke="currentColor" stroke-width="2"/><path d="m15 15 5 5M8 10.5h5M10.5 8v5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const ZOOM_OUT =
    '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6" fill="none" stroke="currentColor" stroke-width="2"/><path d="m15 15 5 5M8 10.5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

  // Panel boyutu sayfanın yakınlaştırmasından (Ctrl +/−) bağımsız: sayfa zoom'unu tersine çevirip
  // kullanıcının seçtiği ölçeği uygularız.
  const SCALE_MIN = 0.6;
  const SCALE_MAX = 2;
  let pageZoom = 1;
  let uiScale = 1;

  let host, panel, pill, grid, sub, go, lib, toastEl, toastTimer;
  let have = new Set(); // kütüphanedeki shortcode'lar
  let tiles = []; // [{ sc, img }]
  let collapsed = false;
  let enabled = false; // popup'taki "Saved panel" anahtarı
  let busy = false;

  const alive = () => {
    try {
      return !!chrome.runtime.id;
    } catch {
      return false;
    }
  };

  async function send(msg) {
    if (!alive()) throw new Error("reload");
    return chrome.runtime.sendMessage(msg);
  }

  function toast(text) {
    toastEl.textContent = text;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toastEl.hidden = true), 3200);
  }

  function savedRoute() {
    const m = location.pathname.match(SAVED_RE);
    if (!m) return null;
    let collection = "";
    try {
      collection = m[1] ? decodeURIComponent(m[1]) : "";
    } catch {}
    if (collection === "all-posts") collection = "";
    return { collection };
  }

  // Ekranda en az yarısı görünen gönderi kutucukları, soldan sağa / yukarıdan aşağı.
  function visibleTiles() {
    const out = [];
    const seen = new Set();
    for (const a of document.querySelectorAll('main a[href*="/p/"], main a[href*="/reel/"]')) {
      const sc = core.linkShortcode(a);
      if (!sc || seen.has(sc)) continue;
      const r = a.getBoundingClientRect();
      if (r.width < MIN_TILE || r.height < MIN_TILE) continue;
      const visH = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      if (visH < r.height / 2) continue;
      seen.add(sc);
      const img = a.querySelector("img");
      out.push({ sc, img: img ? img.currentSrc || img.src : "", top: Math.round(r.top), left: r.left });
    }
    out.sort((x, y) => x.top - y.top || x.left - y.left);
    return out;
  }

  function entryFor(t, collection) {
    const s = core.postSetFor(t.sc);
    if (!s) return { shortcode: t.sc, username: "unknown", thumbUrl: t.img, collection, type: "image", count: 1 };
    const first = s.items[0] || {};
    return {
      shortcode: s.shortcode,
      mediaId: s.mediaId,
      username: s.username,
      takenAt: s.takenAt,
      caption: String(s.caption || "").slice(0, 2000),
      type: s.items.length > 1 ? "carousel" : first.type === "video" ? "video" : "image",
      count: s.items.length,
      thumbUrl: first.thumb || (first.cover && first.cover.url) || (first.type === "image" ? first.url : "") || t.img,
      collection,
    };
  }

  // ---------- Çizim ----------
  let lastKey = "";
  function draw() {
    if (!alive()) {
      if (host) host.remove();
      return;
    }
    const r = enabled ? savedRoute() : null;
    if (!r) {
      if (host) host.style.display = "none";
      return;
    }
    mount();
    host.style.display = "";
    tiles = visibleTiles();
    const fresh = tiles.filter((t) => !have.has(t.sc));

    panel.hidden = collapsed;
    pill.hidden = !collapsed;
    pill.textContent = fresh.length ? `Grabbit · ${fresh.length} new` : "Grabbit";

    const key = tiles.map((t) => t.sc + (have.has(t.sc) ? "1" : "0")).join(",") + "|" + busy;
    if (key === lastKey) return;
    lastKey = key;

    grid.replaceChildren(
      ...tiles.map((t) => {
        const d = document.createElement("div");
        d.className = "t" + (have.has(t.sc) ? " have" : "");
        d.title = have.has(t.sc) ? "Already in Grabbit" : "Not in Grabbit yet";
        if (t.img) {
          const i = document.createElement("img");
          i.src = t.img;
          i.alt = "";
          d.append(i);
        }
        if (have.has(t.sc)) {
          const c = document.createElement("span");
          c.className = "ck";
          c.innerHTML = CHECK;
          d.append(c);
        }
        return d;
      })
    );
    sub.textContent = tiles.length
      ? `${tiles.length} on screen · ${fresh.length} new`
      : "Open a collection (e.g. All posts) to see posts here.";
    go.textContent = busy ? "Saving…" : fresh.length ? `Save ${fresh.length} to Grabbit` : "All on screen are in Grabbit";
    go.setAttribute("aria-disabled", String(busy || !fresh.length));
    lib.textContent = `Open library (${have.size})`;
  }

  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      draw();
    }, 150);
  }

  async function refreshKeys() {
    try {
      const res = await send({ type: "grabbit:libKeys" });
      if (res && res.ok) have = new Set(res.keys);
    } catch {}
    lastKey = "";
    schedule();
  }

  async function saveVisible() {
    if (busy) return;
    const r = savedRoute();
    const fresh = tiles.filter((t) => !have.has(t.sc));
    if (!r || !fresh.length) return;
    busy = true;
    draw();
    try {
      const entries = fresh.map((t) => entryFor(t, r.collection));
      const res = await send({ type: "grabbit:libAdd", entries });
      if (!res || !res.ok) throw new Error((res && res.error) || "failed");
      for (const e of entries) have.add(e.shortcode);
      const unknown = entries.filter((e) => e.username === "unknown").length;
      toast(`Saved ${entries.length} to Grabbit.` + (unknown ? ` (${unknown} without data yet; their username fills in later.)` : ""));
    } catch (e) {
      toast(e && e.message === "reload" ? "Grabbit was updated; refresh the page once (F5)." : "Couldn't save. Try again.");
    } finally {
      busy = false;
      lastKey = "";
      draw();
    }
  }

  // ---------- Başlangıç ----------
  function mount() {
    if (host) return;
    host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483645;";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>${CSS}</style>
      <section class="p" aria-label="Grabbit">
        <div class="h"><span class="w">Grabbit</span><button class="min zo" type="button" title="Smaller" aria-label="Smaller panel">${ZOOM_OUT}</button><button class="min zi" type="button" title="Bigger" aria-label="Bigger panel">${ZOOM_IN}</button><button class="min mn" type="button" title="Minimize" aria-label="Minimize">${MINUS}</button></div>
        <div class="sub"></div>
        <div class="g"></div>
        <button class="go" type="button"></button>
        <button class="lib" type="button"></button>
      </section>
      <button class="pill" type="button" hidden></button>
      <div class="toast" role="status" hidden></div>`;
    panel = root.querySelector(".p");
    pill = root.querySelector(".pill");
    grid = root.querySelector(".g");
    sub = root.querySelector(".sub");
    go = root.querySelector(".go");
    lib = root.querySelector(".lib");
    toastEl = root.querySelector(".toast");

    const setCollapsed = (v) => {
      collapsed = v;
      chrome.storage.local.set({ savedPanelMin: v }).catch(() => {});
      draw();
    };
    root.querySelector(".mn").addEventListener("click", () => setCollapsed(true));
    const step = (d) => {
      uiScale = Math.round(Math.min(SCALE_MAX, Math.max(SCALE_MIN, uiScale + d)) * 10) / 10;
      chrome.storage.local.set({ savedPanelScale: uiScale }).catch(() => {});
      applyScale();
    };
    root.querySelector(".zo").addEventListener("click", () => step(-0.1));
    root.querySelector(".zi").addEventListener("click", () => step(0.1));
    applyScale();
    pill.addEventListener("click", () => setCollapsed(false));
    go.addEventListener("click", saveVisible);
    lib.addEventListener("click", () => send({ type: "grabbit:openLibrary" }).catch(() => toast("Refresh the page once (F5).")));
    document.documentElement.append(host);
  }

  function applyScale() {
    if (!panel) return;
    const z = String(uiScale / (pageZoom || 1));
    for (const el of [panel, pill, toastEl]) el.style.zoom = z;
    const pct = Math.round(uiScale * 100) + "%";
    panel.querySelector(".zo").title = `Smaller (${pct})`;
    panel.querySelector(".zi").title = `Bigger (${pct})`;
  }

  async function refreshZoom() {
    try {
      const res = await send({ type: "grabbit:getZoom" });
      if (res && res.ok && res.zoom > 0) pageZoom = res.zoom;
    } catch {}
    applyScale();
  }

  function start() {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === "grabbit:zoom" && msg.zoom > 0) {
        pageZoom = msg.zoom;
        applyScale();
      }
    });
    refreshZoom();
    addEventListener("scroll", schedule, { capture: true, passive: true });
    addEventListener("resize", schedule, { passive: true });
    addEventListener("popstate", schedule);
    new MutationObserver(schedule).observe(document.body || document.documentElement, { childList: true, subtree: true });
    chrome.storage.local.get({ savedPanelOn: false, savedPanelMin: false, savedPanelScale: 1 }).then((st) => {
      enabled = !!st.savedPanelOn;
      collapsed = !!st.savedPanelMin;
      const s = Number(st.savedPanelScale);
      uiScale = s >= SCALE_MIN && s <= SCALE_MAX ? s : 1;
      applyScale();
      schedule();
    }, () => {});
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== "local") return;
      if (ch.libRev) refreshKeys();
      if (ch.savedPanelOn) {
        enabled = !!ch.savedPanelOn.newValue;
        if (enabled) collapsed = false; // açılınca küçültülmüş değil, tam panel çıksın
        lastKey = "";
        schedule();
      }
    });
    refreshKeys();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
