(function installServiceRecovery() {
  if (typeof window === "undefined" || window.__libretvRecovery) return;
  window.__libretvRecovery = true;
  const originalFetch = window.fetch.bind(window);
  let overlay;
  let checking;
  let retryTimer;
  let recovering = false;
  const waiting = new Set();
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
    overlay.setAttribute("role", "status");
    overlay.setAttribute("aria-live", "polite");
    overlay.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:rgba(2,6,23,.94);color:#f8fafc;font:16px/1.7 system-ui;text-align:center;padding:24px";
    const panel = document.createElement("div");
    const title = document.createElement("div");
    title.textContent = "服务苏醒中，请稍等";
    title.style.cssText = "font-size:24px;font-weight:600;margin-bottom:12px";
    const detail = document.createElement("div");
    detail.textContent = "正在尝试恢复连接，恢复后将自动继续。";
    const retry = document.createElement("button");
    retry.textContent = "立即重试";
    retry.style.cssText = "margin-top:24px;padding:10px 20px;border:1px solid #475569;border-radius:8px;background:#1e293b;color:#7dd3fc;cursor:pointer";
    retry.addEventListener("click", () => checkService());
    panel.append(title, detail, retry);
    overlay.append(panel);
    document.body.append(overlay);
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
      const slow = setTimeout(showRecovery, 3000);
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
        if (!waiting.size) {
          recovering = false;
          overlay?.remove();
          overlay = undefined;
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
    if (!userActivated || !isApi(input)) return originalFetch(input, options);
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
      }, 3000);
      try {
        const request = input instanceof Request ? input.clone() : input;
        const response = await originalFetch(request, options);
        const html = (response.headers.get("content-type") || "").includes("text/html");
        if (![502, 503, 504].includes(response.status) && !(html && url.pathname !== "/api/proxy")) {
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
    if (!userActivated || !apiRequests.has(this)) return xhrSend.apply(this, args);
    const operation = {};
    const slow = setTimeout(() => {
      waiting.add(operation);
      showRecovery();
      void checkService();
    }, 3000);
    const finished = () => {
      clearTimeout(slow);
      waiting.delete(operation);
      if (!waiting.size && recovering) void checkService();
      this.removeEventListener("loadend", finished);
      this.removeEventListener("abort", cancelled);
      if (this.status === 0 || [502, 503, 504].includes(this.status)) void checkService();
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

  document.addEventListener("DOMContentLoaded", () => {
    if (recovering) showRecovery();
  }, { once: true });
})();
