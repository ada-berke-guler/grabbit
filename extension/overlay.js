// Isolated world: postların üstüne indirme (ve isteğe bağlı sepet) butonu koyar.
// Instagram'ın kendi DOM ağacına dokunmaz: sayfaya tek bir kapalı gölge-DOM katmanı
// ekler ve butonları ekrandaki medyanın üstüne konumlar. Ağ isteği yapmaz.
(() => {
  const core = self.grabbitCore;
  if (!core) return;

  const CART_MAX = 100;
  const MIN_MEDIA = 160; // px; bundan küçük görseller (profil fotoğrafı vb.) post sayılmaz.

  const ICON = {
    dl: '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    add: '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
    ok: '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    cart: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="10" cy="20" r="1.4" fill="currentColor"/><circle cx="17" cy="20" r="1.4" fill="currentColor"/></svg>',
  };

  const CSS = `
    .layer { position: fixed; inset: 0; pointer-events: none; }
    .g { position: absolute; top: 0; left: 0; display: flex; gap: 6px; pointer-events: auto; will-change: transform; }
    button {
      all: unset; box-sizing: border-box; cursor: pointer; position: relative;
      width: 34px; height: 34px; border-radius: 50%;
      display: grid; place-items: center; color: #fff;
      background: rgba(16, 12, 43, 0.55);
      -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
      transition: transform .12s, background .12s, opacity .12s;
      opacity: .9;
    }
    button:hover, .on { background: linear-gradient(135deg, #6c1ff2 0%, #3a3ae0 50%, #0aa8ef 100%); opacity: 1; }
    button:hover { transform: scale(1.07); }
    button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    .fab { position: fixed; right: 22px; bottom: 92px; width: 50px; height: 50px; pointer-events: auto; opacity: 1;
      background: linear-gradient(135deg, #6c1ff2 0%, #3a3ae0 50%, #0aa8ef 100%); }
    .fab.empty { opacity: .55; }
    .n { position: absolute; top: -3px; right: -3px; min-width: 19px; height: 19px; padding: 0 5px; box-sizing: border-box;
      border-radius: 10px; background: #fff; color: #160f45; font: 700 11px/19px system-ui, "Segoe UI", sans-serif;
      text-align: center; box-shadow: 0 1px 4px rgba(0, 0, 0, .3); }
    .toast { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); max-width: min(420px, 86vw);
      background: #160f45; color: #fff; font: 13px/1.45 system-ui, "Segoe UI", sans-serif;
      padding: 9px 14px; border-radius: 10px; box-shadow: 0 6px 20px rgba(0, 0, 0, .35); pointer-events: none; }
    [hidden] { display: none !important; }
  `;

  let cartOn = false;
  let cart = [];
  let host, layer, fab, fabCount, toastEl, toastTimer;
  const pool = new Map(); // shortcode -> { el, dl, add, cartState, pos }

  // ---------- Yardımcılar ----------
  const alive = () => {
    try {
      return !!chrome.runtime.id;
    } catch {
      return false;
    }
  };

  function toast(text) {
    toastEl.textContent = text;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toastEl.hidden = true), 3200);
  }

  const RELOAD = "Grabbit was updated; refresh the page once (F5).";

  async function openPopup(extra) {
    if (!alive()) return toast(RELOAD);
    try {
      const res = await chrome.runtime.sendMessage({ type: "grabbit:open", ...extra });
      if (!res || !res.ok) toast("Couldn't open the popup. Click the Grabbit icon or press Alt+Shift+S.");
    } catch {
      toast(RELOAD);
    }
  }

  const inCart = (sc) => cart.some((p) => p.shortcode === sc);

  function cartEntry(s) {
    return {
      kind: "post",
      shortcode: s.shortcode,
      username: s.username,
      takenAt: s.takenAt,
      caption: String(s.caption || "").slice(0, 20000),
      link: s.link,
      items: s.items.map(({ id, type, url, width, height, ext, thumb }) => ({ id, type, url, width, height, ext, thumb })),
      addedAt: Date.now(),
    };
  }

  async function toggleCart(sc) {
    if (!alive()) return toast(RELOAD);
    if (inCart(sc)) {
      cart = cart.filter((p) => p.shortcode !== sc);
      toast("Removed from cart.");
    } else {
      if (cart.length >= CART_MAX) return toast(`Cart is full (max ${CART_MAX} posts).`);
      const s = core.postSetFor(sc);
      if (!s) return toast("No data for this post yet. Scroll a bit and try again, or refresh the page.");
      cart = cart.concat(cartEntry(s));
      toast(`Added to cart (${cart.length}).`);
    }
    try {
      await chrome.storage.local.set({ cart });
    } catch {}
    schedule();
  }

  // ---------- Hedefler: ekrandaki postlar ve medyaları ----------
  function visibleRect(el) {
    const r = el.getBoundingClientRect();
    if (r.width < MIN_MEDIA || r.height < MIN_MEDIA) return null;
    const top = Math.max(r.top, 0);
    const bottom = Math.min(r.bottom, innerHeight);
    const left = Math.max(r.left, 0);
    const right = Math.min(r.right, innerWidth);
    if (bottom - top < 60 || right - left < 60) return null;
    return { top, bottom, left, right, area: (bottom - top) * (right - left) };
  }

  function biggestMedia(scope) {
    let best = null;
    for (const el of scope.querySelectorAll("img, video")) {
      const r = visibleRect(el);
      if (r && (!best || r.area > best.area)) best = r;
    }
    return best;
  }

  const shown = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  function targets() {
    const out = [];
    const seen = new Set();
    const r = core.route();
    const dialog = [...document.querySelectorAll('[role="dialog"]')].find(shown);

    if (r.type === "post") {
      const m = biggestMedia(dialog || document.querySelector("main") || document.body);
      if (m) {
        out.push({ sc: r.shortcode, rect: m });
        seen.add(r.shortcode);
      }
      if (dialog) return out;
    } else if (dialog || r.type === "story" || r.type === "highlight") {
      return out; // başka bir pencere açıkken (paylaş, ayarlar…) üstüne buton koyma.
    }

    for (const art of document.querySelectorAll("article")) {
      const ar = art.getBoundingClientRect();
      if (ar.bottom < 0 || ar.top > innerHeight) continue;
      const sc = core.articleShortcode(art);
      if (!sc || seen.has(sc)) continue;
      const m = biggestMedia(art);
      if (!m) continue;
      seen.add(sc);
      out.push({ sc, rect: m });
    }
    return out;
  }

  // ---------- Çizim ----------
  function makeGroup(sc) {
    const el = document.createElement("div");
    el.className = "g";
    const add = document.createElement("button");
    add.type = "button";
    add.className = "add";
    const dl = document.createElement("button");
    dl.type = "button";
    dl.className = "dl";
    dl.title = "Download with Grabbit";
    dl.setAttribute("aria-label", "Download with Grabbit");
    dl.innerHTML = ICON.dl;
    el.append(add, dl);
    for (const b of [add, dl]) {
      b.addEventListener("pointerdown", (e) => e.stopPropagation());
      b.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (b === dl) openPopup({ shortcode: sc });
        else toggleCart(sc);
      });
    }
    layer.append(el);
    return { el, dl, add, cartState: null, pos: "" };
  }

  function draw() {
    if (!alive()) {
      host.remove();
      return;
    }
    const list = targets();
    const live = new Set();
    for (const { sc, rect } of list) {
      live.add(sc);
      let g = pool.get(sc);
      if (!g) pool.set(sc, (g = makeGroup(sc)));

      const has = inCart(sc);
      const state = cartOn ? (has ? "in" : "out") : "off";
      if (g.cartState !== state) {
        g.cartState = state;
        g.add.hidden = state === "off";
        g.add.classList.toggle("on", state === "in");
        g.add.innerHTML = state === "in" ? ICON.ok : ICON.add;
        const label = state === "in" ? "Remove from cart" : "Add to cart";
        g.add.title = label;
        g.add.setAttribute("aria-label", label);
      }

      const w = cartOn ? 74 : 34;
      const x = Math.round(rect.right - w - 10);
      const y = Math.round(Math.max(rect.top + 10, 8));
      const fits = y + 34 <= rect.bottom - 6 && x >= rect.left;
      const pos = fits ? `translate(${x}px, ${y}px)` : "";
      if (g.pos === pos && g.el.hidden === !fits) continue;
      g.pos = pos;
      g.el.hidden = !fits;
      if (fits) g.el.style.transform = pos;
    }
    for (const [sc, g] of pool) {
      if (live.has(sc)) continue;
      g.el.remove();
      pool.delete(sc);
    }

    fab.hidden = !cartOn;
    fab.classList.toggle("empty", cart.length === 0);
    fabCount.textContent = String(cart.length);
    fab.title = cart.length ? `Open cart (${cart.length} ${cart.length === 1 ? "post" : "posts"})` : "Cart is empty";
  }

  let queued = false;
  function schedule() {
    if (queued || !layer || document.hidden) return; // arka plandaki sekmede çizme
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      draw();
    });
  }

  // Sayfa değişiklikleri: medya/post/pencere ekleyip çıkaranlar hemen (en sık 120 ms'de bir),
  // kalanlar (sayaç, yazı vb.; yerleşimi biraz kaydırabilir) seyrek çizilir. Tek zamanlayıcı kullanılır.
  const MEDIA = 'article, img, video, [role="dialog"]';
  const FAST_MS = 120;
  const SLOW_MS = 600;
  let timer = 0;
  let timerAt = 0;

  const hasMedia = (nodes) => {
    for (const n of nodes) if (n.nodeType === 1 && (n.matches(MEDIA) || n.querySelector(MEDIA))) return true;
    return false;
  };

  function later(ms) {
    const at = performance.now() + ms;
    if (timer) {
      if (timerAt <= at) return;
      clearTimeout(timer);
    }
    timerAt = at;
    timer = setTimeout(() => {
      timer = 0;
      schedule();
    }, ms);
  }

  function onMutations(list) {
    if (document.hidden) return;
    if (timer && timerAt - performance.now() <= FAST_MS) return; // hızlı çizim zaten sırada
    later(list.some((m) => hasMedia(m.addedNodes) || hasMedia(m.removedNodes)) ? FAST_MS : SLOW_MS);
  }

  // ---------- Başlangıç ----------
  function mount() {
    if (host) return;
    host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483646;";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>${CSS}</style><div class="layer"></div><button class="fab" type="button" aria-label="Cart" hidden>${ICON.cart}<span class="n">0</span></button><div class="toast" role="status" hidden></div>`;
    layer = root.querySelector(".layer");
    fab = root.querySelector(".fab");
    fabCount = root.querySelector(".n");
    toastEl = root.querySelector(".toast");
    fab.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!cart.length) return toast("Cart is empty. Add posts with the + button on them.");
      openPopup({ mode: "cart" });
    });
    document.documentElement.append(host);

    addEventListener("scroll", schedule, { capture: true, passive: true });
    addEventListener("resize", schedule, { passive: true });
    document.addEventListener("visibilitychange", schedule);
    new MutationObserver(onMutations).observe(document.body || document.documentElement, { childList: true, subtree: true });
    schedule();
  }

  chrome.storage.local.get({ cartOn: false, cart: [] }).then(
    (st) => {
      cartOn = !!st.cartOn;
      cart = Array.isArray(st.cart) ? st.cart : [];
      schedule();
    },
    () => {}
  );

  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== "local") return;
    if (ch.cartOn) cartOn = !!ch.cartOn.newValue;
    if (ch.cart) cart = Array.isArray(ch.cart.newValue) ? ch.cart.newValue : [];
    if (ch.cartOn || ch.cart) {
      for (const g of pool.values()) g.cartState = null;
      schedule();
    }
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
