(() => {
  const el = id => document.getElementById(id);
  const text = (id, value) => { el(id).textContent = value; };
  const label = (id, value) => { el(id).querySelector("span").textContent = value; };
  const icon = (id, name) => { el(id).querySelector("img").src = "./assets/icons/" + name + ".svg"; };
  const mb = bytes => (bytes / 1000000).toFixed(1) + " MB";
  const standalone = matchMedia("(display-mode: standalone)");
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const embedded = /MicroMessenger|QQ\/|; wv\)/i.test(navigator.userAgent);
  const mobile = ios || /Android/i.test(navigator.userAgent);
  const supported = isSecureContext && "serviceWorker" in navigator && "caches" in window &&
    /^https?:$/.test(location.protocol);
  let installed = standalone.matches || Boolean(navigator.standalone);
  let prompt, registration, info, failure = "", applying = false;
  const send = type => (navigator.serviceWorker?.controller || registration?.active)?.postMessage({ type });
  const status = () => send("offline:status");
  const ready = () => info?.shellReady && info.loaded === info.total;
  let downloading = false;
  let heartbeat;
  function setDownloading(active) {
    downloading = active;
    clearInterval(heartbeat);
    // Mobile browsers may discard an idle worker between packages.
    if (active) heartbeat = setInterval(status, 15000);
  }

  function installUI() {
    el("installEntry").hidden = installed;
    el("installPart").hidden = installed;
    label("installEntry", mobile ? "安装到手机" : "安装应用");
    icon("installEntry", mobile ? "smartphone" : "monitor-down");
    text("installHeading", mobile ? "安装到手机" : "安装到电脑");
    el("installAction").hidden = !prompt;
    let hint = prompt ? "安装后，从桌面图标打开秒懂词并下载离线包。"
      : "在浏览器菜单中选择「安装应用」或「添加到主屏幕」，再从桌面打开并下载离线包。";
    if (ios) hint = "在 Safari 点「分享」→「添加到主屏幕」。如有「作为网页 App 打开」，请保持开启。添加后，从桌面图标进入并下载离线包。";
    if (embedded) hint = "请从右上角菜单在" + (ios ? " Safari " : "系统浏览器") + "中打开此页面，再安装到主屏幕。";
    if (!supported) hint = "请使用 Safari 或 Chrome 打开 HTTPS 网址。直接打开本地文件无法安装。";
    text("installHint", hint);
  }

  function render() {
    const online = navigator.onLine;
    const waiting = registration?.waiting && navigator.serviceWorker.controller;
    text("connectionState", (online ? "已联网" : "当前离线") + (installed ? " · 桌面应用" : " · 浏览器"));
    const done = ready();
    const busy = info?.busy || downloading;
    const percent = info ? Math.floor(100 * info.loaded / info.total) : 0;
    const partial = info?.loaded > 0;
    const error = failure || (info?.error === "space" ? "设备空间不足，请释放空间后重试。"
      : info?.error ? "下载未完成，已保留通过校验的资源。" : "");
    el("offlineBadge").dataset.state = error ? "error" : busy ? "busy" : done ? "ready" : "";
    text("offlineBadge", busy ? "下载中 " + percent + "%" : waiting ? "有新版本" : done ? "离线就绪"
      : error ? "未完成" : partial ? "已暂停 " + percent + "%" : info?.shellReady ? "词库已缓存" : "正在准备");
    label("offlineEntry", busy ? "查看进度" : done || waiting ? "离线管理" : partial ? "继续下载" : "下载离线包");
    icon("offlineEntry", done ? "circle-check" : "cloud-download");
    for (const id of ["railProgress", "offlineProgress"]) {
      el(id).max = info?.total || 1;
      el(id).value = info?.loaded || 0;
    }
    el("railProgress").hidden = done || (!busy && !partial);
    text("offlineSize", info ? mb(info.total) : "");
    const stats = info ? info.stages + " 个学习阶段 · " + info.clips.toLocaleString("en-US") + " 段发音（含历史错词）" : "";
    const progress = info ? mb(info.loaded) + " / " + mb(info.total) + " · " + percent + "%" : "";
    const message = !info ? "正在准备离线词库…" : done ? stats
      : !online ? "请联网后继续下载。" + (partial ? " 已保存 " + progress : "")
      : busy ? progress + "，下载时请保持应用打开。"
      : partial ? "已保存 " + progress : stats + "。建议使用无线网络下载。";
    text("offlineStatus", error || message);
    el("offlineStatus").dataset.error = Boolean(error);
    el("offlineDownload").disabled = !info || (!busy && (done || !online));
    el("offlineDownload").dataset.ready = Boolean(done && !busy);
    label("offlineDownload", busy ? "暂停下载" : done ? "已下载，可离线使用" : partial ? "继续下载" : "下载离线包");
    icon("offlineDownload", busy ? "pause" : done ? "circle-check" : "download");
    label("updateAction", waiting ? "应用更新" : "检查更新");
    el("updateAction").disabled = !supported || busy || applying || (!online && !waiting);
    if (waiting) text("versionStatus", "新版本已就绪");
    else if (!online) text("versionStatus", "联网后检查更新");
    else if (!el("versionStatus").textContent || el("versionStatus").textContent === "联网后检查更新") {
      text("versionStatus", "联网时自动检查更新");
    }
  }

  function open() {
    el("offlineDialog").showModal();
    render();
    if (supported) status();
  }

  async function install() {
    if (!prompt) return;
    const current = prompt;
    prompt = null;
    try {
      await current.prompt();
      const choice = await current.userChoice;
      if (choice.outcome === "accepted") text("installHint", "请从新安装的桌面图标打开秒懂词。");
    } catch {
      installUI();
    } finally {
      el("installAction").hidden = true;
    }
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    prompt = event;
    installUI();
  });
  window.addEventListener("appinstalled", () => {
    prompt = null;
    installed = true;
    installUI();
  });
  el("installEntry").addEventListener("click", () => {
    open();
    if (prompt) install();
  });
  el("installAction").addEventListener("click", install);
  el("offlineEntry").addEventListener("click", open);
  el("offlineClose").addEventListener("click", () => el("offlineDialog").close());
  el("offlineDownload").addEventListener("click", () => {
    if (downloading || info.busy) {
      setDownloading(false);
      return send("offline:pause");
    }
    navigator.storage?.persist?.().catch(() => {});
    setDownloading(true);
    el("offlineDownload").disabled = true;
    send("offline:batch");
  });

  function watch(worker) {
    if (!worker) return;
    const changed = () => {
      if (worker.state === "activated") {
        failure = "";
        status();
      } else if (worker.state === "redundant") {
        if (!info) failure = "词库未能缓存，请检查网络或剩余空间后重试。";
        text("versionStatus", "更新失败，保留原版本");
      } else if (worker.state === "installing") {
        text("versionStatus", info ? "正在验证新版资源…" : "正在缓存词库…");
      } else if (worker.state === "installed" && info) {
        text("versionStatus", "新版本已就绪");
      }
      render();
    };
    worker.addEventListener("statechange", changed);
    changed();
  }

  async function register() {
    try {
      registration = await navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" });
      registration.addEventListener("updatefound", () => watch(registration.installing));
      watch(registration.installing);
      if (registration.active) status();
      render();
    } catch {
      failure = "无法启用离线存储，请使用系统浏览器并检查网络。";
      render();
    }
  }

  async function checkUpdate(manual = false) {
    if (!registration) return register();
    if (registration.installing || registration.waiting) return render();
    if (manual) text("versionStatus", "正在检查更新…");
    try {
      await registration.update();
      if (manual && !registration.installing && !registration.waiting) text("versionStatus", "当前已是最新版本");
    } catch {
      if (manual) text("versionStatus", "检查失败，请联网重试");
    }
    status();
    render();
  }

  el("updateAction").addEventListener("click", () => {
    if (!registration?.waiting) return checkUpdate(true);
    if (!confirm("将刷新本页并启用新版，未完成的训练会中断。现在更新吗？")) return;
    applying = true;
    render();
    registration.waiting.postMessage({ type: "offline:activate" });
  });
  installUI();
  if (supported) {
    navigator.serviceWorker.addEventListener("message", event => {
      if (event.data?.type !== "offline:status" || event.source !== navigator.serviceWorker.controller) return;
      info = event.data;
      failure = "";
      if (downloading && !info.busy) {
        if (info.error || ready() || !navigator.onLine) setDownloading(false);
        else send("offline:batch");
      }
      if (el("versionStatus").textContent === "正在缓存词库…") text("versionStatus", "");
      render();
    });
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (applying) location.reload();
      else status();
    });
    window.addEventListener("online", () => { render(); checkUpdate(); });
    window.addEventListener("offline", render);
    window.addEventListener("pageshow", status);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) status(); });
    register();
  } else {
    failure = "当前环境不支持离线缓存，在线训练和学习备份仍可使用。";
  }
  render();
})();
