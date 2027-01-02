// Kütüphane sayfasının saf yardımcıları (DOM ve chrome API'si yok; tests/ altında test edilir):
// etiket işlemleri, tür süzgeci, yedekleme biçimi.
const GrabbitLib = (() => {
  const NOTE_MAX = 1000;
  const TAG_MAX = 40;
  const SC_OK = /^[A-Za-z0-9_-]{5,64}$/;
  const ID_OK = /^\d{3,30}$/;
  const TYPES = ["image", "video", "carousel"];

  const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
  const list = (v, max, each) => (Array.isArray(v) ? [...new Set(v.map((x) => str(x, each).trim()).filter(Boolean))].slice(0, max) : []);
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();

  // ---- Etiketler (büyük/küçük harf farkı ayrı etiket sayılmaz) ----
  const addTag = (tags, t) => (tags.some((x) => same(x, t)) ? tags : tags.concat(t));
  const dropTag = (tags, t) => tags.filter((x) => x !== t);

  // from -> to; to zaten varsa birleşir (tekrar etmez), sıra korunur.
  function renameTag(tags, from, to) {
    if (!tags.includes(from)) return tags;
    const out = [];
    for (const x of tags) {
      const next = x === from ? to : x;
      if (!out.some((y) => same(y, next))) out.push(next);
    }
    return out;
  }

  // ---- Yedek: ilk satır başlık, sonraki her satır bir kayıt (büyük kütüphane tek dev metne dönüşmesin) ----
  const FORMAT = "grabbit-library";
  const FORMAT_VERSION = 1;
  const header = (tags, count) => JSON.stringify({ format: FORMAT, version: FORMAT_VERSION, exportedAt: new Date().toISOString(), count, tags }) + "\n";

  function parseHeader(line) {
    let h;
    try {
      h = JSON.parse(line);
    } catch {}
    if (!h || h.format !== FORMAT) throw new Error("This isn't a Grabbit library backup.");
    if (!(h.version <= FORMAT_VERSION)) throw new Error("This backup was made by a newer Grabbit. Update Grabbit first.");
    return { tags: list(h.tags, 1000, TAG_MAX) };
  }

  // Dosyadan gelen kayda güvenme: alanları tek tek doğrula. Geçersizse null. (thumb: data URL metni ya da null)
  function cleanRecord(r) {
    if (!r || typeof r !== "object" || !SC_OK.test(r.shortcode)) return null;
    const now = Date.now();
    const addedAt = Number(r.addedAt) || now;
    return {
      shortcode: r.shortcode,
      link: `https://www.instagram.com/p/${r.shortcode}/`,
      username: str(r.username, 64) || "unknown",
      mediaId: ID_OK.test(r.mediaId || "") ? r.mediaId : "",
      takenAt: Number(r.takenAt) || null,
      caption: str(r.caption, 2000),
      type: TYPES.includes(r.type) ? r.type : "image",
      count: Math.max(1, Math.min(20, Number(r.count) || 1)),
      collections: list(r.collections, 200, 80),
      tags: list(r.tags, 200, TAG_MAX),
      note: str(r.note, NOTE_MAX),
      thumb: /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(r.thumb || "") ? r.thumb : null,
      addedAt,
      status: r.status === "unsaved" ? "unsaved" : "saved",
      statusAt: Number(r.statusAt) || addedAt,
    };
  }

  // Yedekten dönen kayıt mevcut kaydı ezmez: etiketler/koleksiyonlar birleşir, boş alanlar dolar.
  // Durum için en son görülen kazanır.
  function mergeRecord(old, rec) {
    if (!old) return rec;
    const newer = (rec.statusAt || 0) > (old.statusAt || 0) ? rec : old;
    return {
      ...old,
      username: old.username && old.username !== "unknown" ? old.username : rec.username,
      mediaId: old.mediaId || rec.mediaId,
      takenAt: old.takenAt || rec.takenAt,
      caption: old.caption || rec.caption,
      collections: [...new Set([...(old.collections || []), ...rec.collections])],
      tags: rec.tags.reduce(addTag, old.tags || []),
      note: old.note || rec.note,
      thumb: old.thumb || rec.thumb,
      addedAt: Math.min(old.addedAt || rec.addedAt, rec.addedAt),
      status: newer.status,
      statusAt: newer.statusAt,
    };
  }

  // ---- Instagram "bilgilerini indir" dosyası (saved_posts.json) ----
  // Instagram UTF-8 baytlarını tek tek \u00xx olarak yazar; geri çevir.
  function fixText(s) {
    if (typeof s !== "string") return "";
    if (!/[\u0080-\u00ff]/.test(s) || /[^\u0000-\u00ff]/.test(s)) return s;
    return new TextDecoder().decode(Uint8Array.from(s, (c) => c.charCodeAt(0)));
  }

  // Gönderi kodunun ilk 11 karakteri medya kimliğidir; kimliğin üst bitleri de yüklenme zamanıdır.
  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  function idFromCode(sc) {
    let n = 0n;
    for (const c of sc.slice(0, 11)) n = n * 64n + BigInt(B64.indexOf(c));
    return { mediaId: String(n), takenAt: Math.floor((Number(n >> 23n) + 1314220021721) / 1000) };
  }

  // Alan adları hesabın dilinde gelir ("Açıklama", "Caption"…); bu yüzden ada değil yapıya bakılır.
  function parseInstagramExport(data) {
    const rows = Array.isArray(data) ? data : [];
    const byCode = new Map();
    let skipped = 0;
    for (const row of rows) {
      const vals = row && Array.isArray(row.label_values) ? row.label_values.filter(Boolean) : [];
      const m = vals.map((v) => /^https:\/\/www\.instagram\.com\/(p|reel|tv)\/([A-Za-z0-9_-]+)\/?$/.exec(v.href || "")).find(Boolean);
      if (!m || !SC_OK.test(m[2])) {
        skipped++;
        continue;
      }
      // Sahibi: tek kişilik grup, içinde üç alan (adres, ad, kullanıcı adı). Konu etiketlerinde tek alan var.
      const groups = vals.map((v) => v.dict && v.dict[0] && v.dict[0].dict).filter(Array.isArray);
      const owner = groups.find((g) => g.length === 3);
      const username = owner ? fixText(owner[2].value) : "";
      const text = vals.find((v) => !v.href && typeof v.value === "string" && v.value);
      const addedAt = (Number(row.timestamp) || 0) * 1000;
      const rec = cleanRecord({
        shortcode: m[2],
        username: /^[A-Za-z0-9._]{1,30}$/.test(username) ? username : "",
        caption: text ? fixText(text.value) : "",
        type: m[1] === "p" ? "image" : "video",
        addedAt,
        ...idFromCode(m[2]),
      });
      if (!byCode.has(rec.shortcode)) byCode.set(rec.shortcode, rec);
    }
    const records = [...byCode.values()];
    if (!records.length) throw new Error("No saved posts found. Choose saved_posts.json from your Instagram download.");
    // Dosya alındığında hepsi kayıtlıydı: durum zamanı olarak en yeni kaydı kullan.
    const asOf = records.reduce((n, r) => Math.max(n, r.addedAt), 0);
    for (const r of records) r.statusAt = asOf;
    return { records, skipped };
  }

  // Kütüphanede zaten olan gönderinin etiketi, notu, önizlemesi kalır; kaydedilme tarihi dosyadan gelir.
  const importRecord = (old, rec) => (old ? { ...mergeRecord(old, rec), addedAt: rec.addedAt } : rec);

  // Akışı satır satır verir (dosyanın tamamını belleğe almadan).
  async function* lines(stream) {
    const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
    let parts = [];
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunks = value.split("\n");
      for (let i = 0; i < chunks.length; i++) {
        parts.push(chunks[i]);
        if (i === chunks.length - 1) break;
        yield parts.join("");
        parts = [];
      }
    }
    const last = parts.join("");
    if (last) yield last;
  }

  return { NOTE_MAX, TAG_MAX, addTag, dropTag, renameTag, header, parseHeader, cleanRecord, mergeRecord, parseInstagramExport, importRecord, lines, sameTag: same };
})();
