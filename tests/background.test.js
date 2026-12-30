// background.js: indirme işi ve kütüphaneye ekleme.
const test = require("node:test");
const assert = require("node:assert/strict");
const { run, event, storageArea, tick, plain } = require("./helpers");

const URL_OK = "https://scontent.cdninstagram.com/a.jpg";

function boot({ cart = [], session = {}, records = [], fail = () => false, fetchImpl } = {}) {
  const db = new Map(records.map((r) => [r.shortcode, r]));
  const downloads = [];
  const onMessage = event();
  const local = storageArea({ cart });
  const sess = storageArea(session);
  const badge = [];
  run(["background.js"], {
    importScripts() {},
    fetch: fetchImpl || (async () => ({ ok: false })),
    GrabbitDB: {
      keys: async () => [...db.keys()],
      all: async () => [...db.values()],
      get: async (k) => db.get(k),
      byMediaId: async (id) => [...db.values()].find((r) => r.mediaId === id),
      modify: async (codes, fn) => {
        let n = 0;
        for (const c of codes) {
          const next = fn(db.get(c) || null, c);
          if (next) db.set(c, next), n++;
        }
        return n;
      },
    },
    chrome: {
      runtime: { id: "x", onMessage, getURL: (p) => "chrome-extension://x/" + p, getPlatformInfo: async () => ({}) },
      storage: { local, session: sess },
      tabs: { onZoomChange: event() },
      action: { setBadgeText: async ({ text }) => void badge.push(text), setBadgeBackgroundColor: async () => {} },
      downloads: {
        onChanged: event(),
        download: async (o) => downloads.push(o),
        search: async ({ id }) => [fail(downloads[id - 1]) ? { state: "interrupted", error: "SERVER_FORBIDDEN" } : { state: "complete" }],
      },
    },
  });
  const send = (msg, url = "chrome-extension://x/popup.html") =>
    new Promise((resolve) => {
      const r = onMessage.emit(msg, { id: "x", url }, (v) => resolve(plain(v)));
      if (!r.includes(true)) resolve(undefined);
    });
  const finish = async () => {
    for (let i = 0; i < 500; i++) {
      if (sess.data.job && sess.data.job.state !== "running") return sess.data.job;
      await tick(10);
    }
    throw new Error("job didn't finish");
  };
  return { db, downloads, local, sess, badge, send, finish };
}

const group = (sc, url = URL_OK) => ({ folder: "ayse", shortcode: sc, files: [{ url, ext: "jpg", name: sc }], caption: null });

test("cart job runs on its own and only keeps failed posts in the cart", async () => {
  const b = boot({ cart: [{ shortcode: "A" }, { shortcode: "B" }, { shortcode: "C" }], fail: (d) => d.filename.includes("/B.") });
  const res = await b.send({ type: "grabbit:job", fromCart: true, groups: ["A", "B", "C"].map((s) => group(s)) });
  assert.equal(res.ok, true); // yanıt iş bitmeden gelir; popup'a bağlı değil
  const job = await b.finish();
  assert.deepEqual([job.state, job.total, job.finished, job.ok, job.errors.length], ["done", 3, 3, 2, 1]);
  assert.deepEqual(b.local.data.cart, [{ shortcode: "B" }]);
  assert.deepEqual(b.downloads.map((d) => d.filename), ["Grabbit/ayse/A.jpg", "Grabbit/ayse/B.jpg", "Grabbit/ayse/C.jpg"]);
  assert.equal(b.badge.at(-1), "!");
});

test("a single-post job leaves the cart alone", async () => {
  const b = boot({ cart: [{ shortcode: "A" }] });
  await b.send({ type: "grabbit:job", fromCart: false, groups: [group("A")] });
  await b.finish();
  assert.equal(b.local.data.cart.length, 1);
  assert.equal(b.badge.at(-1), "✓");
});

test("a second job is refused while one is running", async () => {
  const b = boot();
  const two = { ...group("A"), files: [...group("A").files, ...group("B").files] };
  await b.send({ type: "grabbit:job", groups: [two] });
  assert.deepEqual(await b.send({ type: "grabbit:job", groups: [group("C")] }), { ok: false, error: "busy" });
  await b.finish();
});

test("a job cut off by a worker restart is marked interrupted", async () => {
  const b = boot({ session: { job: { id: 1, state: "running", total: 5, finished: 2, errors: [], folders: [] } } });
  await tick(5);
  assert.equal(b.sess.data.job.state, "interrupted");
});

test("only Instagram's CDN, only from extension pages", async () => {
  const b = boot();
  await b.send({ type: "grabbit:job", groups: [group("A", "https://evil.example/a.jpg")] });
  const job = await b.finish();
  assert.deepEqual([b.downloads.length, job.finished, job.errors.length], [0, 1, 1]);
  assert.equal(await b.send({ type: "grabbit:job", groups: [group("A")] }, "https://www.instagram.com/"), undefined);
});

test("saving again from a collection adds its name and keeps everything else", async () => {
  const old = { shortcode: "ABCDE", username: "ayse", type: "carousel", count: 4, caption: "c", collections: [], tags: ["t"], note: "n", thumb: "x", addedAt: 5, status: "saved", statusAt: 5 };
  const b = boot({ records: [old] });
  let keys = await b.send({ type: "grabbit:libKeys", collection: "food" });
  assert.deepEqual([keys.keys, keys.inCollection], [["ABCDE"], []]);
  await b.send({ type: "grabbit:libAdd", entries: [{ shortcode: "ABCDE", username: "unknown", collection: "food" }] });
  const { statusAt, ...rec } = b.db.get("ABCDE");
  const { statusAt: _s, ...want } = old;
  assert.deepEqual(plain(rec), { ...want, collections: ["food"], link: "https://www.instagram.com/p/ABCDE/", mediaId: "", takenAt: null });
  keys = await b.send({ type: "grabbit:libKeys", collection: "food" });
  assert.deepEqual(keys.inCollection, ["ABCDE"]);
});

test("previews are fetched in parallel, at most 4 at a time", async () => {
  let now = 0;
  let max = 0;
  let total = 0;
  const b = boot({
    fetchImpl: async () => {
      total++;
      max = Math.max(max, ++now);
      await tick(5);
      now--;
      return { ok: false };
    },
  });
  const entries = Array.from({ length: 18 }, (_, i) => ({ shortcode: "POST" + (10 + i), username: "a", thumbUrl: URL_OK }));
  const res = await b.send({ type: "grabbit:libAdd", entries });
  assert.deepEqual([res.added, total, max], [18, 18, 4]);
});

test("unsave status marks the record, keeps tags and notes", async () => {
  const b = boot({ records: [{ shortcode: "ABCDE", mediaId: "12345", username: "a", tags: ["t"], note: "n", status: "saved", statusAt: 1 }] });
  await b.send({ type: "grabbit:libStatus", list: [{ shortcode: null, mediaId: "12345", saved: false }] });
  const r = b.db.get("ABCDE");
  assert.deepEqual([r.status, r.note, plain(r.tags)], ["unsaved", "n", ["t"]]);
});
