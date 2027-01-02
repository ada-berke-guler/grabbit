// lib-util.js: etiket işlemleri ve yedekleme biçimi.
const test = require("node:test");
const assert = require("node:assert/strict");
const { run, plain } = require("./helpers");
const L = run(["lib-util.js"], { TextDecoderStream, TextDecoder }, "GrabbitLib").__x.GrabbitLib;

test("tags: rename, merge without duplicates, ignore case", () => {
  assert.deepEqual(plain(L.renameTag(["a", "b", "c"], "b", "x")), ["a", "x", "c"]);
  assert.deepEqual(plain(L.renameTag(["a", "b", "c"], "c", "a")), ["a", "b"]);
  assert.deepEqual(plain(L.renameTag(["a", "b"], "a", "b")), ["b"]);
  assert.deepEqual(plain(L.renameTag(["food"], "food", "Food")), ["Food"]);
  assert.deepEqual(plain(L.addTag(["Food"], "food")), ["Food"]);
});

const rec = { shortcode: "ABCDE", username: "ayse", caption: "satır\nsonu ş 🎉", type: "video", count: 1, collections: ["x"], tags: ["t"], note: "n", thumb: "data:image/jpeg;base64,AAAA", addedAt: 10, status: "unsaved", statusAt: 20, mediaId: "12345", takenAt: 3 };

test("backup round trip, even when the file arrives in tiny pieces", async () => {
  const bytes = new TextEncoder().encode(L.header(["t", "empty"], 1) + JSON.stringify(rec) + "\n");
  const stream = new ReadableStream({
    start(c) {
      for (let i = 0; i < bytes.length; i += 3) c.enqueue(bytes.slice(i, i + 3));
      c.close();
    },
  });
  const out = [];
  for await (const l of L.lines(stream)) out.push(l);
  assert.equal(out.length, 2);
  assert.deepEqual(plain(L.parseHeader(out[0])), { tags: ["t", "empty"] });
  assert.deepEqual(plain(L.cleanRecord(JSON.parse(out[1]))), { ...rec, link: "https://www.instagram.com/p/ABCDE/" });
});

test("restore rejects other files and cleans bad fields", () => {
  assert.throws(() => L.parseHeader("hello"), /isn't a Grabbit/);
  assert.throws(() => L.parseHeader('{"format":"grabbit-library","version":99}'), /newer/);
  assert.equal(L.cleanRecord({ shortcode: "../x" }), null);
  const r = L.cleanRecord({ shortcode: "ABCDE", link: "javascript:alert(1)", thumb: "https://x/y.jpg", type: "?", count: 999, tags: [1, "a", "a"] });
  assert.deepEqual([r.link, r.thumb, r.type, r.count, plain(r.tags)], ["https://www.instagram.com/p/ABCDE/", null, "image", 20, ["a"]]);
});

test("restore never overwrites your notes or drops your tags", () => {
  const mine = { ...rec, tags: ["mine"], note: "my note", status: "saved", statusAt: 99, addedAt: 50 };
  const m = plain(L.mergeRecord(mine, rec));
  assert.deepEqual([m.tags, m.note, m.status, m.addedAt], [["mine", "t"], "my note", "saved", 10]);
  assert.equal(L.mergeRecord(null, rec), rec);
});

const mangle = (t) => Buffer.from(t, "utf8").toString("latin1");
const igRow = (url, caption, username, timestamp) => ({
  timestamp,
  media: [],
  label_values: [
    { label: "URL", value: url, href: url },
    { label: "x", value: mangle(caption) },
    { label: "y", value: "" },
    { title: "tags", dict: [{ title: "", dict: [{ label: "Ad", value: "food" }] }] },
    { title: "owner", dict: [{ title: "", dict: [{ value: "" }, { value: "Name" }, { value: username }] }] },
    { title: "partner", dict: [] },
  ],
});

test("Instagram export: reads posts, fixes text, derives id and date", () => {
  const { records, skipped } = plain(
    L.parseInstagramExport([
      igRow("https://www.instagram.com/reel/Dhn60ooAkIQ/", "Açıklama 🎉", "elton.veli", 1798816641),
      igRow("https://www.instagram.com/p/BmJTkKDBofr/", "", "a_b", 1533579765),
      igRow("https://evil.example/p/BmJTkKDBofr/", "", "a_b", 1),
    ])
  );
  assert.equal(skipped, 1);
  const [a, b] = records;
  assert.deepEqual([a.shortcode, a.username, a.caption, a.type, a.addedAt], ["Dhn60ooAkIQ", "elton.veli", "Açıklama 🎉", "video", 1798816641000]);
  assert.equal(a.mediaId, "4064475892456505872");
  assert.ok(a.takenAt < 1798816641 && a.takenAt > 1798816641 - 86400);
  assert.deepEqual([b.type, b.caption, b.status, b.statusAt], ["image", "", "saved", 1798816641000]);
  assert.throws(() => L.parseInstagramExport({ a: 1 }), /No saved posts/);
});

test("Instagram import keeps tags, notes and previews, takes the saved date from the file", () => {
  const file = { ...rec, type: "image", tags: [], note: "", thumb: null, addedAt: 99, statusAt: 100, status: "saved" };
  const m = plain(L.importRecord(rec, file));
  assert.deepEqual([m.tags, m.note, m.thumb, m.type, m.addedAt, m.status], [["t"], "n", rec.thumb, "video", 99, "saved"]);
});
