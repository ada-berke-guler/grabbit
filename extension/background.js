// İndirmeleri sırayla başlatır, sonra hepsinin bitmesini bekler: İndirilenler/Grabbit/<klasör>/<dosya adı>
// Ayrıca kaydedilenler kütüphanesini (lib-db.js) yönetir. Instagram'a istek atmaz; sadece
// kütüphaneye eklenen gönderinin küçük resmini CDN'den bir kez alıp küçültür.
importScripts("lib-db.js");
const ROOT = "Grabbit";
const ALLOWED_HOST = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/i;
const GAP_MS = 400;
const MAX_CAPTION = 100_000;

function safeSegment(s, fallback) {
  let out = String(s ?? "")
    .replace(/[\u0000-\u001f<>:"/\\|?*~]/g, "_")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 120);
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(out)) out = "_" + out;
  return out || fallback;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errText = (e) => (e && e.message ? e.message : String(e));

// chrome.downloads.download() indirme *başlayınca* döner; sonucu (bitti / yarıda kaldı)
// onChanged ile ayrıca beklemek gerekir. Aksi halde süresi dolmuş link (403) "başarılı" sayılır.
const waiters = new Map(); // downloadId -> resolve({ ok, error })

const REASONS = {
  SERVER_FORBIDDEN: "server refused (the link may have expired)",
  SERVER_UNAUTHORIZED: "server refused (the link may have expired)",
  SERVER_BAD_CONTENT: "file not found on server",
  SERVER_FAILED: "server error",
  NETWORK_FAILED: "network error",
  NETWORK_TIMEOUT: "network timeout",
  NETWORK_DISCONNECTED: "internet connection lost",
  FILE_NO_SPACE: "not enough disk space",
  FILE_ACCESS_DENIED: "no permission to write to folder",
  USER_CANCELED: "canceled",
};
const reasonText = (r) => REASONS[r] || r || "unknown error";

function settle(id, result) {
  const resolve = waiters.get(id);
  if (!resolve) return;
  waiters.delete(id);
  resolve(result);
}

chrome.downloads.onChanged.addListener((d) => {
  if (!waiters.has(d.id) || !d.state) return;
  if (d.state.current === "complete") settle(d.id, { ok: true });
  else if (d.state.current === "interrupted") settle(d.id, { ok: false, error: reasonText(d.error && d.error.current) });
});

// .jfif (ve eşleri) aslında düz JPEG'dir; bazı programlar açamaz. Grabbit kendi indirmelerinde
// uzantıyı .jpg yapar (sadece ad değişir, bayt bayt aynı dosya).
// chrome.downloads.onDeterminingFilename KULLANMA: Chrome'daki her indirmeye girer ve boş suggest()
// bile başka eklentilerin (ve Grabbit'in) istediği klasör yolunu siler; dosyalar Downloads köküne iner.
const JPEG_ALIASES = /^(jfif|jfi|jif|pjpeg|pjp)$/i;

function waitForDownload(id) {
  const p = new Promise((resolve) => waiters.set(id, resolve));
  // Olay, dinleyici kurulmadan önce gelmiş olabilir: mevcut durumu bir kez kontrol et.
  chrome.downloads.search({ id }).then(
    ([d]) => {
      if (!d) settle(id, { ok: false, error: "download disappeared" });
      else if (d.state === "complete") settle(id, { ok: true });
      else if (d.state === "interrupted") settle(id, { ok: false, error: reasonText(d.error) });
    },
    () => {}
  );
  return p;
}

// İndirmeyi başlatır ve başladığı anda { done } döner; done sonucu bekler (hiç reddedilmez).
// (Promise'i nesneye sarıyoruz ki await başlatmayı beklesin, bitişi değil.)
async function startOne(url, filename, label) {
  try {
    const id = await chrome.downloads.download({ url, filename, conflictAction: "uniquify", saveAs: false });
    return { done: waitForDownload(id).then((r) => (r.ok ? r : { ok: false, error: `${label}: ${r.error}` })) };
  } catch (e) {
    return { done: Promise.resolve({ ok: false, error: `${label}: ${errText(e)}` }) };
  }
}

// folder: kullanıcı adı ya da kullanıcının oluşturduğu klasör adı (tek seviye).
// caption: { name, text } — isteğe bağlı açıklama dosyası (.txt).
async function runDownloads({ folder: sub, username, files, caption }) {
  const folder = `${ROOT}/${safeSegment(sub || username, "unknown")}`;
  const errors = [];
  const pending = [];
  const list = Array.isArray(files) ? files : [];

  for (let i = 0; i < list.length; i++) {
    const f = list[i] || {};
    const name = safeSegment(f.name, `file_${i + 1}`);
    let u;
    try {
      u = new URL(f.url);
    } catch {
      errors.push(`${name}: invalid URL`);
      continue;
    }
    if (u.protocol !== "https:" || !ALLOWED_HOST.test(u.hostname)) {
      errors.push(`${name}: host not allowed`);
      continue;
    }
    const ext = /^[a-z0-9]{2,5}$/.test(f.ext) ? f.ext.replace(JPEG_ALIASES, "jpg") : "bin";
    pending.push((await startOne(u.href, `${folder}/${name}.${ext}`, name)).done);
    if (i < list.length - 1) await sleep(GAP_MS);
  }

  if (caption && typeof caption.text === "string") {
    const name = safeSegment(caption.name, "caption");
    const url = "data:text/plain;charset=utf-8," + encodeURIComponent("﻿" + caption.text.slice(0, MAX_CAPTION));
    pending.push((await startOne(url, `${folder}/${name}.txt`, `${name}.txt`)).done);
  }

  // Başlatılan tüm indirmelerin gerçekten bitmesini bekle.
  const results = await Promise.all(pending);
  let ok = 0;
  for (const r of results) {
    if (r.ok) ok++;
    else errors.push(r.error);
  }
  return { ok, errors, folder };
}

// Post üstündeki butondan / sepet butonundan: popup'ı aç, ne gösterileceğini bırak.
async function openFor(tab, msg) {
  const pending = {
    tabId: tab.id,
    mode: msg.mode === "cart" ? "cart" : "set",
    shortcode: typeof msg.shortcode === "string" ? msg.shortcode.slice(0, 64) : null,
    at: Date.now(),
  };
  await chrome.storage.session.set({ pending });
  try {
    await chrome.action.openPopup({ windowId: tab.windowId });
    return { ok: true };
  } catch (e) {
    await chrome.storage.session.remove("pending").catch(() => {});
    return { ok: false, error: errText(e) };
  }
}

// ---------- Kaydedilenler kütüphanesi ----------
const SC_OK = /^[A-Za-z0-9_-]{5,64}$/;
const ID_OK = /^\d{3,30}$/;
const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");

// Küçük resmi CDN'den bir kez al, 360px'e küçült, Blob olarak sakla (CDN linkleri zamanla bozulur).
async function makeThumb(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || !ALLOWED_HOST.test(u.hostname)) return null;
    const r = await fetch(u.href, { credentials: "omit" });
    if (!r.ok) return null;
    const bmp = await createImageBitmap(await r.blob());
    const k = Math.min(1, 360 / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k));
    const h = Math.max(1, Math.round(bmp.height * k));
    const c = new OffscreenCanvas(w, h);
    c.getContext("2d").drawImage(bmp, 0, 0, w, h);
    bmp.close();
    return await c.convertToBlob({ type: "image/jpeg", quality: 0.82 });
  } catch {
    return null;
  }
}

const bump = () => chrome.storage.local.set({ libRev: Date.now() }).catch(() => {});

async function libAdd(entries) {
  const list = (Array.isArray(entries) ? entries : []).filter((e) => e && SC_OK.test(e.shortcode)).slice(0, 60);
  const thumbs = new Map();
  for (const e of list) {
    const old = await GrabbitDB.get(e.shortcode);
    if (!old || !old.thumb) thumbs.set(e.shortcode, await makeThumb(e.thumbUrl));
  }
  const now = Date.now();
  const byCode = new Map(list.map((e) => [e.shortcode, e]));
  let added = 0;
  await GrabbitDB.modify([...byCode.keys()], (old, sc) => {
    const e = byCode.get(sc);
    if (!old) added++;
    const username = e.username && e.username !== "unknown" ? str(e.username, 64) : (old && old.username) || "unknown";
    const cols = new Set((old && old.collections) || []);
    if (e.collection) cols.add(str(e.collection, 80));
    return {
      shortcode: sc,
      link: `https://www.instagram.com/p/${sc}/`,
      username,
      mediaId: ID_OK.test(e.mediaId || "") ? e.mediaId : (old && old.mediaId) || "",
      takenAt: Number(e.takenAt) || (old && old.takenAt) || null,
      caption: str(e.caption, 2000) || (old && old.caption) || "",
      type: ["image", "video", "carousel"].includes(e.type) ? e.type : (old && old.type) || "image",
      count: Math.max(1, Math.min(20, Number(e.count) || 1)),
      collections: [...cols],
      tags: (old && old.tags) || [],
      thumb: (old && old.thumb) || thumbs.get(sc) || null,
      addedAt: (old && old.addedAt) || now,
      status: "saved",
      statusAt: now,
    };
  });
  bump();
  return { ok: true, added, updated: list.length - added };
}

// Kayıt/kayıttan çıkarma olayı (kullanıcı Instagram'da düğmeye bastı) ya da
// sayfanın yüklediği veride görülen "kaydedildi mi" bilgisi.
async function libStatus(list) {
  const items = (Array.isArray(list) ? list : []).slice(0, 500);
  const byCode = new Map();
  for (const it of items) {
    if (!it || typeof it.saved !== "boolean") continue;
    let sc = SC_OK.test(it.shortcode || "") ? it.shortcode : null;
    if (!sc && ID_OK.test(it.mediaId || "")) {
      const rec = await GrabbitDB.byMediaId(it.mediaId);
      sc = rec ? rec.shortcode : null;
    }
    if (sc) byCode.set(sc, it);
  }
  if (!byCode.size) return { ok: true, changed: 0 };
  const now = Date.now();
  const changed = await GrabbitDB.modify([...byCode.keys()], (old, sc) => {
    if (!old) return null;
    const it = byCode.get(sc);
    const status = it.saved ? "saved" : "unsaved";
    const fillUser = old.username === "unknown" && it.username && it.username !== "unknown";
    const fillId = !old.mediaId && ID_OK.test(it.mediaId || "");
    if (old.status === status && !fillUser && !fillId) return null;
    return {
      ...old,
      status,
      statusAt: old.status === status ? old.statusAt : now,
      username: fillUser ? str(it.username, 64) : old.username,
      mediaId: fillId ? it.mediaId : old.mediaId,
    };
  });
  if (changed) bump();
  return { ok: true, changed };
}

const LIB = {
  "grabbit:libKeys": () => GrabbitDB.keys().then((keys) => ({ ok: true, keys })),
  "grabbit:libAdd": (msg) => libAdd(msg.entries),
  "grabbit:libStatus": (msg) => libStatus(msg.list),
  "grabbit:getZoom": (_msg, sender) =>
    sender.tab ? chrome.tabs.getZoom(sender.tab.id).then((zoom) => ({ ok: true, zoom })) : Promise.resolve({ ok: false }),
  // Otomatik kaydırma: sadece bu sekmeyi küçült (per-tab), bitince eski yakınlaştırmaya dön.
  "grabbit:autoZoom": async (msg, sender) => {
    if (!sender.tab) return { ok: false };
    const id = sender.tab.id;
    const z = Number(msg.zoom);
    if (!(z >= 0.25 && z <= 5)) return { ok: false };
    const prev = await chrome.tabs.getZoom(id);
    await chrome.tabs.setZoomSettings(id, { scope: "per-tab" });
    await chrome.tabs.setZoom(id, z);
    return { ok: true, prev };
  },
  "grabbit:autoZoomRestore": async (msg, sender) => {
    if (!sender.tab) return { ok: false };
    const id = sender.tab.id;
    await chrome.tabs.setZoomSettings(id, { scope: "per-origin" }).catch(() => {});
    const z = Number(msg.zoom);
    if (z >= 0.25 && z <= 5) await chrome.tabs.setZoom(id, z);
    return { ok: true };
  },
  "grabbit:openLibrary": () => chrome.tabs.create({ url: chrome.runtime.getURL("library.html") }).then(() => ({ ok: true })),
};

// Sayfa yakınlaştırması değişince kaydedilenler paneline bildir (panel boyutunu sabit tutar).
chrome.tabs.onZoomChange.addListener(({ tabId, newZoomFactor }) => {
  chrome.tabs.sendMessage(tabId, { type: "grabbit:zoom", zoom: newZoomFactor }).catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, sender, send) => {
  if (!msg) return;
  if (LIB[msg.type]) {
    if (sender.id !== chrome.runtime.id) return;
    LIB[msg.type](msg, sender).then(send, (e) => send({ ok: false, error: errText(e) }));
    return true;
  }
  if (msg.type === "grabbit:open") {
    if (sender.id !== chrome.runtime.id || !sender.tab) return;
    openFor(sender.tab, msg).then(send, (e) => send({ ok: false, error: errText(e) }));
    return true;
  }
  if (msg.type !== "grabbit:download") return;
  if (sender.id !== chrome.runtime.id || !String(sender.url || "").startsWith(chrome.runtime.getURL(""))) return;
  runDownloads(msg).then(send, (e) => send({ ok: 0, errors: [String(e)] }));
  return true;
});
