// MAIN world: Instagram sayfasının kendi yaptığı isteklerin yanıtlarını okur.
// Yeni istek atmaz; sadece gelen yanıtın bir kopyasını içerik betiğine iletir.
(() => {
  const TAG = "__grabbit_resp";
  const URL_RE = /\/graphql|\/api\/v1\//;
  const TEXT_RE = /image_versions2|video_versions|display_url|profile_pic_url/;

  // Instagram yavaşlatıyorsa (429 ya da "biraz bekle" yanıtı) Grabbit'in otomatik kaydırması dursun.
  const LIMIT_TAG = "__grabbit_limit";
  const LIMIT_RE = /Please wait a few minutes|"feedback_required"|"rate_limit_error"/;
  const reportLimit = () => window.postMessage({ [LIMIT_TAG]: true }, location.origin);

  const forward = (text) => {
    if (typeof text !== "string") return;
    if (text.length < 20_000 && LIMIT_RE.test(text)) reportLimit();
    if (text.length > 20_000_000 || !TEXT_RE.test(text)) return;
    window.postMessage({ [TAG]: true, text }, location.origin);
  };

  // Kullanıcı Instagram'da "kaydet / kayıttan çıkar"a bastığında sayfanın attığı isteği tanı.
  // (İsteği biz atmıyoruz; sadece başarıyla bittiğini görüp içerik betiğine haber veriyoruz.)
  const SAVE_TAG = "__grabbit_save";
  const PATH_SAVE_RE = /\/(\d{5,})(?:_\d+)?\/(save|unsave)\/?$/;

  function bodyText(b) {
    try {
      if (typeof b === "string") return b;
      if (b instanceof URLSearchParams) return b.toString();
      if (b instanceof FormData) {
        const p = new URLSearchParams();
        for (const [k, v] of b) if (typeof v === "string") p.append(k, v);
        return p.toString();
      }
    } catch {}
    return "";
  }

  function saveAction(url, body) {
    let path;
    try {
      path = new URL(url, location.href).pathname;
    } catch {
      return null;
    }
    const m = path.match(PATH_SAVE_RE);
    if (m) return { mediaId: m[1], saved: m[2] === "save" };
    if (!/\/graphql/.test(path)) return null;
    const t = bodyText(body);
    if (!t || !/save/i.test(t)) return null;
    const params = new URLSearchParams(t);
    const name = params.get("fb_api_req_friendly_name") || "";
    if (!/save/i.test(name) || /collection|query|feed|settings/i.test(name)) return null;
    const vars = params.get("variables") || "";
    const id = (vars.match(/"(?:media_?id|mediaID|media_pk|target_id|id)"\s*:\s*"?(\d{5,})/i) || [])[1];
    return id ? { mediaId: id, saved: !/unsave/i.test(name) } : null;
  }

  const reportSave = (a) => {
    if (a) window.postMessage({ [SAVE_TAG]: true, mediaId: a.mediaId, saved: a.saved }, location.origin);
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
      let action = null;
      try {
        const a0 = args[0];
        const url = typeof a0 === "string" ? a0 : a0 && (a0.url || String(a0));
        action = saveAction(url, args[1] && args[1].body);
      } catch {}
      const p = origFetch.apply(this, args);
      p.then(
        (res) => {
          if (action && res && res.ok) reportSave(action);
          if (res && res.status === 429 && interesting(res.url)) reportLimit();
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
    let action = null;
    try {
      action = saveAction(urls.get(this) || "", args[0]);
    } catch {}
    if (action) {
      this.addEventListener("load", () => {
        if (this.status >= 200 && this.status < 300) reportSave(action);
      });
    }
    if (interesting(urls.get(this) || "")) {
      this.addEventListener("load", () => {
        if (this.status === 429) reportLimit();
        try {
          if (this.responseType === "" || this.responseType === "text") forward(this.responseText);
          else if (this.responseType === "json") forward(JSON.stringify(this.response));
        } catch {}
      });
    }
    return origSend.apply(this, args);
  };
})();
