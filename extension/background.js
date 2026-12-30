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
// onFile: her dosya bitince (başarılı ya da değil) çağrılır.
async function runDownloads({ folder: sub, username, files, caption }, onFile = () => {}) {
  const folder = `${ROOT}/${safeSegment(sub || username, "unknown")}`;
  const errors = [];
  const pending = [];
  const list = Array.isArray(files) ? files : [];
  const tracked = (p) => p.then((r) => (onFile(), r));

  for (let i = 0; i < list.length; i++) {
    const f = list[i] || {};
    const name = safeSegment(f.name, `file_${i + 1}`);
    let u;
    try {
      u = new URL(f.url);
    } catch {
      errors.push(`${name}: invalid URL`);
      onFile();
      continue;
    }
    if (u.protocol !== "https:" || !ALLOWED_HOST.test(u.hostname)) {
      errors.push(`${name}: host not allowed`);
      onFile();
      continue;
    }
    const ext = /^[a-z0-9]{2,5}$/.test(f.ext) ? f.ext.replace(JPEG_ALIASES, "jpg") : "bin";
    pending.push(tracked((await startOne(u.href, `${folder}/${name}.${ext}`, name)).done));
    if (i < list.length - 1) await sleep(GAP_MS);
  }

  if (caption && typeof caption.text === "string") {
    const name = safeSegment(caption.name, "caption");
    const url = "data:text/plain;charset=utf-8," + encodeURIComponent("﻿" + caption.text.slice(0, MAX_CAPTION));
    pending.push(tracked((await startOne(url, `${folder}/${name}.txt`, `${name}.txt`)).done));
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

// ---------- İndirme işi ----------
// Popup kapanınca popup'taki kod da ölür; bu yüzden tüm liste burada yürür. Popup sadece işi
// başlatır ve durumu chrome.storage.session "job" kaydından izler.
// job: { id, state: "running"|"done"|"interrupted", fromCart, total, finished, ok, errors[], folders[] }
let job = null;

// Service worker iş sürerken öldüyse kayıt "running" kalır; açılışta yarıda kaldı diye işaretle.
// Sepetten sadece inen gönderiler silindiği için kalanlar tekrar indirilebilir.
const jobReady = chrome.storage.session
  .get("job")
  .then(async ({ job: old }) => {
    if (!old || old.state !== "running") return;
    await chrome.storage.session.set({ job: { ...old, state: "interrupted" } });
    badge("!");
  })
  .catch(() => {});

function badge(text) {
  chrome.action.setBadgeBackgroundColor({ color: text === "!" ? "#d33a5c" : "#4f2ff0" }).catch(() => {});
  chrome.action.setBadgeText({ text }).catch(() => {});
}

let jobWrites = Promise.resolve();
function publishJob() {
  const copy = { ...job, errors: job.errors.slice(0, 50), folders: [...job.folders] };
  if (copy.state === "running") badge(String(copy.total - copy.finished));
  else badge(copy.errors.length ? "!" : "✓");
  jobWrites = jobWrites.then(() => chrome.storage.session.set({ job: copy })).catch(() => {});
  return jobWrites;
}

async function dropFromCart(shortcode) {
  const { cart } = await chrome.storage.local.get({ cart: [] });
  if (Array.isArray(cart)) await chrome.storage.local.set({ cart: cart.filter((p) => p && p.shortcode !== shortcode) });
}

async function startJob(msg) {
  await jobReady;
  if (job && job.state === "running") return { ok: false, error: "busy" };
  const groups = (Array.isArray(msg.groups) ? msg.groups : []).filter((g) => g && Array.isArray(g.files) && g.files.length);
  if (!groups.length) return { ok: false, error: "nothing to download" };
  job = {
    id: Date.now(),
    state: "running",
    fromCart: !!msg.fromCart,
    total: groups.reduce((n, g) => n + g.files.length + (g.caption ? 1 : 0), 0),
    finished: 0,
    ok: 0,
    errors: [],
    folders: [],
  };
  const id = job.id;
  await publishJob();
  runJob(groups);
  return { ok: true, id };
}

async function runJob(groups) {
  // Büyük bir video inerken olay gelmezse Chrome worker'ı 30 sn'de kapatır; iş bitene kadar uyanık tut.
  const awake = setInterval(() => chrome.runtime.getPlatformInfo().catch(() => {}), 20_000);
  try {
    for (const g of groups) {
      try {
        const res = await runDownloads(g, () => {
          job.finished++;
          publishJob();
        });
        job.ok += res.ok;
        job.errors.push(...res.errors);
        const name = res.folder.slice(ROOT.length + 1);
        if (!job.folders.includes(name)) job.folders.push(name);
        if (job.fromCart && !res.errors.length) await dropFromCart(g.shortcode);
      } catch (e) {
        job.errors.push(`${g.folder}: ${errText(e)}`);
      }
    }
  } finally {
    clearInterval(awake);
    job.state = "done";
    await publishJob();
  }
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

// fn'i en fazla n tanesi aynı anda olacak şekilde çalıştır.
async function mapLimit(list, n, fn) {
  let i = 0;
  const worker = async () => {
    while (i < list.length) await fn(list[i++]);
  };
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, worker));
}

const THUMB_PARALLEL = 4;
const bump = () => chrome.storage.local.set({ libRev: Date.now() }).catch(() => {});

async function libAdd(entries) {
  const list = (Array.isArray(entries) ? entries : []).filter((e) => e && SC_OK.test(e.shortcode)).slice(0, 60);
  const thumbs = new Map();
  await mapLimit(list, THUMB_PARALLEL, async (e) => {
    const old = await GrabbitDB.get(e.shortcode);
    if (!old || !old.thumb) thumbs.set(e.shortcode, await makeThumb(e.thumbUrl));
  });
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
      ...old, // not gibi burada bilinmeyen alanlar korunsun
      shortcode: sc,
      link: `https://www.instagram.com/p/${sc}/`,
      username,
      mediaId: ID_OK.test(e.mediaId || "") ? e.mediaId : (old && old.mediaId) || "",
      takenAt: Number(e.takenAt) || (old && old.takenAt) || null,
      caption: str(e.caption, 2000) || (old && old.caption) || "",
      type: ["image", "video", "carousel"].includes(e.type) ? e.type : (old && old.type) || "image",
      count: Math.max(1, Math.min(20, Number(e.count) || (old && old.count) || 1)),
      collections: [...cols],
      tags: (old && old.tags) || [],
      thumb: (old && old.thumb) || thumbs.get(sc) || null,
      addedAt: (old && old.addedAt) || now,
      status: "saved",
      statusAt: now,
    };
  });
  bump();
  return { ok: true, added, updated: byCode.size - added };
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

// keys: kütüphanedeki gönderiler. collection verilirse inCollection: bunlardan o koleksiyonda olduğu
// bilinenler (panel, kütüphanede olup koleksiyon adı eksik olanları da ekleyebilsin).
async function libKeys({ collection }) {
  const col = str(collection, 80);
  if (!col) return { ok: true, keys: await GrabbitDB.keys() };
  const all = await GrabbitDB.all();
  return {
    ok: true,
    keys: all.map((r) => r.shortcode),
    inCollection: all.filter((r) => (r.collections || []).includes(col)).map((r) => r.shortcode),
  };
}

const LIB = {
  "grabbit:libKeys": (msg) => libKeys(msg),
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
  if (msg.type !== "grabbit:download" && msg.type !== "grabbit:job") return;
  if (sender.id !== chrome.runtime.id || !String(sender.url || "").startsWith(chrome.runtime.getURL(""))) return;
  if (msg.type === "grabbit:job") {
    startJob(msg).then(send, (e) => send({ ok: false, error: errText(e) }));
    return true;
  }
  runDownloads(msg).then(send, (e) => send({ ok: 0, errors: [String(e)] }));
  return true;
});
