// Kaydedilenler kütüphanesi: Grabbit'e eklenen gönderiler (sadece bu bilgisayarda, IndexedDB).
// Kart tıklanınca gönderi Instagram'da ayrı bir pencerede açılır; indirme oradan elle yapılır.
const $ = (s) => document.querySelector(s);

let items = [];
let user = ""; // seçili hesap ("" = hepsi)
let collection = "";
let tag = ""; // seçili etiket
let editing = ""; // etiket düzenleyicisi açık olan kartın shortcode'u
const thumbUrls = new Map(); // shortcode -> blob URL

const TRASH =
  '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const TAG_SVG =
  '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><circle cx="8" cy="8" r="1.6" fill="currentColor"/></svg>';

const tagsOf = (it) => (Array.isArray(it.tags) ? it.tags : []);
const allTags = () => counts(tagsOf).map(([t]) => t);

// Etiket yazımı: boşlukları sadeleştir; aynı etiket farklı büyük/küçük harfle yazılırsa mevcut yazımı kullan.
function cleanTag(s) {
  const t = String(s || "").replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!t) return "";
  return allTags().find((x) => x.toLowerCase() === t.toLowerCase()) || t;
}

async function setTags(sc, update) {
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

function sideList(el, entries, current, onPick, allLabel, prefix = "") {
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
  sideList($("#users"), counts((it) => [it.username]), user, (v) => ((user = v), render()), "All accounts", "@");
  const tags = counts(tagsOf);
  $("#tagsHead").hidden = !tags.length;
  sideList($("#tags"), tags, tag, (v) => ((tag = v), render()), null, "#");
  $("#tagList").replaceChildren(...tags.map(([t]) => Object.assign(document.createElement("option"), { value: t })));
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
  li.className = "card" + (it.status === "unsaved" ? " unsaved" : "");

  const a = document.createElement("a");
  a.href = it.link;
  a.target = "_blank";
  a.rel = "noreferrer";
  a.title = "Open the post in a new window";
  a.addEventListener("click", (e) => {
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

  const tb = document.createElement("button");
  tb.type = "button";
  tb.className = "del tagbtn";
  tb.title = "Add tags";
  tb.setAttribute("aria-label", "Add tags");
  tb.innerHTML = TAG_SVG;
  tb.addEventListener("click", () => {
    editing = editing === it.shortcode ? "" : it.shortcode;
    focusTag = true;
    render();
  });

  li.append(a, badges, tb, del, tagRow(it));
  return li;
}

// Kartın altındaki etiketler: tıklayınca o etikete göre süzülür; düzenleme açıkken × ile silinir.
function tagRow(it) {
  const open = editing === it.shortcode;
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
    if (open) {
      const x = document.createElement("button");
      x.type = "button";
      x.className = "x";
      x.textContent = "×";
      x.title = `Remove #${t}`;
      x.setAttribute("aria-label", x.title);
      x.addEventListener("click", () => removeTag(it.shortcode, t));
      chip.append(x);
    }
    row.append(chip);
  }
  if (open) {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "tagin";
    input.placeholder = "Add tag, press Enter";
    input.maxLength = 40;
    input.setAttribute("list", "tagList");
    input.spellcheck = false;
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === ",") {
        e.preventDefault();
        const v = input.value;
        input.value = "";
        addTag(it.shortcode, v);
      } else if (e.key === "Escape") {
        editing = "";
        render();
      } else if (e.key === "Backspace" && !input.value && tagsOf(it).length) {
        removeTag(it.shortcode, tagsOf(it)[tagsOf(it).length - 1]);
      }
    });
    row.append(input);
  }
  row.hidden = !row.childElementCount;
  return row;
}

let focusTag = false; // etiket kutusu yeni açıldıysa odakla

function render() {
  const ae = document.activeElement;
  const refocus = focusTag || !!(ae && ae.classList && ae.classList.contains("tagin"));
  focusTag = false;
  renderSide();
  const list = sorted(filtered());
  $("#empty").hidden = items.length > 0;
  $("#count").textContent = items.length ? `${list.length} of ${items.length} posts` : "";
  const un = items.filter((it) => it.status === "unsaved");
  const rm = $("#removeUnsaved");
  rm.hidden = !un.length;
  rm.textContent = `Remove ${un.length} unsaved from Grabbit`;
  $("#grid").replaceChildren(...list.map(card));
  if (editing) {
    const input = $("#grid .tagin");
    if (!input) editing = "";
    else if (refocus) input.focus();
  }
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
  if (collection && !items.some((it) => (it.collections || []).includes(collection))) collection = "";
  render();
}

$("#q").addEventListener("input", render);
$("#status").addEventListener("change", render);
$("#sort").addEventListener("change", render);
$("#removeUnsaved").addEventListener("click", () => {
  const codes = items.filter((it) => it.status === "unsaved").map((it) => it.shortcode);
  removeItems(codes, `Remove ${codes.length} posts you unsaved on Instagram from Grabbit?`);
});

let t = 0;
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== "local" || !ch.libRev) return;
  clearTimeout(t);
  t = setTimeout(load, 200);
});

load();
