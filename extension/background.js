// İndirmeleri sırayla başlatır, sonra hepsinin bitmesini bekler: İndirilenler/InstaSaved/<klasör>/<dosya adı>
const ROOT = "InstaSaved";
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
  SERVER_FORBIDDEN: "sunucu reddetti (bağlantının süresi dolmuş olabilir)",
  SERVER_UNAUTHORIZED: "sunucu reddetti (bağlantının süresi dolmuş olabilir)",
  SERVER_BAD_CONTENT: "dosya sunucuda bulunamadı",
  SERVER_FAILED: "sunucu hatası",
  NETWORK_FAILED: "ağ hatası",
  NETWORK_TIMEOUT: "ağ zaman aşımı",
  NETWORK_DISCONNECTED: "internet bağlantısı koptu",
  FILE_NO_SPACE: "diskte yer yok",
  FILE_ACCESS_DENIED: "klasöre yazma izni yok",
  USER_CANCELED: "iptal edildi",
};
const reasonText = (r) => REASONS[r] || r || "bilinmeyen hata";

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

function waitForDownload(id) {
  const p = new Promise((resolve) => waiters.set(id, resolve));
  // Olay, dinleyici kurulmadan önce gelmiş olabilir: mevcut durumu bir kez kontrol et.
  chrome.downloads.search({ id }).then(
    ([d]) => {
      if (!d) settle(id, { ok: false, error: "indirme kaybolmuş" });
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
      errors.push(`${name}: geçersiz adres`);
      continue;
    }
    if (u.protocol !== "https:" || !ALLOWED_HOST.test(u.hostname)) {
      errors.push(`${name}: izin verilmeyen sunucu`);
      continue;
    }
    const ext = /^[a-z0-9]{2,5}$/.test(f.ext) ? f.ext : "bin";
    pending.push((await startOne(u.href, `${folder}/${name}.${ext}`, name)).done);
    if (i < list.length - 1) await sleep(GAP_MS);
  }

  if (caption && typeof caption.text === "string") {
    const name = safeSegment(caption.name, "aciklama");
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

chrome.runtime.onMessage.addListener((msg, sender, send) => {
  if (!msg) return;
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
