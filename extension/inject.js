// MAIN world: Instagram sayfasının kendi yaptığı isteklerin yanıtlarını okur.
// Yeni istek atmaz; sadece gelen yanıtın bir kopyasını içerik betiğine iletir.
(() => {
  const TAG = "__grabbit_resp";
  const URL_RE = /\/graphql|\/api\/v1\//;
  const TEXT_RE = /image_versions2|video_versions|display_url|profile_pic_url/;

  const forward = (text) => {
    if (typeof text !== "string" || text.length > 20_000_000 || !TEXT_RE.test(text)) return;
    window.postMessage({ [TAG]: true, text }, location.origin);
  };

  const interesting = (u) => {
    try {
      return URL_RE.test(new URL(u, location.href).pathname);
    } catch {
      return false;
    }
  };

  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = function (...args) {
      const p = origFetch.apply(this, args);
      p.then(
        (res) => {
          if (res && interesting(res.url)) res.clone().text().then(forward, () => {});
        },
        () => {}
      );
      return p;
    };
  }

  const urls = new WeakMap();
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    urls.set(this, String(url));
    return origOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function (...args) {
    if (interesting(urls.get(this) || "")) {
      this.addEventListener("load", () => {
        try {
          if (this.responseType === "" || this.responseType === "text") forward(this.responseText);
          else if (this.responseType === "json") forward(JSON.stringify(this.response));
        } catch {}
      });
    }
    return origSend.apply(this, args);
  };
})();
