(function installServiceRecovery() {
  if (typeof window === "undefined" || window.__libretvRecovery) return;
  window.__libretvRecovery = true;
  const originalFetch = window.fetch.bind(window);
  let overlay;
  let countdownTimer;
  let previousFocus;
  const blockedElements = new Map();
  let checking;
  let retryTimer;
  let recovering = false;
  const waiting = new Set();
  const idleThreshold = 15 * 60 * 1000;
  const recoveryDelay = 3000;
  const activityKey = "libretv-server-response-at";
  let lastResponseAt = 0;
  function recordResponse() {
    lastResponseAt = Date.now();
    try { localStorage.setItem(activityKey, String(lastResponseAt)); } catch {}
  }
  function mightBeAsleep() {
    try {
      const stored = Number(localStorage.getItem(activityKey));
      if (stored > 0 && stored <= Date.now()) lastResponseAt = Math.max(lastResponseAt, stored);
    } catch {}
    return !lastResponseAt || Date.now() - lastResponseAt >= idleThreshold;
  }
  function observeResponse(response) {
    if (![502, 503, 504].includes(response.status) &&
        !(response.headers.get("content-type") || "").includes("text/html")) recordResponse();
    return response;
  }
  let userActivated = false;
  function activate() {
    userActivated = true;
  }
  window.addEventListener("pointerdown", activate, { capture: true, once: true });
  window.addEventListener("keydown", activate, { capture: true, once: true });

  function showRecovery() {
    recovering = true;
    if (overlay || !document.body) return;
    overlay = document.createElement("div");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "服务苏醒中，请稍等");
    overlay.tabIndex = -1;
    overlay.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:rgba(0,0,0,.28);font:14px/1.6 system-ui;text-align:center;padding:24px;touch-action:none";
    const panel = document.createElement("div");
    panel.style.cssText = "box-sizing:border-box;width:280px;max-width:100%;padding:24px;border-radius:16px;background:rgba(255,255,255,.96);color:#262626;box-shadow:0 12px 40px #0003";
    const loading = document.createElement("div");
    loading.setAttribute("aria-hidden", "true");
    loading.style.cssText = "box-sizing:border-box;width:28px;height:28px;margin:0 auto 16px;border:3px solid #ddd;border-top-color:#555;border-radius:50%";
    loading.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], { duration: 900, iterations: Infinity });
    const title = document.createElement("div");
    title.textContent = "服务苏醒中，请稍等";
    title.style.cssText = "font-size:16px;font-weight:600;margin-bottom:6px";
    const detail = document.createElement("div");
    detail.style.cssText = "color:#737373;font-variant-numeric:tabular-nums";
    const deadline = Date.now() + 12000;
    function updateCountdown() {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      detail.textContent = seconds > 0 ? "预计 " + seconds + " s 后恢复" : "恢复时间比预计稍长，请稍等";
      if (!seconds) clearInterval(countdownTimer);
    }
    updateCountdown();
    countdownTimer = setInterval(updateCountdown, 250);
    panel.append(loading, title, detail);
    overlay.append(panel);
    previousFocus = document.activeElement;
    for (const element of document.body.children) {
      blockedElements.set(element, element.inert);
      element.inert = true;
    }
    document.body.append(overlay);
    overlay.addEventListener("keydown", event => {
      event.preventDefault();
      event.stopPropagation();
    });
    overlay.addEventListener("wheel", event => event.preventDefault(), { passive: false });
    overlay.focus({ preventScroll: true });
  }

  function hideRecovery() {
    clearInterval(countdownTimer);
    for (const [element, inert] of blockedElements) element.inert = inert;
    blockedElements.clear();
    overlay?.remove();
    overlay = undefined;
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    previousFocus = undefined;
  }

  function isApi(input) {
    try {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url, location.href);
      return url.origin === location.origin && url.pathname.startsWith("/api/");
    } catch {
      return false;
    }
  }

  // Only the independent status probe decides whether the entire service recovered.
  function checkService() {
    if (checking) return checking;
    checking = (async () => {
      const controller = new AbortController();
      const slow = setTimeout(showRecovery, recoveryDelay);
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await originalFetch("/api/status", {
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal
        });
        if (!response.ok) throw new Error("Service unavailable");
        const status = await response.json();
        if (typeof status.passwordRequired !== "boolean") throw new Error("Invalid service response");
        recordResponse();
        if (!waiting.size) {
          recovering = false;
          hideRecovery();
        }
        clearTimeout(retryTimer);
        return true;
      } catch {
        showRecovery();
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => checkService(), 4000);
        return false;
      } finally {
        clearTimeout(slow);
        clearTimeout(timeout);
        checking = undefined;
      }
    })();
    return checking;
  }

  window.fetch = async function fetchWithRecovery(input, options) {
    const requestUrl = new URL(typeof input === "string" || input instanceof URL ? input : input.url, location.href);
    const headers = new Headers(options?.headers || (input instanceof Request ? input.headers : undefined));
    const navigation = requestUrl.origin === location.origin &&
      (requestUrl.searchParams.has("_rsc") || headers.get("RSC") === "1") &&
      !headers.has("Next-Router-Prefetch") && !headers.has("Next-Router-Segment-Prefetch");
    const serviceRequest = isApi(input) || navigation;
    if (!serviceRequest) return originalFetch(input, options);
    if (!userActivated || (!recovering && !mightBeAsleep())) {
      return originalFetch(input, options).then(observeResponse);
    }
    const method = (options?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url, location.href);
    const replay = method === "GET" || (method === "POST" && url.pathname === "/api/search");
    const signal = options?.signal || (input instanceof Request ? input.signal : undefined);
    const deadline = Date.now() + 120000;
    while (true) {
      signal?.throwIfAborted();
      const operation = {};
      const slow = setTimeout(() => {
        waiting.add(operation);
        showRecovery();
        void checkService();
      }, recoveryDelay);
      try {
        const request = input instanceof Request ? input.clone() : input;
        const response = await originalFetch(request, options);
        const html = (response.headers.get("content-type") || "").includes("text/html");
        if (![502, 503, 504].includes(response.status) && !(html && url.pathname !== "/api/proxy")) {
          observeResponse(response);
          return response;
        }
        void checkService();
        if (!replay) return response;
        await response.body?.cancel();
      } catch (error) {
        if (signal?.aborted) throw error;
        void checkService();
        if (!replay) throw error;
      } finally {
        clearTimeout(slow);
        waiting.delete(operation);
        if (!waiting.size && recovering) void checkService();
      }
      if (Date.now() >= deadline) throw new Error("服务苏醒中，请稍等后重试");
      await new Promise(resolve => setTimeout(resolve, 4000));
    }
  };

  // hls.js and other XMLHttpRequest users also trigger the shared recovery state.
  const xhrOpen = XMLHttpRequest.prototype.open;
  const xhrSend = XMLHttpRequest.prototype.send;
  const apiRequests = new WeakSet();
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    apiRequests.delete(this);
    if (isApi(String(url))) apiRequests.add(this);
    return xhrOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    if (!apiRequests.has(this)) return xhrSend.apply(this, args);
    if (!userActivated || (!recovering && !mightBeAsleep())) {
      const record = () => {
        this.removeEventListener("loadend", record);
        if (this.status > 0 && ![502, 503, 504].includes(this.status)) recordResponse();
      };
      this.addEventListener("loadend", record);
      return xhrSend.apply(this, args);
    }
    const operation = {};
    const slow = setTimeout(() => {
      waiting.add(operation);
      showRecovery();
      void checkService();
    }, recoveryDelay);
    const finished = () => {
      clearTimeout(slow);
      waiting.delete(operation);
      if (!waiting.size && recovering) void checkService();
      this.removeEventListener("loadend", finished);
      this.removeEventListener("abort", cancelled);
      if (this.status === 0 || [502, 503, 504].includes(this.status)) void checkService();
      else recordResponse();
    };
    const cancelled = () => {
      clearTimeout(slow);
      waiting.delete(operation);
      if (!waiting.size && recovering) void checkService();
      this.removeEventListener("loadend", finished);
      this.removeEventListener("abort", cancelled);
    };
    this.addEventListener("loadend", finished);
    this.addEventListener("abort", cancelled);
    return xhrSend.apply(this, args);
  };

  let navigationWait;
  function finishNavigation() {
    if (!navigationWait) return;
    clearTimeout(navigationWait.timer);
    waiting.delete(navigationWait);
    navigationWait = undefined;
    if (!waiting.size && recovering) void checkService();
  }
  document.addEventListener("click", event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
    const destination = new URL(link.href, location.href);
    if (destination.origin !== location.origin ||
        destination.pathname + destination.search === location.pathname + location.search) return;
    userActivated = true;
    finishNavigation();
    if (!recovering && !mightBeAsleep()) return;
    const operation = {};
    navigationWait = operation;
    operation.timer = setTimeout(() => {
      waiting.add(operation);
      showRecovery();
      void checkService();
    }, recoveryDelay);
  }, true);
  // Next.js commits client-side navigation through the History API.
  for (const method of ["pushState", "replaceState"]) {
    const original = history[method];
    history[method] = function (...args) {
      const before = location.href;
      const result = original.apply(this, args);
      if (location.href !== before) finishNavigation();
      return result;
    };
  }
  window.addEventListener("pageshow", finishNavigation);
  window.addEventListener("popstate", finishNavigation);

  document.addEventListener("DOMContentLoaded", () => {
    if (recovering) showRecovery();
  }, { once: true });
})();
