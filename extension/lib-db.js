// Grabbit kütüphanesi: eklentinin kendi IndexedDB'si (sadece bu bilgisayarda).
// background.js (importScripts) ve library.html aynı dosyayı kullanır.
// Kayıt: { shortcode, link, username, mediaId, takenAt, caption, type, count,
//          collections[], tags[], note, thumb (Blob|null), addedAt, status: "saved"|"unsaved", statusAt }
const GrabbitDB = (() => {
  const STORE = "library";
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open("grabbit", 1);
      r.onupgradeneeded = () => {
        const s = r.result.createObjectStore(STORE, { keyPath: "shortcode" });
        s.createIndex("mediaId", "mediaId");
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => {
        dbp = null;
        reject(r.error);
      };
    });
    return dbp;
  }

  const req = (r) =>
    new Promise((resolve, reject) => {
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });

  // fn içinde sadece IndexedDB istekleri bekle (fetch vb. işlemi kapatır).
  async function tx(mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      let out;
      Promise.resolve(fn(t.objectStore(STORE))).then((v) => (out = v), (e) => {
        try {
          t.abort();
        } catch {}
        reject(e);
      });
      t.oncomplete = () => resolve(out);
      t.onerror = t.onabort = () => reject(t.error);
    });
  }

  return {
    all: () => tx("readonly", (s) => req(s.getAll())),
    keys: () => tx("readonly", (s) => req(s.getAllKeys())),
    get: (sc) => tx("readonly", (s) => req(s.get(sc))),
    byMediaId: (id) => tx("readonly", (s) => req(s.index("mediaId").get(String(id)))),
    // update(old) -> yeni kayıt ya da null (değişiklik yok). Değişen kayıt sayısını döner.
    async modify(shortcodes, update) {
      return tx("readwrite", async (s) => {
        let n = 0;
        for (const sc of shortcodes) {
          const old = await req(s.get(sc));
          const next = update(old || null, sc);
          if (next) {
            s.put(next);
            n++;
          }
        }
        return n;
      });
    },
    // Kütüphaneyi verilen kayıtlarla değiştirir (tek işlem: yarıda kalırsa eski hali durur).
    // merge(old | null, rec) -> yazılacak kayıt.
    replaceAll: (records, merge) =>
      tx("readwrite", async (s) => {
        const old = new Map((await req(s.getAll())).map((r) => [r.shortcode, r]));
        s.clear();
        for (const r of records) s.put(merge(old.get(r.shortcode) || null, r));
        return records.length;
      }),
    remove: (shortcodes) =>
      tx("readwrite", (s) => {
        for (const sc of shortcodes) s.delete(sc);
        return shortcodes.length;
      }),
  };
})();
