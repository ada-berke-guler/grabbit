// content.js: Instagram verisinin ayrıştırılması. Örnekler elle yazılmış, küçültülmüş biçimlerdir.
const test = require("node:test");
const assert = require("node:assert/strict");
const { run, event, tick, plain } = require("./helpers");

const cdn = (n) => `https://scontent.cdninstagram.com/v/${n}`;
const img = (n, w, h) => ({ url: cdn(n), width: w, height: h });

function page(pathname = "/", search = "") {
  const win = {};
  const onMessage = event();
  const sent = [];
  const window = { addEventListener: (t, f) => (win[t] = f) };
  const ctx = run(["content.js"], {
    window,
    location: { pathname, search, origin: "https://www.instagram.com", href: "https://www.instagram.com" + pathname },
    document: { addEventListener() {}, querySelectorAll: () => [] },
    chrome: { runtime: { id: "x", onMessage, sendMessage: async (m) => void sent.push(m) } },
  });
  return {
    sent,
    ctx,
    feed: (data) => win.message({ source: window, data: { __grabbit_resp: true, text: typeof data === "string" ? data : JSON.stringify(data) } }),
    post: (data) => win.message({ source: window, data }),
    ask(shortcode) {
      let res;
      onMessage.emit({ type: "grabbit:getPost", shortcode }, {}, (r) => (res = r));
      return plain(res);
    },
  };
}

const photo = (code, extra = {}) => ({
  code,
  pk: "111222333",
  user: { username: "ayse" },
  taken_at: 1700000000,
  caption: { text: "Merhaba #test" },
  image_versions2: { candidates: [img("s.jpg", 320, 320), img("l.jpg", 1440, 1440), img("m.jpg", 640, 640)] },
  ...extra,
});

test("photo: picks the largest image and reads the details", () => {
  const p = page();
  p.feed({ data: { deep: [{ media: photo("ABCDE1") }] } });
  const { ok, set } = p.ask("ABCDE1");
  assert.equal(ok, true);
  assert.equal(set.username, "ayse");
  assert.equal(set.caption, "Merhaba #test");
  assert.equal(set.link, "https://www.instagram.com/p/ABCDE1/");
  assert.equal(set.items.length, 1);
  assert.deepEqual([set.items[0].type, set.items[0].url, set.items[0].ext], ["image", cdn("l.jpg"), "jpg"]);
});

test("video: best version, plus its cover", () => {
  const p = page();
  p.feed(photo("ABCDE2", { video_versions: [img("lo.mp4", 480, 854), img("hi.mp4", 1080, 1920)] }));
  const [v] = p.ask("ABCDE2").set.items;
  assert.equal(v.type, "video");
  assert.equal(v.url, cdn("hi.mp4"));
  assert.equal(v.cover.url, cdn("l.jpg"));
});

test("carousel: keeps every item in order", () => {
  const p = page();
  p.feed({
    code: "ABCDE3",
    pk: "9",
    user: { username: "ali" },
    carousel_media: [
      { pk: "1", image_versions2: { candidates: [img("1.jpg", 10, 10)] } },
      { pk: "2", image_versions2: { candidates: [img("2.jpg", 10, 10)] }, video_versions: [img("2.mp4", 10, 10)] },
    ],
  });
  assert.deepEqual(p.ask("ABCDE3").set.items.map((i) => [i.id, i.type]), [["1", "image"], ["2", "video"]]);
});

test("legacy shortcode_media format", () => {
  const p = page();
  p.feed({
    shortcode_media: {
      shortcode: "OLDPOST",
      id: "42",
      owner: { username: "eski" },
      display_url: cdn("d.jpg"),
      dimensions: { width: 1080, height: 1350 },
      edge_media_to_caption: { edges: [{ node: { text: "old" } }] },
    },
  });
  const { set } = p.ask("OLDPOST");
  assert.deepEqual([set.username, set.caption, set.items[0].url], ["eski", "old", cdn("d.jpg")]);
});

test("a poorer copy of the same post doesn't replace the full one", () => {
  const p = page();
  p.feed(photo("ABCDE4", { video_versions: [img("v.mp4", 10, 10)] }));
  p.feed(photo("ABCDE4", { caption: null, user: {} }));
  const { set } = p.ask("ABCDE4");
  assert.equal(set.items[0].type, "video");
  assert.equal(set.username, "ayse");
});

test("reads for(;;); prefixes and line-by-line JSON, ignores garbage", () => {
  const p = page();
  p.feed("for (;;);" + JSON.stringify(photo("PREFIX1")));
  p.feed(JSON.stringify(photo("LINES01")) + "\nnot json\n" + JSON.stringify(photo("LINES02")));
  p.feed("<html>");
  for (const c of ["PREFIX1", "LINES01", "LINES02"]) assert.equal(p.ask(c).ok, true, c);
});

test("story: merges pages, sorts by time, marks the open item", () => {
  const p = page("/stories/ayse/2/");
  const story = (pk, t) => ({ pk, taken_at: t, image_versions2: { candidates: [img(pk + ".jpg", 10, 10)] } });
  const reel = (items) => ({ id: "5", reel_type: "user_reel", user: { username: "Ayse" }, items });
  p.feed(reel([story("2", 200)]));
  p.feed(reel([story("1", 100)]));
  const { set } = p.ask();
  assert.equal(set.kind, "story");
  assert.deepEqual(set.items.map((i) => i.id), ["1", "2"]);
  assert.equal(set.currentId, "2");
});

test("profile: prefers the HD picture", () => {
  const p = page("/ayse/");
  p.feed({ user: { username: "ayse", profile_pic_url: cdn("s.jpg"), hd_profile_pic_url_info: img("hd.jpg", 1080, 1080) } });
  const { set } = p.ask();
  assert.deepEqual([set.kind, set.hd, set.items[0].url], ["profile", true, cdn("hd.jpg")]);
});

test("missing data is reported, not guessed", () => {
  assert.deepEqual(page("/p/NOTHERE/").ask(), { ok: false, reason: "no-data", route: "post", protocol: 4 });
  assert.equal(page("/explore/").ask().reason, "no-post");
});

test("unsaving reports the post to the library", async () => {
  const p = page();
  p.feed(photo("ABCDE5"));
  p.post({ __grabbit_save: true, mediaId: "111222333", saved: false });
  await tick();
  assert.deepEqual(plain(p.sent), [{ type: "grabbit:libStatus", list: [{ shortcode: "ABCDE5", mediaId: "111222333", saved: false }] }]);
});
