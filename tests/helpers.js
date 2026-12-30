// Eklenti betiklerini değiştirmeden, sahte tarayıcı ortamında çalıştırır. Ağa çıkmaz.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const EXT = path.join(__dirname, "..", "extension");
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
// vm içindeki nesnelerin prototipi farklıdır; deepEqual için düz kopya al.
const plain = (x) => JSON.parse(JSON.stringify(x));

function run(files, globals, expose = "") {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout, setInterval, clearInterval, URL, URLSearchParams, ...globals });
  ctx.self = ctx;
  const code = files.map((f) => fs.readFileSync(path.join(EXT, f), "utf8")).join("\n;\n");
  vm.runInContext(code + (expose ? `\n;globalThis.__x = { ${expose} };` : ""), ctx, { filename: files.join("+") });
  return ctx;
}

const event = () => {
  const fns = [];
  return { addListener: (f) => fns.push(f), emit: (...a) => fns.map((f) => f(...a)) };
};

function storageArea(init = {}) {
  const data = { ...init };
  return {
    data,
    async get(q) {
      if (typeof q === "string") return q in data ? { [q]: structuredClone(data[q]) } : {};
      const out = {};
      for (const k of Object.keys(q)) out[k] = structuredClone(k in data ? data[k] : q[k]);
      return out;
    },
    async set(o) {
      Object.assign(data, plain(o));
    },
    async remove(k) {
      delete data[k];
    },
  };
}

module.exports = { run, event, storageArea, tick, plain };
