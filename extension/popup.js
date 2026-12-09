const $ = (s) => document.querySelector(s);

let mode = "set"; // "set": açık post/story/profil · "cart": sepet
let set = null; // { kind: post|story|highlight|profile, username, items, ... }
let cart = []; // sepetteki postlar (set biçiminde, kind: "post")
let selected = []; // set modunda medya başına, sepet modunda post başına
let renameOn = false;
let captionOn = false;
let cartOn = false;

const PROTOCOL = 3; // content.js ile aynı olmalı.
const USER_KEY = "__user__";
const NEW_KEY = "__new__";
const CART_MAX = 100;
const PENDING_MS = 15000;
let folders = [];
let target = USER_KEY;

const CHECK_SVG =
  '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const X_SVG =
  '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>';

// background.js'teki temizleme kuralıyla aynı: ekranda görünen ad = diskteki ad.
function cleanName(s) {
  let out = String(s ?? "")
    .replace(/[\u0000-\u001f<>:"/\\|?*~]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 120);
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(out)) out = "_" + out;
  return out;
}

function showMessage(title, text) {
  $("#post").hidden = true;
  $("#footer").hidden = true;
  $("#kind").hidden = mode !== "cart";
  const m = $("#message");
  m.hidden = false;
  m.replaceChildren();
  const t = document.createElement("strong");
  t.textContent = title;
  m.append(t, document.createTextNode(text || ""));
  updateCartBtn();
}

function setStatus(text, kind) {
  const s = $("#status");
  s.textContent = text || "";
  s.className = "status" + (kind ? " " + kind : "");
}

const fmtDate = (ts) => (ts ? new Date(ts * 1000).toLocaleDateString("tr-TR") : "");
const captionAllowed = () => mode === "cart" || (set && set.kind === "post");
const inCart = (sc) => cart.some((p) => p.shortcode === sc);
const mediaCount = (posts) => posts.reduce((a, p) => a + p.items.length, 0);

// ---------- Sepet ----------
function cartEntry(s) {
  return {
    kind: "post",
    shortcode: s.shortcode,
    username: s.username,
    takenAt: s.takenAt,
    caption: String(s.caption || "").slice(0, 20000),
    link: s.link,
    items: s.items.map(({ id, type, url, width, height, ext, thumb }) => ({ id, type, url, width, height, ext, thumb })),
    addedAt: Date.now(),
  };
}

const validEntry = (p) => p && typeof p.shortcode === "string" && typeof p.username === "string" && Array.isArray(p.items) && p.items.length;

function saveCart() {
  chrome.storage.local.set({ cart }).catch(() => {});
}

function updateCartBtn() {
  const btn = $("#cartBtn");
  const backable = mode === "cart" && set;
  btn.hidden = !(backable || (cartOn && mode !== "cart"));
  $("#cartBtnText").textContent = backable ? "Geri" : String(cart.length);
  btn.title = backable ? "Posta geri dön" : `Sepeti aç (${cart.length} post)`;
}

// ---------- Dosya adları ----------
function baseDefault(s) {
  switch (s.kind) {
    case "post":
      return `${s.username}_${s.shortcode}`;
    case "story":
      return `${s.username}_story`;
    case "highlight":
      return `${s.username}_highlight_${cleanName(s.title) || s.key.slice(2)}`;
    case "profile":
      return `${s.username}_profil`;
    default:
      return s.username;
  }
}

function defaultName(s, i) {
  const b = baseDefault(s);
  if (s.kind === "profile") return b;
  if (s.kind === "story") return `${b}_${s.items[i].id || i + 1}`;
  return s.items.length > 1 ? `${b}_${i + 1}` : b;
}

function captionText(s) {
  const lines = [`@${s.username}`, s.link];
  if (s.takenAt) lines.push(`Tarih: ${fmtDate(s.takenAt)}`);
  lines.push("", s.caption ? s.caption : "(Açıklama yok)");
  return lines.join("\r\n");
}

const folderFor = (s) => (target === USER_KEY ? s.username : target);

// İndirilecek gruplar (her grup tek klasöre gider).
// Yeniden adlandırma açıksa tüm seçili medyalar sırayla: "ad", "ad_2", "ad_3" ...
function plan() {
  const custom = renameOn ? cleanName($("#baseName").value) : "";
  const picks =
    mode === "cart"
      ? cart.filter((_, i) => selected[i]).map((s) => ({ s, idx: s.items.map((_, i) => i) }))
      : [{ s: set, idx: set.items.map((_, i) => i).filter((i) => selected[i]) }];
  let k = 0;
  const groups = [];
  for (const { s, idx } of picks) {
    if (!idx.length) continue;
    const files = idx.map((i) => {
      const name = custom ? (k === 0 ? custom : `${custom}_${k + 1}`) : defaultName(s, i);
      k++;
      return { url: s.items[i].url, ext: s.items[i].ext, name };
    });
    const caption = captionOn && s.kind === "post" ? { name: custom ? files[0].name : baseDefault(s), text: captionText(s) } : null;
    groups.push({ folder: folderFor(s), files, caption, shortcode: s.shortcode });
  }
  return groups;
}

// ---------- Kayıt yeri ----------
function saveFolders() {
  chrome.storage.local.set({ folders, lastTarget: target }).catch(() => {});
}

function updatePreview() {
  const groups = plan();
  let where;
  if ($("#dest").value === NEW_KEY) where = "…";
  else if (mode === "set") where = folderFor(set);
  else {
    const names = [...new Set(groups.map((g) => g.folder))];
    where = names.length > 1 ? `<kullanıcı adı> (${names.length} klasör)` : names[0] || (target === USER_KEY ? "<kullanıcı adı>" : target);
  }
  $("#path").textContent = `İndirilenler / InstaSaved / ${where}`;

  const pv = $("#preview");
  if (!groups.length) {
    pv.textContent = mode === "cart" ? "Henüz post seçmedin." : "Henüz medya seçmedin.";
    return;
  }
  const names = [];
  for (const g of groups) {
    for (const f of g.files) names.push(`${f.name}.${f.ext}`);
    if (g.caption) names.push(`${g.caption.name}.txt`);
  }
  const shown = names.slice(0, 3);
  if (names.length > 3) shown.push(`+${names.length - 3} dosya`);
  pv.textContent = shown.join(" · ");
}

function renderDest() {
  if (target !== USER_KEY && !folders.includes(target)) target = USER_KEY;
  const sel = $("#dest");
  sel.replaceChildren();
  sel.append(new Option(mode === "cart" ? "Her post kendi kullanıcı adı klasörüne" : `@${set.username} (kullanıcı adı klasörü)`, USER_KEY));
  if (folders.length) {
    const group = document.createElement("optgroup");
    group.label = "Klasörlerim";
    for (const f of folders) group.append(new Option(f, f));
    sel.append(group);
  }
  sel.append(new Option("+ Yeni klasör…", NEW_KEY));

  sel.value = target;
  $("#removeFolder").hidden = target === USER_KEY;
  $("#newFolderRow").hidden = true;
  updatePreview();
}

function addFolder() {
  const name = cleanName($("#newFolder").value);
  if (!name) {
    setStatus("Geçerli bir klasör adı yaz.", "err");
    return;
  }
  const existing = folders.find((f) => f.toLocaleLowerCase("tr") === name.toLocaleLowerCase("tr"));
  if (!existing) {
    folders.push(name);
    folders.sort((a, b) => a.localeCompare(b, "tr"));
  }
  target = existing || name;
  saveFolders();
  $("#newFolder").value = "";
  renderDest();
  setStatus(existing ? `“${target}” zaten listede, o seçildi.` : `“${target}” eklendi. İlk indirmede oluşturulacak.`, "ok");
}

function removeFolder() {
  if (target === USER_KEY) return;
  const name = target;
  if (!confirm(`“${name}” listeden kaldırılsın mı?\nDiskteki klasör ve içindeki dosyalar silinmez.`)) return;
  folders = folders.filter((f) => f !== name);
  target = USER_KEY;
  saveFolders();
  renderDest();
  setStatus(`“${name}” listeden kaldırıldı.`);
}

// ---------- Seçenekler ----------
function applyOptions() {
  $("#nameRow").hidden = !renameOn;
  $("#captionOpt").hidden = !captionAllowed();
  $("#baseName").placeholder = mode === "cart" ? "ör. tatil → tatil, tatil_2, tatil_3…" : baseDefault(set);
  updatePreview();
}

// ---------- Liste ----------
function updateFooter() {
  const total = selected.length;
  const n = selected.filter(Boolean).length;
  const btn = $("#download");
  btn.disabled = n === 0;
  if (mode === "cart") {
    const media = mediaCount(cart.filter((_, i) => selected[i]));
    $("#downloadText").textContent = n === 0 ? "Post seç" : `İndir (${n} post · ${media} medya)`;
  } else {
    $("#downloadText").textContent = n === 0 ? "Medya seç" : n === total && n > 1 ? `Tümünü indir (${n})` : `İndir (${n})`;
  }
  const all = $("#selectAll");
  all.hidden = total < 2;
  all.textContent = n === total ? "Seçimi kaldır" : "Tümünü seç";

  $("#clearCart").hidden = mode !== "cart";
  const add = $("#addCart");
  add.hidden = !(cartOn && mode === "set" && set && set.kind === "post");
  if (!add.hidden) {
    const has = inCart(set.shortcode);
    add.textContent = has ? "Sepette ✓" : "Sepete ekle";
    add.classList.toggle("in", has);
    add.title = has ? "Sepetten çıkar" : "Sepete ekle";
  }
  updateCartBtn();
  updatePreview();
}

function headerInfo() {
  const kind = $("#kind");
  kind.hidden = false;
  if (mode === "cart") {
    kind.textContent = "Sepet";
    $("#user").textContent = "Sepet";
    $("#sub").textContent = `${cart.length} post · ${mediaCount(cart)} medya`;
    return;
  }
  const labels = {
    post: "Post",
    story: "Story",
    highlight: set.title ? `Highlight · ${set.title}` : "Highlight",
    profile: set.hd ? "Profil fotoğrafı · HD" : "Profil fotoğrafı",
  };
  kind.textContent = labels[set.kind] || "";

  $("#user").textContent = "@" + set.username;
  const parts = [];
  if (set.kind === "profile") {
    parts.push(set.hd ? "En yüksek çözünürlük" : "HD sürüm bulunamadı, küçük boyut");
  } else {
    parts.push(`${set.items.length} medya`);
    const videos = set.items.filter((i) => i.type === "video").length;
    if (videos) parts.push(`${videos} video`);
    if (set.kind === "post" && set.takenAt) parts.push(fmtDate(set.takenAt));
  }
  $("#sub").textContent = parts.join(" · ");
}

function makeCard(i, thumb, type, badgeText, badgeTitle, ariaLabel) {
  const li = document.createElement("li");
  li.className = "card" + (selected[i] ? " on" : "");

  const media = document.createElement("label");
  media.className = "media";

  const ph = document.createElement("span");
  ph.className = "ph";
  ph.textContent = type === "video" ? "Video" : "Fotoğraf";
  media.append(ph);

  if (thumb) {
    const img = document.createElement("img");
    img.alt = "";
    img.loading = "lazy";
    img.referrerPolicy = "no-referrer";
    img.src = thumb;
    img.addEventListener("error", () => img.remove());
    media.append(img);
  }

  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.className = "sr";
  cb.checked = selected[i];
  cb.setAttribute("aria-label", ariaLabel);
  cb.addEventListener("change", () => {
    selected[i] = cb.checked;
    li.classList.toggle("on", cb.checked);
    updateFooter();
  });
  const check = document.createElement("span");
  check.className = "check";
  check.innerHTML = CHECK_SVG;
  media.append(cb, check);

  const badge = document.createElement("span");
  badge.className = "badge";
  badge.textContent = badgeText;
  if (badgeTitle) badge.title = badgeTitle;
  media.append(badge);

  li.append(media);
  return { li, media };
}

function renderCart(grid) {
  const n = cart.length;
  grid.className = "grid" + (n === 1 ? " single" : n === 2 || n === 4 ? " two" : "");
  cart.forEach((p, i) => {
    const first = p.items[0] || {};
    const { li } = makeCard(i, first.thumb, first.type, `@${p.username} · ${p.items.length}`, p.link, `@${p.username} postunu seç`);
    const x = document.createElement("button");
    x.type = "button";
    x.className = "x";
    x.title = "Sepetten çıkar";
    x.setAttribute("aria-label", `@${p.username} postunu sepetten çıkar`);
    x.innerHTML = X_SVG;
    x.addEventListener("click", () => {
      cart.splice(i, 1);
      selected.splice(i, 1);
      saveCart();
      if (!cart.length) return showView();
      render();
    });
    li.append(x);
    grid.append(li);
  });
}

function renderSet(grid) {
  const n = set.items.length;
  grid.className = "grid" + (n === 1 ? " single" : n === 2 || n === 4 ? " two" : "") + (set.kind === "profile" ? " round" : "");
  let currentEl = null;
  set.items.forEach((item, i) => {
    const label = item.type === "video" ? "Video" : "Foto";
    const dims = item.width && item.height;
    const text =
      n === 1
        ? label + (dims ? ` · ${item.width}×${item.height}` : "")
        : `${i + 1} · ${label}` + (dims ? ` · ${Math.min(item.width, item.height)}p` : "");
    const { li, media } = makeCard(i, item.thumb, item.type, text, dims ? `${item.width}×${item.height}` : "", `${i + 1}. medyayı seç`);
    if (set.currentId && item.id === set.currentId) {
      const now = document.createElement("span");
      now.className = "now";
      now.textContent = "Açık";
      media.append(now);
      currentEl = li;
    }
    grid.append(li);
  });
  return currentEl;
}

function render() {
  $("#message").hidden = true;
  $("#post").hidden = false;
  $("#footer").hidden = false;
  headerInfo();
  const grid = $("#grid");
  grid.replaceChildren();
  const currentEl = mode === "cart" ? (renderCart(grid), null) : renderSet(grid);
  updateFooter();
  if (currentEl) currentEl.scrollIntoView({ block: "center" });
}

// Görünüm değiştir (açık post <-> sepet).
function showView() {
  setStatus("");
  if (mode === "cart") {
    if (!cart.length) {
      return showMessage("Sepet boş", "Sepet modunda postların üstündeki + butonuyla post ekleyebilirsin.");
    }
    selected = cart.map(() => true);
  } else {
    selected = set.items.map(() => false);
  }
  render();
  renderDest();
  applyOptions();
}

function toggleCartCurrent() {
  if (!set || set.kind !== "post") return;
  if (inCart(set.shortcode)) {
    cart = cart.filter((p) => p.shortcode !== set.shortcode);
    setStatus("Sepetten çıkarıldı.");
  } else {
    if (cart.length >= CART_MAX) return setStatus(`Sepet dolu (en fazla ${CART_MAX} post).`, "err");
    cart.push(cartEntry(set));
    setStatus(`Sepete eklendi (${cart.length} post).`, "ok");
  }
  saveCart();
  updateFooter();
}

// ---------- İndirme ----------
async function startDownload() {
  const btn = $("#download");
  if (btn.disabled) return;
  if ($("#dest").value === NEW_KEY) {
    setStatus("Önce yeni klasörü ekle ya da listeden bir kayıt yeri seç.", "err");
    $("#newFolder").focus();
    return;
  }
  const groups = plan();
  if (!groups.length) return;

  btn.disabled = true;
  const total = groups.reduce((a, g) => a + g.files.length + (g.caption ? 1 : 0), 0);
  setStatus(`${total} dosya indiriliyor…`);

  let ok = 0;
  const errors = [];
  const done = new Set();
  const used = new Set();
  for (const g of groups) {
    try {
      const res = await chrome.runtime.sendMessage({ type: "grabbit:download", folder: g.folder, username: g.folder, files: g.files, caption: g.caption });
      ok += res ? res.ok : 0;
      if (res && res.folder) used.add(g.folder);
      if (res && res.errors && res.errors.length) errors.push(...res.errors);
      else done.add(g.shortcode);
    } catch (e) {
      errors.push(`${g.folder}: ` + (e && e.message ? e.message : e));
    }
  }

  if (mode === "cart") {
    cart = cart.filter((p) => !done.has(p.shortcode));
    saveCart();
    if (!errors.length && !cart.length) {
      return showMessage("Sepet indirildi", `${ok} dosya InstaSaved altına kaydedildi (${used.size} klasör).`);
    }
    if (cart.length) {
      selected = cart.map(() => true);
      render();
      renderDest();
      applyOptions();
    }
  }

  if (errors.length) {
    const hint = mode === "cart" ? "\nBağlantının süresi dolmuş olabilir: postu tekrar açıp sepete yeniden ekle." : "";
    setStatus(`${ok} dosya indirildi, ${errors.length} hata:\n${errors.join("\n")}${hint}`, "err");
  } else {
    setStatus(used.size > 1 ? `${ok} dosya InstaSaved altında ${used.size} klasöre kaydedildi.` : `${ok} dosya InstaSaved/${[...used][0] || groups[0].folder} klasörüne kaydedildi.`, "ok");
  }
  updateFooter();
}

// ---------- Başlangıç ----------
const NO_DATA = {
  post: ["Medya verisi henüz yok", "Bu postun verisi sayfa tarafından yüklenmemiş. Sayfayı yenile (F5) ve tekrar dene."],
  story: ["Story verisi bulunamadı", "Story'yi kapatıp yeniden aç ya da sayfayı yenile (F5)."],
  highlight: ["Highlight verisi bulunamadı", "Highlight'ı kapatıp yeniden aç ya da sayfayı yenile (F5)."],
  profile: ["Profil verisi bulunamadı", "Profil sayfasını yenile (F5) ve tekrar dene."],
};

function bindControls() {
  const renameToggle = $("#rename");
  renameToggle.checked = renameOn;
  renameToggle.addEventListener("change", () => {
    renameOn = renameToggle.checked;
    chrome.storage.local.set({ rename: renameOn }).catch(() => {});
    if (!set && mode !== "cart") return;
    applyOptions();
    if (renameOn) $("#baseName").focus();
  });

  const captionToggle = $("#caption");
  captionToggle.checked = captionOn;
  captionToggle.addEventListener("change", () => {
    captionOn = captionToggle.checked;
    chrome.storage.local.set({ caption: captionOn }).catch(() => {});
    updatePreview();
  });

  const cartToggle = $("#cartMode");
  cartToggle.checked = cartOn;
  cartToggle.addEventListener("change", () => {
    cartOn = cartToggle.checked;
    chrome.storage.local.set({ cartOn }).catch(() => {});
    setStatus(cartOn ? "Sepet modu açık: postların üstünde + butonu, sağ altta sepet butonu çıkar." : "Sepet modu kapalı. Sepettekiler silinmedi.");
    updateFooter();
  });

  $("#baseName").addEventListener("input", updatePreview);
  $("#baseName").addEventListener("keydown", (e) => {
    if (e.key === "Enter") startDownload();
  });

  $("#dest").addEventListener("change", (e) => {
    if (e.target.value === NEW_KEY) {
      $("#newFolderRow").hidden = false;
      $("#removeFolder").hidden = true;
      updatePreview();
      $("#newFolder").focus();
      return;
    }
    target = e.target.value;
    saveFolders();
    renderDest();
    setStatus("");
  });
  $("#addFolder").addEventListener("click", addFolder);
  $("#newFolder").addEventListener("keydown", (e) => {
    if (e.key === "Enter") addFolder();
    if (e.key === "Escape") {
      e.preventDefault();
      renderDest();
    }
  });
  $("#removeFolder").addEventListener("click", removeFolder);

  $("#selectAll").addEventListener("click", () => {
    const all = selected.every(Boolean);
    selected = selected.map(() => !all);
    render();
  });
  $("#download").addEventListener("click", startDownload);
  $("#addCart").addEventListener("click", toggleCartCurrent);

  $("#cartBtn").addEventListener("click", () => {
    mode = mode === "cart" && set ? "set" : "cart";
    showView();
  });
  $("#clearCart").addEventListener("click", () => {
    if (!confirm(`Sepetteki ${cart.length} post çıkarılsın mı?`)) return;
    cart = [];
    saveCart();
    showView();
  });
}

async function init() {
  try {
    const st = await chrome.storage.local.get({ rename: false, caption: false, cartOn: false, cart: [], folders: [], lastTarget: USER_KEY });
    renameOn = !!st.rename;
    captionOn = !!st.caption;
    cartOn = !!st.cartOn;
    cart = Array.isArray(st.cart) ? st.cart.filter(validEntry) : [];
    folders = Array.isArray(st.folders) ? st.folders.filter((f) => typeof f === "string" && f) : [];
    target = typeof st.lastTarget === "string" ? st.lastTarget : USER_KEY;
  } catch {}
  bindControls();
  updateCartBtn();

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  // Post üstündeki butondan / sepet butonundan mı açıldık?
  let pending = null;
  try {
    pending = (await chrome.storage.session.get("pending")).pending || null;
    await chrome.storage.session.remove("pending");
  } catch {}
  if (pending && (!tab || pending.tabId !== tab.id || Date.now() - pending.at > PENDING_MS)) pending = null;

  if (pending && pending.mode === "cart") {
    mode = "cart";
    return showView();
  }

  if (!tab || !/^https:\/\/www\.instagram\.com\//.test(tab.url || "")) {
    return showMessage("Instagram açık değil", "Bir post, reel, story ya da profil açıp tekrar dene.");
  }

  let res;
  try {
    res = await chrome.tabs.sendMessage(tab.id, { type: "grabbit:getPost", shortcode: (pending && pending.shortcode) || null });
  } catch {
    return showMessage("Sayfayı yenile", "Eklenti bu sekme açıldıktan sonra yüklendi ya da güncellendi. Sayfayı bir kez yenile (F5).");
  }

  // Sayfadaki betik eski sürümden kalmışsa (eklenti güncellendi ama sekme/eklenti yenilenmedi)
  // yanıt biçimi farklı olur; hata vermek yerine ne yapılacağını söyle.
  if (!res || res.protocol !== PROTOCOL) {
    return showMessage(
      "Eklenti güncellendi",
      "chrome://extensions sayfasında Grabbit'in ↻ (yenile) simgesine bas, sonra Instagram sekmesini yenile (F5)."
    );
  }

  if (!res.ok || !res.set || !Array.isArray(res.set.items)) {
    if (res.reason === "no-post") {
      return showMessage("Post bulunamadı", "Bir post, reel, story ya da profil aç; ana akıştaysan postu ekranın ortasına getir.");
    }
    const [t, d] = NO_DATA[(res && res.route) || "post"] || NO_DATA.post;
    return showMessage(t, d);
  }

  set = res.set;
  showView();
}

init();
