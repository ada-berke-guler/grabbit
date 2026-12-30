const $ = (s) => document.querySelector(s);

let mode = "set"; // "set": açık post/story/profil · "cart": sepet
let set = null; // { kind: post|story|highlight|profile, username, items, ... }
let cart = []; // sepetteki postlar (set biçiminde, kind: "post")
let selected = []; // set modunda medya başına, sepet modunda post başına
let renameOn = false;
let captionOn = false;
let cartOn = false;
let coverOn = false;
let savedPanelOn = false;
let job = null; // background.js'teki indirme işi (storage.session "job")

const PROTOCOL = 4; // content.js ile aynı olmalı.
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

const fmtDate = (ts) => (ts ? new Date(ts * 1000).toLocaleDateString("en-US") : "");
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
  $("#cartBtnText").textContent = backable ? "Back" : String(cart.length);
  btn.title = backable ? "Back to post" : `Open cart (${cart.length} ${cart.length === 1 ? "post" : "posts"})`;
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
      return `${s.username}_profile`;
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
  if (s.takenAt) lines.push(`Date: ${fmtDate(s.takenAt)}`);
  lines.push("", s.caption ? s.caption : "(No caption)");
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

// Kapak: seçili videoların kapakları; video seçilmediyse postun tüm videoları.
function coverPlan() {
  if (mode !== "set" || !set || set.kind !== "post") return null;
  const vids = set.items.map((it, i) => ({ it, i })).filter(({ it }) => it.type === "video" && it.cover && it.cover.url);
  if (!vids.length) return null;
  const sel = vids.filter(({ i }) => selected[i]);
  const picks = sel.length ? sel : vids;
  const custom = renameOn ? cleanName($("#baseName").value) : "";
  const base = (custom || baseDefault(set)) + "_cover";
  const files = picks.map(({ it, i }, k) => ({
    url: it.cover.url,
    ext: it.cover.ext || "jpg",
    name: picks.length === 1 ? base : `${base}_${set.items.length > 1 ? i + 1 : k + 1}`,
  }));
  return { folder: folderFor(set), files };
}

async function downloadCover() {
  const btn = $("#coverBtn");
  if (btn.disabled) return;
  if ($("#dest").value === NEW_KEY) {
    setStatus("Add the new folder first, or pick a location from the list.", "err");
    $("#newFolder").focus();
    return;
  }
  const g = coverPlan();
  if (!g) return;
  btn.disabled = true;
  setStatus(g.files.length > 1 ? `Downloading ${g.files.length} covers…` : "Downloading cover…");
  try {
    const res = await chrome.runtime.sendMessage({ type: "grabbit:download", folder: g.folder, username: g.folder, files: g.files, caption: null });
    if (res && res.errors && res.errors.length) setStatus(`${res.ok || 0} cover(s) downloaded, ${res.errors.length} error(s):\n${res.errors.join("\n")}`, "err");
    else setStatus(`${g.files.map((f) => `${f.name}.${f.ext}`).join(", ")} → Grabbit/${g.folder}`, "ok");
  } catch (e) {
    setStatus("Couldn't download cover: " + (e && e.message ? e.message : e), "err");
  }
  btn.disabled = false;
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
    where = names.length > 1 ? `<username> (${names.length} folders)` : names[0] || (target === USER_KEY ? "<username>" : target);
  }
  $("#path").textContent = `Downloads / Grabbit / ${where}`;

  const pv = $("#preview");
  if (!groups.length) {
    pv.textContent = mode === "cart" ? "No posts selected yet." : "No media selected yet.";
    return;
  }
  const names = [];
  for (const g of groups) {
    for (const f of g.files) names.push(`${f.name}.${f.ext}`);
    if (g.caption) names.push(`${g.caption.name}.txt`);
  }
  const shown = names.slice(0, 3);
  if (names.length > 3) shown.push(`+${names.length - 3} more`);
  pv.textContent = shown.join(" · ");
}

function renderDest() {
  if (target !== USER_KEY && !folders.includes(target)) target = USER_KEY;
  const sel = $("#dest");
  sel.replaceChildren();
  sel.append(new Option(mode === "cart" ? "Each post to its own username folder" : `@${set.username} (username folder)`, USER_KEY));
  if (folders.length) {
    const group = document.createElement("optgroup");
    group.label = "My folders";
    for (const f of folders) group.append(new Option(f, f));
    sel.append(group);
  }
  sel.append(new Option("+ New folder…", NEW_KEY));

  sel.value = target;
  $("#removeFolder").hidden = target === USER_KEY;
  $("#newFolderRow").hidden = true;
  updatePreview();
}

function addFolder() {
  const name = cleanName($("#newFolder").value);
  if (!name) {
    setStatus("Enter a valid folder name.", "err");
    return;
  }
  const existing = folders.find((f) => f.toLowerCase() === name.toLowerCase());
  if (!existing) {
    folders.push(name);
    folders.sort((a, b) => a.localeCompare(b, "en"));
  }
  target = existing || name;
  saveFolders();
  $("#newFolder").value = "";
  renderDest();
  setStatus(existing ? `“${target}” is already in the list, selected it.` : `“${target}” added. It will be created on the first download.`, "ok");
}

function removeFolder() {
  if (target === USER_KEY) return;
  const name = target;
  if (!confirm(`Remove “${name}” from the list?\nThe folder and its files on disk will not be deleted.`)) return;
  folders = folders.filter((f) => f !== name);
  target = USER_KEY;
  saveFolders();
  renderDest();
  setStatus(`“${name}” removed from the list.`);
}

// ---------- Seçenekler ----------
function applyOptions() {
  $("#nameRow").hidden = !renameOn;
  $("#captionOpt").hidden = !captionAllowed();
  $("#baseName").placeholder = mode === "cart" ? "e.g. trip → trip, trip_2, trip_3…" : baseDefault(set);
  updatePreview();
}

// ---------- Liste ----------
function updateFooter() {
  const total = selected.length;
  const n = selected.filter(Boolean).length;
  const btn = $("#download");
  btn.disabled = n === 0 || jobRunning();
  if (mode === "cart") {
    const media = mediaCount(cart.filter((_, i) => selected[i]));
    $("#downloadText").textContent = n === 0 ? "Select posts" : `Download (${n} ${n === 1 ? "post" : "posts"} · ${media} media)`;
  } else {
    $("#downloadText").textContent = n === 0 ? "Select media" : n === total && n > 1 ? `Download all (${n})` : `Download (${n})`;
  }
  const all = $("#selectAll");
  all.hidden = total < 2;
  all.textContent = n === total ? "Deselect all" : "Select all";

  $("#clearCart").hidden = mode !== "cart";
  const cov = coverOn ? coverPlan() : null;
  const coverBtn = $("#coverBtn");
  coverBtn.hidden = !cov;
  if (cov) {
    const dims = set.items.find((it) => it.cover && it.cover.url === cov.files[0].url).cover;
    coverBtn.textContent = cov.files.length > 1 ? `Download covers (${cov.files.length})` : "Download cover";
    coverBtn.title = "Cover image only, not the video" + (dims.width && dims.height ? ` · ${dims.width}×${dims.height}` : "");
  }
  const add = $("#addCart");
  add.hidden = !(cartOn && mode === "set" && set && set.kind === "post");
  if (!add.hidden) {
    const has = inCart(set.shortcode);
    add.textContent = has ? "In cart ✓" : "Add to cart";
    add.classList.toggle("in", has);
    add.title = has ? "Remove from cart" : "Add to cart";
  }
  updateCartBtn();
  updatePreview();
}

function headerInfo() {
  const kind = $("#kind");
  kind.hidden = false;
  if (mode === "cart") {
    kind.textContent = "Cart";
    $("#user").textContent = "Cart";
    $("#sub").textContent = `${cart.length} ${cart.length === 1 ? "post" : "posts"} · ${mediaCount(cart)} media`;
    return;
  }
  const labels = {
    post: "Post",
    story: "Story",
    highlight: set.title ? `Highlight · ${set.title}` : "Highlight",
    profile: set.hd ? "Profile picture · HD" : "Profile picture",
  };
  kind.textContent = labels[set.kind] || "";

  $("#user").textContent = "@" + set.username;
  const parts = [];
  if (set.kind === "profile") {
    parts.push(set.hd ? "Highest resolution" : "No HD version found, small size");
  } else {
    parts.push(`${set.items.length} media`);
    const videos = set.items.filter((i) => i.type === "video").length;
    if (videos) parts.push(`${videos} ${videos === 1 ? "video" : "videos"}`);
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
  ph.textContent = type === "video" ? "Video" : "Photo";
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
    const { li } = makeCard(i, first.thumb, first.type, `@${p.username} · ${p.items.length}`, p.link, `Select @${p.username}'s post`);
    const x = document.createElement("button");
    x.type = "button";
    x.className = "x";
    x.title = "Remove from cart";
    x.setAttribute("aria-label", `Remove @${p.username}'s post from cart`);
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
    const label = item.type === "video" ? "Video" : "Photo";
    const dims = item.width && item.height;
    const text =
      n === 1
        ? label + (dims ? ` · ${item.width}×${item.height}` : "")
        : `${i + 1} · ${label}` + (dims ? ` · ${Math.min(item.width, item.height)}p` : "");
    const { li, media } = makeCard(i, item.thumb, item.type, text, dims ? `${item.width}×${item.height}` : "", `Select media ${i + 1}`);
    if (set.currentId && item.id === set.currentId) {
      const now = document.createElement("span");
      now.className = "now";
      now.textContent = "Open";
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
      return showMessage("Cart is empty", "In cart mode, add posts with the + button on top of them.");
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
    setStatus("Removed from cart.");
  } else {
    if (cart.length >= CART_MAX) return setStatus(`Cart is full (max ${CART_MAX} posts).`, "err");
    cart.push(cartEntry(set));
    setStatus(`Added to cart (${cart.length} ${cart.length === 1 ? "post" : "posts"}).`, "ok");
  }
  saveCart();
  updateFooter();
}

// ---------- İndirme ----------
async function startDownload() {
  const btn = $("#download");
  if (btn.disabled) return;
  if ($("#dest").value === NEW_KEY) {
    setStatus("Add the new folder first, or pick a location from the list.", "err");
    $("#newFolder").focus();
    return;
  }
  const groups = plan();
  if (!groups.length) return;

  // İşi background.js yürütür: popup kapansa da kalan gönderiler inmeye devam eder.
  btn.disabled = true;
  try {
    const res = await chrome.runtime.sendMessage({ type: "grabbit:job", fromCart: mode === "cart", groups });
    if (!res || !res.ok) {
      setStatus(res && res.error === "busy" ? "Another download is still running. Try again when it finishes." : "Couldn't start the download. Try again.", "err");
      updateFooter();
    }
  } catch (e) {
    setStatus("Couldn't start the download: " + (e && e.message ? e.message : e), "err");
    updateFooter();
  }
}

const jobRunning = () => !!job && job.state === "running";

function renderJob() {
  if (!job) return;
  if (job.state === "running") {
    setStatus(`Downloading… ${job.finished} of ${job.total} ${job.total === 1 ? "file" : "files"}. You can close this window.`);
  } else {
    const { ok, errors, folders: used } = job;
    if (job.state === "interrupted") {
      setStatus(`The last download was interrupted after ${job.finished} of ${job.total} files.` + (job.fromCart ? " Posts that didn't finish are still in the cart." : ""), "err");
    } else if (errors.length) {
      const hint = job.fromCart ? "\nThe link may have expired: open the post again and re-add it to the cart." : "";
      setStatus(`${ok} file(s) downloaded, ${errors.length} error(s):\n${errors.join("\n")}${hint}`, "err");
    } else {
      setStatus(used.length > 1 ? `${ok} file(s) saved to ${used.length} folders under Grabbit.` : `${ok} file(s) saved to Grabbit/${used[0]}.`, "ok");
    }
    // Sonuç görüldü: simgedeki işareti ve kaydı temizle.
    job = null;
    chrome.storage.session.remove("job").catch(() => {});
    chrome.action.setBadgeText({ text: "" }).catch(() => {});
  }
  if (!$("#footer").hidden) updateFooter();
}

// Sepet başka yerden değişti (inen gönderi silindi, sayfadaki + butonu): seçimleri koruyarak güncelle.
function syncCart(next) {
  const list = (Array.isArray(next) ? next : []).filter(validEntry);
  const key = (l) => l.map((p) => p.shortcode).join();
  if (key(list) === key(cart)) return;
  const off = new Set(mode === "cart" ? cart.filter((_, i) => !selected[i]).map((p) => p.shortcode) : []);
  cart = list;
  if (mode !== "cart") {
    updateCartBtn();
    if (!$("#footer").hidden) updateFooter();
    return;
  }
  selected = cart.map((p) => !off.has(p.shortcode));
  if (cart.length) return render();
  showMessage("Cart is empty", "In cart mode, add posts with the + button on top of them.");
}

async function watchJob() {
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === "local" && ch.cart) syncCart(ch.cart.newValue);
    if (area === "session" && ch.job && ch.job.newValue) {
      job = ch.job.newValue;
      renderJob();
    }
  });
  try {
    job = (await chrome.storage.session.get("job")).job || null;
  } catch {}
  renderJob();
}

// ---------- Başlangıç ----------
const NO_DATA = {
  post: ["No media data yet", "The page hasn't loaded this post's data. Refresh the page (F5) and try again."],
  story: ["Story data not found", "Close and reopen the story, or refresh the page (F5)."],
  highlight: ["Highlight data not found", "Close and reopen the highlight, or refresh the page (F5)."],
  profile: ["Profile data not found", "Refresh the profile page (F5) and try again."],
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

  const coverToggle = $("#cover");
  coverToggle.checked = coverOn;
  coverToggle.addEventListener("change", () => {
    coverOn = coverToggle.checked;
    chrome.storage.local.set({ coverOn }).catch(() => {});
    if (set || mode === "cart") updateFooter();
  });

  const panelToggle = $("#savedPanel");
  panelToggle.checked = savedPanelOn;
  panelToggle.addEventListener("change", () => {
    savedPanelOn = panelToggle.checked;
    const patch = { savedPanelOn };
    if (savedPanelOn) patch.savedPanelMin = false;
    chrome.storage.local.set(patch).catch(() => {});
    setStatus(savedPanelOn ? "Saved panel on: open your Instagram Saved posts; the panel appears at the top right." : "Saved panel off. Your library was kept.");
  });

  const cartToggle = $("#cartMode");
  cartToggle.checked = cartOn;
  cartToggle.addEventListener("change", () => {
    cartOn = cartToggle.checked;
    chrome.storage.local.set({ cartOn }).catch(() => {});
    setStatus(cartOn ? "Cart mode on: a + button appears on posts and a cart button at the bottom right." : "Cart mode off. Items in the cart were kept.");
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
  $("#coverBtn").addEventListener("click", downloadCover);

  $("#libBtn").addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("library.html") }).then(() => window.close(), () => {});
  });
  $("#cartBtn").addEventListener("click", () => {
    mode = mode === "cart" && set ? "set" : "cart";
    showView();
  });
  $("#clearCart").addEventListener("click", () => {
    if (!confirm(`Remove all ${cart.length} posts from the cart?`)) return;
    cart = [];
    saveCart();
    showView();
  });
}

async function init() {
  try {
    const st = await chrome.storage.local.get({ rename: false, caption: false, cartOn: false, coverOn: false, savedPanelOn: false, cart: [], folders: [], lastTarget: USER_KEY });
    renameOn = !!st.rename;
    captionOn = !!st.caption;
    cartOn = !!st.cartOn;
    coverOn = !!st.coverOn;
    savedPanelOn = !!st.savedPanelOn;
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
    return showMessage("Instagram isn't open", "Open a post, reel, story or profile and try again.");
  }

  let res;
  try {
    res = await chrome.tabs.sendMessage(tab.id, { type: "grabbit:getPost", shortcode: (pending && pending.shortcode) || null });
  } catch {
    return showMessage("Refresh the page", "The extension was loaded or updated after this tab was opened. Refresh the page once (F5).");
  }

  // Sayfadaki betik eski sürümden kalmışsa (eklenti güncellendi ama sekme/eklenti yenilenmedi)
  // yanıt biçimi farklı olur; hata vermek yerine ne yapılacağını söyle.
  if (!res || res.protocol !== PROTOCOL) {
    return showMessage(
      "Extension updated",
      "Click Grabbit's ↻ (reload) icon on chrome://extensions, then refresh the Instagram tab (F5)."
    );
  }

  if (!res.ok || !res.set || !Array.isArray(res.set.items)) {
    if (res.reason === "no-post") {
      return showMessage("No post found", "Open a post, reel, story or profile; in the feed, scroll the post to the middle of the screen.");
    }
    const [t, d] = NO_DATA[(res && res.route) || "post"] || NO_DATA.post;
    return showMessage(t, d);
  }

  set = res.set;
  showView();
}

init().finally(watchJob);
