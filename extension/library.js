// Kaydedilenler kütüphanesi: Grabbit'e eklenen gönderiler (sadece bu bilgisayarda, IndexedDB).
// Kart tıklanınca gönderi Instagram'da ayrı bir pencerede açılır; indirme oradan elle yapılır.
const $ = (s) => document.querySelector(s);

let items = [];
let user = ""; // seçili hesap ("" = hepsi)
let collection = "";
let tag = ""; // seçili etiket
let paint = ""; // seçim modundaki etiket: açıkken karta tıklamak etiketi ekler/çıkarır
let savedTags = []; // oluşturulan etiketler (oluşturma sırasıyla), chrome.storage "libTags"
let mode = "accounts"; // sol panel: "accounts" (varsayılan) | "hashtags"
let group = ""; // seçili hashtag grubu (grup adı ya da OTHER)
const thumbUrls = new Map(); // shortcode -> blob URL

// ---- Caption hashtag'leri ve ilgili olanları gruplama (tamamen yerel) ----
const OTHER = "\u0000other";
// Her gönderide geçen, konu söylemeyen etiketler: gruplamaya alınmaz.
const GENERIC = new Set(
  ("fyp foryou foryoupage fy fypage viral viralvideo viralreels trending trend explore explorepage explorer reels reel " +
    "reelsinstagram reelsvideo instagram insta instagood instadaily instalike instamood ig igers photooftheday picoftheday " +
    "love like likes follow followme follow4follow like4like l4l f4f tbt video videos new keşfet kesfet kesfetteyim " +
    "keşfetteyim kesfetbeniöne kesfetbenione kesfetedus keşfetedüş beniöneçıkar beniönecıkar keşfetbeniöneçıkar")
    .split(" ")
    .map((s) => fold(s))
);

function fold(s) {
  return String(s)
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

const htCache = new Map(); // shortcode -> { cap, tags }
function hashtagsOf(it) {
  const cap = it.caption || "";
  const c = htCache.get(it.shortcode);
  if (c && c.cap === cap) return c.tags;
  const set = new Set();
  for (const m of cap.matchAll(/#([\p{L}\p{N}_]+)/gu)) {
    const t = fold(m[1]).replace(/_+/g, "");
    if (t.length >= 2 && !/^\d+$/.test(t)) set.add(t);
  }
  const tags = [...set];
  htCache.set(it.shortcode, { cap, tags });
  return tags;
}

// a ile b arasında en fazla 1 harf farkı (ekleme/silme/değiştirme) var mı?
function near1(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

// İki etiketin yazımca akraba olması: çoğul/ek (recipe ~ recipes, yemek ~ yemektarifi), tek harf yazım hatası.
function spellingLink(a, b) {
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length >= 4 && s.length / l.length >= 0.4 && (l.startsWith(s) || l.endsWith(s))) return 0.9;
  if (s.length >= 5 && near1(s, l)) return 0.8;
  return 0;
}

let groupsMemo = { items: null, list: [], of: new Map() };

// Döner: { list: [{ name, members[], n }], of: Map(tag -> grup adı) }
function hashtagGroups() {
  if (groupsMemo.items === items) return groupsMemo;
  const posts = new Map(); // tag -> gönderi sayısı
  let tagged = 0;
  for (const it of items) {
    const ts = hashtagsOf(it);
    if (ts.length) tagged++;
    for (const t of ts) posts.set(t, (posts.get(t) || 0) + 1);
  }
  // Gönderilerin büyük kısmında geçen etiket de konu ayırt etmez.
  const usable = (t) => !GENERIC.has(t) && !(tagged >= 20 && posts.get(t) / tagged > 0.35);
  const tags = [...posts.keys()].filter(usable).sort((a, b) => posts.get(b) - posts.get(a));

  const links = [];
  // 1) Aynı gönderilerde sık birlikte geçenler (konu akrabalığı)
  const pair = new Map();
  for (const it of items) {
    const ts = hashtagsOf(it).filter(usable).sort();
    if (ts.length > 30) continue;
    for (let i = 0; i < ts.length; i++)
      for (let j = i + 1; j < ts.length; j++) {
        const k = ts[i] + "\n" + ts[j];
        pair.set(k, (pair.get(k) || 0) + 1);
      }
  }
  for (const [k, c] of pair) {
    if (c < 2) continue;
    const [a, b] = k.split("\n");
    const jac = c / (posts.get(a) + posts.get(b) - c);
    if (jac >= 0.5) links.push([jac, a, b]);
  }
  // 2) Yazımca akraba olanlar (en sık 1500 etiket içinde)
  const top = tags.slice(0, 1500);
  for (let i = 0; i < top.length; i++)
    for (let j = i + 1; j < top.length; j++) {
      const w = spellingLink(top[i], top[j]);
      if (w) links.push([w, top[i], top[j]]);
    }

  // Güçlü bağdan zayıfa birleştir; grup büyüyüp her şeyi yutmasın diye sınır koy.
  const parent = new Map(tags.map((t) => [t, t]));
  const size = new Map(tags.map((t) => [t, 1]));
  const find = (t) => {
    while (parent.get(t) !== t) {
      parent.set(t, parent.get(parent.get(t)));
      t = parent.get(t);
    }
    return t;
  };
  links.sort((x, y) => y[0] - x[0]);
  for (const [, a, b] of links) {
    const ra = find(a), rb = find(b);
    if (ra === rb || size.get(ra) + size.get(rb) > 15) continue;
    parent.set(rb, ra);
    size.set(ra, size.get(ra) + size.get(rb));
  }

  const byRoot = new Map();
  for (const t of tags) {
    const r = find(t);
    if (!byRoot.has(r)) byRoot.set(r, []);
    byRoot.get(r).push(t); // tags sıklığa göre sıralı: ilk üye en sık olan
  }
  const of = new Map();
  const list = [];
  for (const members of byRoot.values()) {
    const name = members[0];
    for (const t of members) of.set(t, name);
    list.push({ name, members, n: 0 });
  }
  const byName = new Map(list.map((g) => [g.name, g]));
  let other = 0;
  for (const it of items) {
    const gs = new Set(hashtagsOf(it).map((t) => of.get(t)).filter(Boolean));
    if (!gs.size) other++;
    for (const g of gs) byName.get(g).n++;
  }
  list.sort((a, b) => b.n - a.n || b.members.length - a.members.length || a.name.localeCompare(b.name));
  if (other) list.push({ name: OTHER, members: [], n: other });
  return (groupsMemo = { items, list, of });
}

const inGroup = (it, g) => {
  const of = hashtagGroups().of;
  const gs = hashtagsOf(it).map((t) => of.get(t)).filter(Boolean);
  return g === OTHER ? !gs.length : gs.includes(g);
};

const TRASH =
  '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const tagsOf = (it) => (Array.isArray(it.tags) ? it.tags : []);
// Oluşturulan etiketler (sırasıyla) + gönderilerde olup listede olmayanlar (eski veriler).
const allTags = () => {
  const used = counts(tagsOf).map(([t]) => t);
  return savedTags.concat(used.filter((t) => !savedTags.includes(t)));
};
const tagCount = (t) => items.reduce((n, it) => n + (tagsOf(it).includes(t) ? 1 : 0), 0);

async function saveTagList(list) {
  savedTags = list;
  await chrome.storage.local.set({ libTags: list });
}

// Etiket yazımı: boşlukları sadeleştir; aynı etiket farklı büyük/küçük harfle yazılırsa mevcut yazımı kullan.
function cleanTag(s) {
  const t = String(s || "").replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!t) return "";
  return allTags().find((x) => x.toLowerCase() === t.toLowerCase()) || t;
}

async function setTags(sc, update) {
  const local = items.find((it) => it.shortcode === sc);
  if (local) {
    local.tags = update(tagsOf(local)); // anında göster; kalıcı kayıt aşağıda
    render();
  }
  await GrabbitDB.modify([sc], (old) => {
    if (!old) return null;
    const next = update(tagsOf(old));
    return { ...old, tags: next };
  });
  await chrome.storage.local.set({ libRev: Date.now() });
}

const addTag = (sc, raw) => {
  const t = cleanTag(raw);
  if (!t) return;
  return setTags(sc, (tags) => (tags.some((x) => x.toLowerCase() === t.toLowerCase()) ? tags : tags.concat(t)));
};
const removeTag = (sc, t) => setTags(sc, (tags) => tags.filter((x) => x !== t));

async function createTag(raw) {
  const t = cleanTag(raw);
  if (!t) return;
  if (!savedTags.includes(t)) await saveTagList(savedTags.concat(t));
  paint = t; // yeni etiket hemen seçim modunda
  render();
  requestAnimationFrame(() => document.querySelector(`#tagStrip [data-tag="${CSS.escape(t)}"]`)?.scrollIntoView({ inline: "nearest", block: "nearest" }));
}

async function deleteTag(t) {
  const n = tagCount(t);
  if (!confirm(n ? `Delete #${t}? It will be removed from ${n} post${n > 1 ? "s" : ""}.` : `Delete #${t}?`)) return;
  if (paint === t) paint = "";
  if (tag === t) tag = "";
  await saveTagList(savedTags.filter((x) => x !== t));
  const codes = items.filter((it) => tagsOf(it).includes(t)).map((it) => it.shortcode);
  for (const it of items) if (tagsOf(it).includes(t)) it.tags = tagsOf(it).filter((x) => x !== t);
  render();
  if (codes.length) {
    await GrabbitDB.modify(codes, (old) => (old ? { ...old, tags: tagsOf(old).filter((x) => x !== t) } : null));
    await chrome.storage.local.set({ libRev: Date.now() });
  }
}

// Üstteki etiket çubuğu: her etiket bir buton; basınca seçim modu (renkli), sonra tıklanan her gönderiye eklenir.
function renderTagBar() {
  const strip = $("#tagStrip");
  const keep = strip.scrollLeft;
  const tags = allTags();
  strip.replaceChildren(
    ...tags.map((t) => {
      const wrap = document.createElement("span");
      wrap.className = "tb" + (t === paint ? " on" : "");
      wrap.dataset.tag = t;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tb-name";
      b.setAttribute("aria-pressed", t === paint);
      b.title = t === paint ? "Click to finish adding" : `Click, then click posts to add #${t}`;
      const n = document.createElement("span");
      n.className = "tb-n";
      n.textContent = tagCount(t);
      b.append("#" + t, n);
      b.addEventListener("click", () => {
        paint = paint === t ? "" : t;
        render();
      });
      const x = document.createElement("button");
      x.type = "button";
      x.className = "tb-x";
      x.textContent = "×";
      x.title = `Delete #${t}`;
      x.setAttribute("aria-label", x.title);
      x.addEventListener("click", () => deleteTag(t));
      wrap.append(b, x);
      return wrap;
    })
  );
  strip.scrollLeft = keep;
  $("#tagEmpty").hidden = tags.length > 0;
  document.body.classList.toggle("painting", !!paint);
  $("#paintHint").hidden = !paint;
  if (paint) $("#paintTag").textContent = "#" + paint;
  updateArrows();
}

function updateArrows() {
  const s = $("#tagStrip");
  const over = s.scrollWidth > s.clientWidth + 1;
  $("#tagPrev").hidden = $("#tagNext").hidden = !over;
  $("#tagPrev").disabled = s.scrollLeft <= 0;
  $("#tagNext").disabled = s.scrollLeft + s.clientWidth >= s.scrollWidth - 1;
}

const fmtDate = (ms) => (ms ? new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

function thumbUrl(it) {
  if (!it.thumb) return "";
  let u = thumbUrls.get(it.shortcode);
  if (!u) thumbUrls.set(it.shortcode, (u = URL.createObjectURL(it.thumb)));
  return u;
}

function filtered() {
  const q = $("#q").value.trim().toLowerCase();
  const st = $("#status").value;
  return items.filter(
    (it) =>
      (!user || it.username === user) &&
      (!collection || (it.collections || []).includes(collection)) &&
      (!tag || tagsOf(it).includes(tag)) &&
      (!group || inGroup(it, group)) &&
      (st === "all" || it.status === st) &&
      (!q ||
        it.username.toLowerCase().includes(q) ||
        tagsOf(it).some((t) => t.toLowerCase().includes(q.replace(/^#/, ""))) ||
        (it.caption || "").toLowerCase().includes(q))
  );
}

function sorted(list) {
  const [key, dir] = $("#sort").value.split("-");
  const k = dir === "asc" ? 1 : -1;
  if (key === "user") return list.sort((a, b) => a.username.localeCompare(b.username) || b.addedAt - a.addedAt);
  const f = key === "taken" ? (x) => x.takenAt || 0 : (x) => x.addedAt || 0;
  return list.sort((a, b) => k * (f(a) - f(b)));
}

function sideList(el, entries, current, onPick, allLabel, prefix = "", decorate = null) {
  const make = (value, label, n) => {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = value === current ? "on" : "";
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = label;
    const c = document.createElement("span");
    c.className = "n";
    c.textContent = n;
    b.append(name, c);
    if (decorate) decorate(value, b, name);
    b.addEventListener("click", () => onPick(value === current && value ? "" : value));
    li.append(b);
    return li;
  };
  el.replaceChildren(...(allLabel ? [make("", allLabel, items.length)] : []), ...entries.map(([v, n]) => make(v, v === "unknown" && prefix === "@" ? "(unknown)" : prefix + v, n)));
}

function counts(pick) {
  const m = new Map();
  for (const it of items) for (const v of pick(it)) m.set(v, (m.get(v) || 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function renderSide() {
  for (const b of document.querySelectorAll(".seg button")) {
    b.classList.toggle("on", b.dataset.mode === mode);
    b.setAttribute("aria-pressed", b.dataset.mode === mode);
  }
  $("#paneAccounts").hidden = mode !== "accounts";
  $("#paneHashtags").hidden = mode !== "hashtags";
  if (mode === "hashtags") {
    const gs = hashtagGroups().list;
    const info = new Map(gs.map((g) => [g.name, g]));
    sideList($("#groups"), gs.map((g) => [g.name, g.n]), group, (v) => ((group = v), render()), "All posts", "", (v, b, name) => {
      const g = info.get(v);
      if (!g) return;
      if (v === OTHER) {
        name.textContent = "No hashtags";
        b.title = "Posts without (topic) hashtags in their caption";
        return;
      }
      name.textContent = "#" + v;
      if (g.members.length > 1) {
        const more = document.createElement("span");
        more.className = "more";
        more.textContent = "+" + (g.members.length - 1);
        name.append(more);
      }
      b.title = g.members.map((t) => "#" + t).join("  ");
    });
    return;
  }
  sideList($("#users"), counts((it) => [it.username]), user, (v) => ((user = v), render()), "All accounts", "@");
  const tags = counts(tagsOf);
  $("#tagsHead").hidden = !tags.length;
  sideList($("#tags"), tags, tag, (v) => ((tag = v), render()), null, "#");
  const cols = counts((it) => it.collections || []);
  $("#colsHead").hidden = !cols.length;
  sideList($("#cols"), cols, collection, (v) => ((collection = v), render()), null);
}

function openPost(it) {
  chrome.windows.create({ url: it.link, focused: true }).catch(() => window.open(it.link, "_blank"));
}

async function removeItems(codes, confirmText) {
  if (!codes.length || (confirmText && !confirm(confirmText))) return;
  await GrabbitDB.remove(codes);
  await chrome.storage.local.set({ libRev: Date.now() });
}

function card(it) {
  const li = document.createElement("li");
  const has = paint && tagsOf(it).includes(paint);
  li.className = "card" + (it.status === "unsaved" ? " unsaved" : "") + (has ? " picked" : "");

  const a = document.createElement("a");
  a.href = it.link;
  a.target = "_blank";
  a.rel = "noreferrer";
  a.title = paint ? (has ? `Remove #${paint}` : `Add #${paint}`) : "Open the post in a new window";
  a.addEventListener("click", (e) => {
    if (paint) {
      e.preventDefault();
      if (tagsOf(it).includes(paint)) removeTag(it.shortcode, paint);
      else addTag(it.shortcode, paint);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return; // Ctrl+tık: yeni sekme
    e.preventDefault();
    openPost(it);
  });

  const th = document.createElement("div");
  th.className = "thumb";
  const src = thumbUrl(it);
  if (src) {
    const img = document.createElement("img");
    img.src = src;
    img.alt = "";
    img.loading = "lazy";
    th.append(img);
  } else th.textContent = "No preview";

  const info = document.createElement("div");
  info.className = "info";
  const u = document.createElement("div");
  u.className = "user";
  u.textContent = it.username === "unknown" ? "(unknown)" : "@" + it.username;
  const s = document.createElement("div");
  s.className = "sub";
  s.textContent = it.caption ? it.caption.replace(/\s+/g, " ") : it.takenAt ? "Posted " + fmtDate(it.takenAt * 1000) : "";
  s.title = it.caption || "";
  info.append(u, s);
  a.append(th, info);

  const badges = document.createElement("div");
  badges.className = "badges";
  const badge = (text, cls, title) => {
    const b = document.createElement("span");
    b.className = "badge" + (cls ? " " + cls : "");
    b.textContent = text;
    if (title) b.title = title;
    badges.append(b);
  };
  if (it.status === "unsaved") badge("Unsaved", "un", "You removed this from your Instagram saved posts (" + fmtDate(it.statusAt) + ")");
  if (it.type === "video") badge("Video");
  if (it.type === "carousel") badge(`${it.count} items`);

  const del = document.createElement("button");
  del.type = "button";
  del.className = "del";
  del.title = "Remove from Grabbit (doesn't touch Instagram)";
  del.setAttribute("aria-label", del.title);
  del.innerHTML = TRASH;
  del.addEventListener("click", () => removeItems([it.shortcode]));

  if (has) {
    const ok = document.createElement("span");
    ok.className = "check";
    ok.textContent = "✓";
    li.append(ok);
  }
  li.append(a, badges, del, tagRow(it));
  return li;
}

// Kartın altındaki etiketler: tıklayınca o etikete göre süzülür.
function tagRow(it) {
  const row = document.createElement("div");
  row.className = "tags";
  for (const t of tagsOf(it)) {
    const chip = document.createElement("span");
    chip.className = "chip" + (t === tag ? " on" : "");
    const name = document.createElement("button");
    name.type = "button";
    name.textContent = "#" + t;
    name.title = `Show all posts tagged #${t}`;
    name.addEventListener("click", () => {
      tag = tag === t ? "" : t;
      render();
    });
    chip.append(name);
    row.append(chip);
  }
  row.hidden = !row.childElementCount;
  return row;
}

function render() {
  if (paint && !allTags().includes(paint)) paint = "";
  renderSide();
  renderTagBar();
  const list = sorted(filtered());
  $("#empty").hidden = items.length > 0;
  $("#count").textContent = items.length ? `${list.length} of ${items.length} posts` : "";
  const un = items.filter((it) => it.status === "unsaved");
  const rm = $("#removeUnsaved");
  rm.hidden = !un.length;
  rm.textContent = `Remove ${un.length} unsaved from Grabbit`;
  $("#grid").replaceChildren(...list.map(card));
}

async function load() {
  try {
    items = await GrabbitDB.all();
  } catch {
    items = [];
  }
  const live = new Set(items.map((it) => it.shortcode));
  for (const [sc, u] of thumbUrls) {
    if (!live.has(sc)) {
      URL.revokeObjectURL(u);
      thumbUrls.delete(sc);
    }
  }
  if (user && !items.some((it) => it.username === user)) user = "";
  if (tag && !items.some((it) => tagsOf(it).includes(tag))) tag = "";
  if (group && group !== OTHER && !hashtagGroups().list.some((g) => g.name === group)) group = "";
  if (collection && !items.some((it) => (it.collections || []).includes(collection))) collection = "";
  render();
}

function setMode(m) {
  if (m === mode) return;
  mode = m;
  user = tag = collection = group = "";
  chrome.storage.local.set({ libSideMode: m });
  render();
}
for (const b of document.querySelectorAll(".seg button")) b.addEventListener("click", () => setMode(b.dataset.mode));

$("#newTag").addEventListener("submit", (e) => {
  e.preventDefault();
  const inp = $("#newTagName");
  createTag(inp.value);
  inp.value = "";
});
$("#tagPrev").addEventListener("click", () => $("#tagStrip").scrollBy({ left: -$("#tagStrip").clientWidth * 0.7, behavior: "smooth" }));
$("#tagNext").addEventListener("click", () => $("#tagStrip").scrollBy({ left: $("#tagStrip").clientWidth * 0.7, behavior: "smooth" }));
$("#tagStrip").addEventListener("scroll", updateArrows, { passive: true });
window.addEventListener("resize", updateArrows);
$("#paintDone").addEventListener("click", () => ((paint = ""), render()));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && paint) {
    paint = "";
    render();
  }
});

$("#q").addEventListener("input", render);
$("#status").addEventListener("change", render);
$("#sort").addEventListener("change", render);
$("#removeUnsaved").addEventListener("click", () => {
  const codes = items.filter((it) => it.status === "unsaved").map((it) => it.shortcode);
  removeItems(codes, `Remove ${codes.length} posts you unsaved on Instagram from Grabbit?`);
});

let t = 0;
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== "local") return;
  if (ch.libTags) {
    savedTags = Array.isArray(ch.libTags.newValue) ? ch.libTags.newValue : [];
    render();
  }
  if (!ch.libRev) return;
  clearTimeout(t);
  t = setTimeout(load, 200);
});

chrome.storage.local.get(["libSideMode", "libTags"]).then(({ libSideMode, libTags }) => {
  if (libSideMode === "hashtags") mode = "hashtags";
  if (Array.isArray(libTags)) savedTags = libTags;
  load();
});
