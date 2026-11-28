(function installServiceRecovery() {
  if (typeof window === "undefined" || window.__libretvRecovery) return;
  window.__libretvRecovery = true;
  const originalFetch = window.fetch.bind(window);
  let pending = 0;
  let banner;
  let message;
  let failed = false;

  function showRecovery(unavailable) {
    failed = unavailable;
    if (!banner) {
      banner = document.createElement("div");
      banner.setAttribute("role", "status");
      banner.setAttribute("aria-live", "polite");
      banner.style.cssText = "position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:10000;width:calc(100% - 32px);max-width:540px;padding:16px 20px;border:1px solid #475569;border-radius:12px;background:#0f172a;color:#f8fafc;box-shadow:0 8px 30px #0005;font:14px/1.6 system-ui";
      message = document.createElement("span");
      const retry = document.createElement("button");
      retry.textContent = "重新连接";
      retry.style.cssText = "margin-left:12px;text-decoration:underline;color:#7dd3fc;cursor:pointer";
      retry.addEventListener("click", () => window.location.reload());
      banner.append(message, retry);
      document.body.append(banner);
    }
    message.textContent = unavailable
      ? "暂时无法连接服务，请检查网络后重新连接。"
      : "正在连接服务；免费服务器可能正在恢复，请稍候，系统会自动重试。";
  }

  window.fetch = async function fetchWithRecovery(input, options) {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) {
      return originalFetch(input, options);
    }
    // Limit automatic replay to read operations and read-only search requests.
    const method = (options?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    const retryable = method === "GET" || (method === "POST" && url.pathname === "/api/search");
    const callerSignal = options?.signal || (input instanceof Request ? input.signal : undefined);
    const deadline = Date.now() + 90000;
    pending += 1;
    const notice = setTimeout(() => showRecovery(false), 3000);
    let recovered = false;
    try {
      while (true) {
        callerSignal?.throwIfAborted();
        const controller = new AbortController();
        const abort = () => controller.abort(callerSignal.reason);
        callerSignal?.addEventListener("abort", abort, { once: true });
        const timeout = setTimeout(() => controller.abort(), 12000);
        try {
          const request = input instanceof Request ? input.clone() : input;
          const response = await originalFetch(request, { ...options, signal: controller.signal });
          const transient = [502, 503, 504].includes(response.status)
            && !(response.headers.get("content-type") || "").includes("application/json");
          if (!transient || !retryable) {
            recovered = true;
            return response;
          }
          await response.body?.cancel();
        } catch (error) {
          if (callerSignal?.aborted) throw error;
          if (!retryable) throw error;
        } finally {
          clearTimeout(timeout);
          callerSignal?.removeEventListener("abort", abort);
        }
        if (Date.now() >= deadline) throw new Error("服务暂时无法连接，请稍后重试");
        showRecovery(false);
        await new Promise(resolve => setTimeout(resolve, 3000));
      }
    } catch (error) {
      if (!callerSignal?.aborted) showRecovery(true);
      throw error;
    } finally {
      clearTimeout(notice);
      pending -= 1;
      if (!pending && (recovered || !failed)) {
        banner?.remove();
        banner = undefined;
      }
    }
  };
})();
