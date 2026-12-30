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

  return { NOTE_MAX, TAG_MAX, addTag, dropTag, renameTag, header, parseHeader, cleanRecord, mergeRecord, lines, sameTag: same };
})();
