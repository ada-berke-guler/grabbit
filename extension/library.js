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
let selecting = false; // çoklu seçim modu
const picked = new Set(); // seçili shortcode'lar
let lastPick = ""; // Shift+tık aralığının başlangıcı
let view = []; // süzülmüş ve sıralanmış liste (ekrana parça parça çizilir)
const PAGE = 60;
let shown = PAGE; // view'in ne kadarı çizildi
let viewKey = ""; // süzgeç değişince baştan başla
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

let groupsMemo = { items: null, sig: "", list: [], of: new Map() };

// Döner: { list: [{ name, members[], n }], of: Map(tag -> grup adı) }
function hashtagGroups() {
  if (groupsMemo.items === items) return groupsMemo;
  // Gruplama sadece açıklamalara bağlı: etiket/durum değişince yeniden hesaplama.
  const sig = items.map((it) => it.shortcode + ":" + (it.caption || "").length).join();
  if (groupsMemo.sig === sig) {
    groupsMemo.items = items;
    return groupsMemo;
  }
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
  return (groupsMemo = { items, sig, list, of });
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

// Kayıtları önce ekranda, sonra veritabanında günceller. change(kayıt) -> değişen alanlar.
async function edit(codes, change) {
  const want = new Set(codes);
  for (const it of items) if (want.has(it.shortcode)) Object.assign(it, change(it));
  render();
  await GrabbitDB.modify([...want], (old) => (old ? { ...old, ...change(old) } : null));
  await chrome.storage.local.set({ libRev: Date.now() });
}

const addTag = (codes, t) => edit(codes, (it) => ({ tags: GrabbitLib.addTag(tagsOf(it), t) }));
const removeTag = (codes, t) => edit(codes, (it) => ({ tags: GrabbitLib.dropTag(tagsOf(it), t) }));
const codesWith = (t) => items.filter((it) => tagsOf(it).includes(t)).map((it) => it.shortcode);

async function createTag(raw) {
  const t = cleanTag(raw);
  if (!t) return;
  if (!savedTags.includes(t)) await saveTagList(savedTags.concat(t));
  endSelect();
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
  await removeTag(codesWith(t), t);
}

// Yeniden adlandır; yazılan ad başka bir etiketse ikisini birleştir.
async function renameTag(from) {
  const raw = prompt(`Rename #${from} to:\n(Type the name of another tag to merge them.)`, from);
  if (raw === null) return;
  const typed = String(raw).replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, GrabbitLib.TAG_MAX);
  if (!typed || typed === from) return;
  const other = allTags().find((x) => x !== from && GrabbitLib.sameTag(x, typed));
  const to = other || typed;
  const codes = codesWith(from);
  if (other && !confirm(`#${other} already exists. Merge #${from} (${codes.length} post${codes.length === 1 ? "" : "s"}) into it? This can't be undone.`)) return;
  if (paint === from) paint = to;
  if (tag === from) tag = to;
  await saveTagList(GrabbitLib.renameTag(allTags(), from, to));
  await edit(codes, (it) => ({ tags: GrabbitLib.renameTag(tagsOf(it), from, to) }));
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
        endSelect();
        paint = paint === t ? "" : t;
        render();
      });
      const r = document.createElement("button");
      r.type = "button";
      r.className = "tb-x";
      r.textContent = "✎";
      r.title = `Rename or merge #${t}`;
      r.setAttribute("aria-label", r.title);
      r.addEventListener("click", () => renameTag(t));
      const x = document.createElement("button");
      x.type = "button";
      x.className = "tb-x";
      x.textContent = "×";
      x.title = `Delete #${t}`;
      x.setAttribute("aria-label", x.title);
      x.addEventListener("click", () => deleteTag(t));
      wrap.append(b, r, x);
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
  const type = $("#type").value;
  return items.filter(
    (it) =>
      (!user || it.username === user) &&
      (!collection || (it.collections || []).includes(collection)) &&
      (!tag || tagsOf(it).includes(tag)) &&
      (!group || inGroup(it, group)) &&
      (st === "all" || it.status === st) &&
      (type === "all" || it.type === type) &&
      (!q ||
        it.username.toLowerCase().includes(q) ||
        tagsOf(it).some((t) => t.toLowerCase().includes(q.replace(/^#/, ""))) ||
        (it.note || "").toLowerCase().includes(q) ||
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

// Binlerce hesap/hashtag olabilir: listeyi parça parça çiz.
const SIDE_PAGE = 200;
const sideShown = new Map(); // liste id'si -> çizilecek satır sayısı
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
  const max = sideShown.get(el.id) || SIDE_PAGE;
  const part = entries.filter(([v], i) => i < max || v === current);
  const rows = part.map(([v, n]) => make(v, v === "unknown" && prefix === "@" ? "(unknown)" : prefix + v, n));
  if (entries.length > part.length) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = `Show more (${entries.length - part.length} left)`;
    b.addEventListener("click", () => {
      sideShown.set(el.id, max + SIDE_PAGE);
      renderSide();
    });
    li.append(b);
    rows.push(li);
  }
  el.replaceChildren(...(allLabel ? [make("", allLabel, items.length)] : []), ...rows);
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

// Kartlar saklanır; sadece içeriği değişen kart yeniden oluşturulur.
const cards = new Map(); // shortcode -> { sig, li }
function cardFor(it) {
  const sig = JSON.stringify([
    it.username, it.caption, it.takenAt, it.type, it.count, it.status, it.statusAt, it.note, !!it.thumb, tagsOf(it),
    paint, tag, selecting, picked.has(it.shortcode),
  ]);
  const old = cards.get(it.shortcode);
  if (old && old.sig === sig) return old.li;
  const li = card(it);
  if (old && old.li.isConnected) old.li.replaceWith(li);
  cards.set(it.shortcode, { sig, li });
  return li;
}

function pick(sc, range) {
  const on = !picked.has(sc);
  const a = view.findIndex((it) => it.shortcode === lastPick);
  const b = view.findIndex((it) => it.shortcode === sc);
  const codes = range && a >= 0 ? view.slice(Math.min(a, b), Math.max(a, b) + 1).map((it) => it.shortcode) : [sc];
  for (const c of codes) range || on ? picked.add(c) : picked.delete(c);
  lastPick = sc;
  render();
}

function endSelect() {
  selecting = false;
  picked.clear();
  lastPick = "";
}

function card(it) {
  const li = document.createElement("li");
  const has = selecting ? picked.has(it.shortcode) : paint && tagsOf(it).includes(paint);
  li.className = "card" + (it.status === "unsaved" ? " unsaved" : "") + (has ? " picked" : "");

  const a = document.createElement("a");
  a.href = it.link;
  a.target = "_blank";
  a.rel = "noreferrer";
  a.title = selecting ? (has ? "Unselect" : "Select") : paint ? (has ? `Remove #${paint}` : `Add #${paint}`) : "Open the post in a new window";
  a.addEventListener("click", (e) => {
    if (selecting) {
      e.preventDefault();
      pick(it.shortcode, e.shiftKey);
      return;
    }
    if (paint) {
      e.preventDefault();
      if (tagsOf(it).includes(paint)) removeTag([it.shortcode], paint);
      else addTag([it.shortcode], paint);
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
  const note = document.createElement("button");
  note.type = "button";
  note.className = "note" + (it.note ? "" : " none");
  note.textContent = it.note ? it.note.replace(/\s+/g, " ") : "+ Note";
  note.title = it.note || "Add a note";
  note.addEventListener("click", () => editNote(it.shortcode));

  // Sadece liste görünümünde görünür.
  const date = document.createElement("span");
  date.className = "date";
  date.textContent = fmtDate(it.addedAt);
  date.title = "Saved / added on";

  li.append(a, badges, del, note, tagRow(it), date);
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
  $("#selectBtn").hidden = !items.length || selecting;
  renderSelBar();
  const un = items.filter((it) => it.status === "unsaved");
  const rm = $("#removeUnsaved");
  rm.hidden = !un.length;
  rm.textContent = `Remove ${un.length} unsaved from Grabbit`;
  const key = JSON.stringify([user, collection, tag, group, mode, $("#q").value, $("#status").value, $("#type").value, $("#sort").value]);
  if (key !== viewKey) {
    viewKey = key;
    shown = PAGE;
  }
  view = list;
  renderGrid();
}

// view'in ilk "shown" kadarını çizer; yerinde duran kartlara dokunmaz.
function renderGrid() {
  const grid = $("#grid");
  const nodes = view.slice(0, shown).map(cardFor);
  const keep = new Set(nodes);
  for (const n of [...grid.children]) if (!keep.has(n)) n.remove();
  let at = grid.firstElementChild;
  for (const n of nodes) {
    if (n === at) at = at.nextElementSibling;
    else grid.insertBefore(n, at);
  }
  // Sayfa sonu hâlâ görünüyorsa gözlemci yeniden haber versin diye tazele.
  moreObserver.unobserve($("#more"));
  if (shown < view.length) moreObserver.observe($("#more"));
}

const moreObserver = new IntersectionObserver(
  (es) => {
    if (!es.some((e) => e.isIntersecting) || shown >= view.length) return;
    shown += PAGE;
    renderGrid();
  },
  { rootMargin: "800px" }
);

// ---- Çoklu seçim çubuğu ----
function renderSelBar() {
  $("#selBar").hidden = !selecting;
  document.body.classList.toggle("selecting", selecting);
  if (!selecting) return;
  $("#selCount").textContent = `${picked.size} selected`;
  $("#selAdd").disabled = $("#selRemove").disabled = !picked.size;
  $("#tagList").replaceChildren(...allTags().map((t) => new Option(t, t)));
}

async function tagPicked(add) {
  const t = cleanTag($("#selTag").value);
  if (!t) return $("#selTag").focus();
  if (!picked.size) return;
  const codes = [...picked];
  if (add) {
    if (!allTags().includes(t)) await saveTagList(savedTags.concat(t));
    await addTag(codes, t);
  } else {
    // Listeden düşmesin: gönderilerden çıkınca etiket "oluşturulanlar"da kalsın.
    if (allTags().includes(t) && !savedTags.includes(t)) await saveTagList(savedTags.concat(t));
    await removeTag(codes, t);
  }
  notice(add ? `Added #${t} to ${codes.length} post${codes.length === 1 ? "" : "s"}.` : `Removed #${t} from the selected posts.`);
}

// ---- Not ----
let noteFor = "";
function editNote(sc) {
  const it = items.find((x) => x.shortcode === sc);
  if (!it) return;
  noteFor = sc;
  $("#noteWho").textContent = it.username === "unknown" ? "this post" : "@" + it.username;
  $("#noteText").value = it.note || "";
  $("#noteDlg").returnValue = "";
  $("#noteDlg").showModal();
}

// ---- Yedekle / geri yükle ----
let noticeTimer = 0;
function notice(text, err = false, ms = 6000) {
  const n = $("#notice");
  n.textContent = text;
  n.classList.toggle("err", err);
  clearTimeout(noticeTimer);
  if (ms) noticeTimer = setTimeout(() => (n.textContent = ""), ms);
}

const toDataUrl = (blob) =>
  new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => resolve(null);
    r.readAsDataURL(blob);
  });

async function backupFile(all) {
  const parts = [GrabbitLib.header(allTags(), all.length)];
  for (const r of all) parts.push(JSON.stringify({ ...r, thumb: r.thumb ? await toDataUrl(r.thumb) : null }) + "\n");
  const url = URL.createObjectURL(new Blob(parts, { type: "application/x-ndjson" }));
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, "0");
  return { url, name: `grabbit-library-${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}.jsonl` };
}

async function backup() {
  const all = await GrabbitDB.all();
  if (!all.length && !savedTags.length) return notice("Nothing to back up yet.");
  notice("Preparing backup…", false, 0);
  const { url, name } = await backupFile(all);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  notice(`Backup of ${all.length} posts sent to your Downloads folder.`);
}

// Yedeği indirir ve dosya diske tamamen yazılana kadar bekler; yazılamazsa hata verir.
async function backupAndWait(all) {
  const { url, name } = await backupFile(all);
  try {
    const id = await chrome.downloads.download({ url, filename: name, conflictAction: "uniquify", saveAs: false });
    for (;;) {
      const [d] = await chrome.downloads.search({ id });
      if (d && d.state === "complete") return;
      if (!d || d.state === "interrupted") throw new Error("the backup file couldn't be saved, so nothing was changed.");
      await new Promise((r) => setTimeout(r, 300));
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Instagram'ın verdiği saved_posts.json: kütüphane dosyadaki gönderilerden oluşur, dosyada olmayanlar çıkar.
async function importInstagram(file) {
  try {
    notice("Reading file…", false, 0);
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      throw new Error("this isn't a valid JSON file.");
    }
    const { records, skipped } = GrabbitLib.parseInstagramExport(data);
    const codes = new Set(records.map((r) => r.shortcode));
    const all = await GrabbitDB.all();
    const gone = all.filter((it) => !codes.has(it.shortcode));
    const marked = gone.filter((it) => tagsOf(it).length || it.note).length;
    const ask =
      `Replace your library with the ${records.length} posts in this file?\n\n` +
      (all.length
        ? `${all.length - gone.length} posts you already have keep their tags, notes and previews.\n` +
          `${gone.length} posts that aren't in the file will be removed from Grabbit` +
          (marked ? ` (${marked} of them have tags or notes)` : "") +
          `.\n\nA backup is saved to Downloads first. `
        : "") +
      "Nothing changes on Instagram.";
    if (!confirm(ask)) return notice("Import cancelled.");
    if (all.length) {
      notice("Saving a backup first…", false, 0);
      await backupAndWait(all);
    }
    notice("Importing…", false, 0);
    await GrabbitDB.replaceAll(records, GrabbitLib.importRecord);
    await chrome.storage.local.set({ libRev: Date.now() });
    notice(`Imported ${records.length} posts${skipped ? `, ${skipped} entries skipped` : ""}.`, false, 12000);
  } catch (e) {
    notice("Couldn't import: " + (e && e.message ? e.message : e), true, 12000);
  }
}

async function restore(file) {
  notice("Restoring…", false, 0);
  let head = null;
  let batch = new Map();
  let added = 0;
  let merged = 0;
  let bad = 0;
  const flush = async () => {
    const now = batch;
    batch = new Map();
    await GrabbitDB.modify([...now.keys()], (old, sc) => {
      old ? merged++ : added++;
      return GrabbitLib.mergeRecord(old, now.get(sc));
    });
  };
  try {
    for await (const line of GrabbitLib.lines(file.stream())) {
      if (!line.trim()) continue;
      if (!head) {
        head = GrabbitLib.parseHeader(line);
        continue;
      }
      let rec = null;
      try {
        rec = GrabbitLib.cleanRecord(JSON.parse(line));
      } catch {}
      if (!rec) {
        bad++;
        continue;
      }
      if (rec.thumb) rec.thumb = await fetch(rec.thumb).then((r) => r.blob(), () => null);
      batch.set(rec.shortcode, rec);
      if (batch.size >= 200) await flush();
    }
    if (!head) throw new Error("This isn't a Grabbit library backup.");
    await flush();
    await saveTagList(head.tags.reduce(GrabbitLib.addTag, savedTags));
    notice(`Restored: ${added} added, ${merged} already in your library${bad ? `, ${bad} unreadable lines skipped` : ""}.`, false, 12000);
  } catch (e) {
    notice("Couldn't restore: " + (e && e.message ? e.message : e), true, 12000);
  }
  await chrome.storage.local.set({ libRev: Date.now() });
}

async function load() {
  try {
    items = await GrabbitDB.all();
  } catch {
    items = [];
  }
  const live = new Set(items.map((it) => it.shortcode));
  for (const sc of cards.keys()) if (!live.has(sc)) cards.delete(sc);
  for (const sc of picked) if (!live.has(sc)) picked.delete(sc);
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
  if (e.key === "Escape" && (paint || selecting) && !$("#noteDlg").open) {
    paint = "";
    endSelect();
    render();
  }
});

$("#selectBtn").addEventListener("click", () => {
  paint = "";
  selecting = true;
  render();
});
$("#selDone").addEventListener("click", () => (endSelect(), render()));
$("#selAll").addEventListener("click", () => {
  for (const it of view) picked.add(it.shortcode);
  render();
});
$("#selBar").addEventListener("submit", (e) => {
  e.preventDefault();
  tagPicked(true);
});
$("#selRemove").addEventListener("click", () => tagPicked(false));

$("#noteCancel").addEventListener("click", () => $("#noteDlg").close("cancel"));
$("#noteDlg").addEventListener("close", () => {
  if ($("#noteDlg").returnValue !== "save") return;
  const note = $("#noteText").value.trim().slice(0, GrabbitLib.NOTE_MAX);
  edit([noteFor], () => ({ note }));
});

$("#backup").addEventListener("click", () => backup().catch((e) => notice("Couldn't back up: " + e.message, true)));
$("#restore").addEventListener("click", () => $("#restoreFile").click());
$("#restoreFile").addEventListener("change", (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (f) restore(f);
});

$("#import").addEventListener("click", () => $("#importFile").click());
$("#importFile").addEventListener("change", (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (f) importInstagram(f);
});

// ---- Görünüm: kart boyutu / liste ve sol panel (seçim hatırlanır) ----
const VIEWS = ["large", "medium", "small", "list"];
function setView(v) {
  const next = VIEWS.includes(v) ? v : "medium";
  $("#view").value = next;
  document.body.dataset.view = next;
}
function setSide(hidden) {
  document.body.classList.toggle("noside", hidden);
  const b = $("#sideBtn");
  b.textContent = hidden ? "Show sidebar" : "Hide sidebar";
  b.setAttribute("aria-expanded", String(!hidden));
  updateArrows();
}
$("#view").addEventListener("change", (e) => {
  setView(e.target.value);
  chrome.storage.local.set({ libView: e.target.value });
});
$("#sideBtn").addEventListener("click", () => {
  const hidden = !document.body.classList.contains("noside");
  setSide(hidden);
  chrome.storage.local.set({ libSideHidden: hidden });
});

let qTimer = 0;
$("#q").addEventListener("input", () => {
  clearTimeout(qTimer);
  qTimer = setTimeout(render, 150);
});
$("#type").addEventListener("change", render);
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

chrome.storage.local.get(["libSideMode", "libTags", "libView", "libSideHidden"]).then(({ libSideMode, libTags, libView, libSideHidden }) => {
  setView(libView);
  setSide(!!libSideHidden);
  if (libSideMode === "hashtags") mode = "hashtags";
  if (Array.isArray(libTags)) savedTags = libTags;
  load();
});
