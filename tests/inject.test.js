// inject.js: sayfanın kendi kaydet/kayıttan çıkar isteğini tanıma.
// Dikkat: GraphQL adları varsayımdır; canlı Instagram'da ayrıca elle doğrulanmalı.
const test = require("node:test");
const assert = require("node:assert/strict");
const { run, tick, plain } = require("./helpers");

async function request(url, body, { ok = true, status = 200, text = "{}" } = {}) {
  const posted = [];
  const calls = [];
  const window = {
    postMessage: (m) => posted.push(m),
    fetch: async (...a) => {
      calls.push(a);
      return { ok, status, url, clone: () => ({ text: async () => text }) };
    },
  };
  function XMLHttpRequest() {}
  XMLHttpRequest.prototype = { open() {}, send() {} };
  run(["inject.js"], { window, XMLHttpRequest, FormData, location: { href: "https://www.instagram.com/", origin: "https://www.instagram.com" } });
  await window.fetch(url, { method: "POST", body });
  await tick(5);
  assert.equal(calls.length, 1, "must never add requests of its own");
  return plain(posted);
}

const IG = "https://www.instagram.com";
const gql = (name, vars) => new URLSearchParams({ fb_api_req_friendly_name: name, variables: JSON.stringify(vars) }).toString();
const saved = (mediaId, s) => [{ __grabbit_save: true, mediaId, saved: s }];

test("REST save and unsave", async () => {
  assert.deepEqual(await request(IG + "/api/v1/web/save/1234567/save/"), saved("1234567", true));
  assert.deepEqual(await request(IG + "/api/v1/web/save/1234567/unsave/"), saved("1234567", false));
});

test("GraphQL save and unsave", async () => {
  assert.deepEqual(await request(IG + "/graphql/query", gql("usePolarisSaveMediaSaveMutation", { media_id: "1234567" })), saved("1234567", true));
  assert.deepEqual(await request(IG + "/graphql/query", gql("usePolarisSaveMediaUnsaveMutation", { media_id: "1234567" })), saved("1234567", false));
});

test("failed or unrelated requests aren't reported", async () => {
  assert.deepEqual(await request(IG + "/api/v1/web/save/1234567/unsave/", "", { ok: false, status: 400 }), []);
  assert.deepEqual(await request(IG + "/graphql/query", gql("PolarisSavedFeedQuery", { id: "1234567" })), []);
  assert.deepEqual(await request(IG + "/graphql/query", gql("usePolarisLikeMutation", { media_id: "1234567" })), []);
});

test("rate limiting is reported", async () => {
  assert.deepEqual(await request(IG + "/api/v1/feed/", "", { ok: false, status: 429 }), [{ __grabbit_limit: true }]);
});
