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
  const android = /Android/i.test(navigator.userAgent) || navigator.userAgentData?.platform === "Android";
  const mobile = ios || android;
  if (window.WordSnapAndroid) {
    el("installEntry").hidden = el("installPart").hidden = el("downloadPart").hidden = true;
    text("offlineBadge", "离线就绪");
    el("offlineBadge").dataset.state = "ready";
    const updates = window.WordSnapUpdates;
    const openPanel = () => {
      if (!el("offlineDialog").open) el("offlineDialog").showModal();
      el("offlineDialog").scrollTop = 0;
    };
    label("offlineEntry", "应用更新与备份");
    icon("offlineEntry", "refresh-cw");
    text("offlineTitle", "应用更新与备份");
    const audioStatus = window.WordSnapAndroid.baiBundled?.() === false ? "官方发音已内置，柏老师录音首次播放需联网" : "已内置词库与发音";
    text("connectionState", audioStatus);
    el("offlineEntry").addEventListener("click", openPanel);
    el("offlineClose").addEventListener("click", () => el("offlineDialog").close());
    if (!updates) return;
    el("appUpdatePart").hidden = false;
    el("appUpdateOpen").addEventListener("click", openPanel);
    el("appUpdateNotify").addEventListener("click", () => updates.notifications());
    el("appUpdateCheck").addEventListener("click", () => updates.check());
    const refresh = () => {
      const state = el("appUpdatePart").dataset.state;
      if (!document.hidden && navigator.onLine && (state === "current" || state === "offline")) updates.check();
    };
    window.addEventListener("online", refresh);
    setInterval(refresh, 30 * 60 * 1000);
    el("appUpdateAction").addEventListener("click", () => {
      if (el("appUpdatePart").dataset.state === "ready") updates.install();
      else updates.download();
    });
    window.wordSnapUpdate = (state, current, next, size, percent, canInstall, alerts, show) => {
      const ready = state === "ready", busy = state === "downloading", checking = state === "checking";
      const status = {
        checking: "正在检查更新…",
        current: "已是最新版本。联网打开时会自动检查更新，只下载变化的资源。",
        offline: "暂时无法检查更新，仍可离线学习。请联网后重试。",
        available: "下载后由系统确认安装，保留学习记录。建议使用无线网络。",
        downloading: percent < 100 ? "正在下载 " + percent + "% · " + mb(size) : "正在验证安装包…",
        failed: "下载或校验失败，原版本未受影响。请检查网络和剩余空间后重试。",
        ready: canInstall ? "安装包已验证。安装会重启应用，请先完成本轮练习。"
          : "安装包已验证。请在系统设置中允许秒懂词安装应用，然后返回这里继续。"
      };
      el("appUpdatePart").dataset.state = state;
      text("connectionState", "安卓离线版 " + current + " · " + audioStatus);
      text("appUpdateTitle", next ? "新版 " + next : "版本更新");
      text("appUpdateInfo", status[state]);
      el("appUpdateInfo").dataset.error = state === "failed";
      el("appUpdateProgress").hidden = !busy;
      el("appUpdateProgress").value = percent;
      el("appUpdateCheck").disabled = busy || checking;
      el("appUpdateAction").hidden = !next || busy || checking;
      text("appUpdateAction", ready ? canInstall ? "安装更新" : "前往授权安装" :
        state === "failed" ? "重新下载" : "下载更新 · " + mb(size));
      text("appUpdateAlerts", alerts ? "已开启新版通知" : "后台发现新版时通知我");
      text("appUpdateNotify", alerts ? "通知设置" : "开启通知");
      el("appUpdateBar").hidden = !next;
      text("appUpdateLabel", "秒懂词 " + next + (ready ? " 待安装" : busy ? " · " + percent + "%" : " 可更新"));
      text("offlineBadge", next ? ready ? "待安装" : "有新版本" : "离线就绪");
      if (show) openPanel();
    };
    return;
  }
  function showRelease() {
    const link = el("apkEntry");
    const version = new URL(link.href).searchParams.get("v");
    const key = "word-snap:release:" + location.pathname.replace(/index\.html$/, "");
    try { if (localStorage.getItem(key) === version) return; } catch { /* Private tab */ }
    text("releaseTitle", "安卓版 App 已更新至 " + version);
    if (ios) {
      text("releaseSummary", "单词带读和磨耳朵新增柏老师中英语音包，可免费试听。");
    } else if (embedded && android) {
      text("releaseSummary", "请用系统浏览器打开并覆盖安装，保留学习记录和金币。不要卸载旧版。");
    } else {
      const download = el("releaseDownload");
      download.href = link.href;
      download.download = link.download;
      download.hidden = false;
    }
    el("releaseNotice").hidden = false;
    el("releaseDismiss").addEventListener("click", () => {
      el("releaseNotice").hidden = true;
      try { localStorage.setItem(key, version); } catch { /* Dismiss for this page only. */ }
    });
  }
  showRelease();
  const supported = isSecureContext && "serviceWorker" in navigator && "caches" in window &&
    /^https?:$/.test(location.protocol);
  let installed = standalone.matches || Boolean(navigator.standalone);
  let prompt, registration, info, failure = "", applying = false;
  const send = type => (navigator.serviceWorker?.controller || registration?.active)?.postMessage({ type });
  const status = () => send("offline:status");
  const ready = () => info?.shellReady && info.loaded === info.total;
  // Keep foreground transfers independent of the worker's lifetime. Only verified
  // packages enter the same cache used by existing offline installations.
  let job = null;
  let transferred = 0;
  let retrying = false;
  const downloading = () => Boolean(job);

  async function fetchPack(file, attempt, signal, progress) {
    const request = new AbortController();
    const abort = () => request.abort();
    signal.addEventListener("abort", abort, { once: true });
    let timer;
    const resetTimeout = () => {
      clearTimeout(timer);
      timer = setTimeout(abort, 30000);
    };
    try {
      resetTimeout();
      const src = attempt ? file.url + "&retry=" + Date.now() : file.url;
      const response = await fetch(src, { cache: "no-store", signal: request.signal });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const bytes = new Uint8Array(file.bytes);
      let size = 0;
      if (response.body?.getReader) {
        const reader = response.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          resetTimeout();
          bytes.set(value, size);
          size += value.length;
          progress(size);
        }
      } else {
        const buffer = await response.arrayBuffer();
        bytes.set(new Uint8Array(buffer));
        size = buffer.byteLength;
      }
      if (size !== file.bytes) throw new Error("incomplete");
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      if (Array.from(digest, b => b.toString(16).padStart(2, "0")).join("") !== file.hash) {
        throw new Error("integrity");
      }
      return new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } });
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  }

  function pause() {
    job?.abort();
    job = null;
    transferred = 0;
    retrying = false;
    render();
    status();
  }

  async function download() {
    if (!info?.files || !info.shellReady || !navigator.onLine || job) return;
    const current = job = new AbortController();
    const { signal } = current;
    const { files, audioName, completeKey, version } = info;
    failure = "";
    render();
    try {
      const cache = await caches.open(audioName);
      const keys = new Set((await cache.keys()).map(key => key.url));
      if (signal.aborted) return;
      const pending = files.filter(file => !keys.has(file.url));
      info.loaded = info.total - pending.reduce((n, file) => n + file.bytes, 0);
      const received = new Map();
      let nextPaint = 0;
      function update() {
        transferred = [...received.values()].reduce((n, size) => n + size, 0);
        if (performance.now() >= nextPaint) {
          nextPaint = performance.now() + 200;
          render();
        }
      }
      async function next() {
        while (pending.length && !signal.aborted) {
          const file = pending.shift();
          for (let attempt = 0; attempt < 3 && !signal.aborted; attempt++) {
            try {
              const response = await fetchPack(file, attempt, signal, size => {
                if (signal.aborted) return;
                received.set(file, size);
                update();
              });
              if (signal.aborted) return;
              await cache.put(file.url, response);
              if (signal.aborted) return;
              received.delete(file);
              info.loaded += file.bytes;
              retrying = false;
              update();
              render();
              break;
            } catch (error) {
              if (signal.aborted) return;
              if (attempt === 2 || error.name === "QuotaExceededError" || !navigator.onLine) throw error;
              received.delete(file);
              retrying = true;
              update();
              render();
              await new Promise(resolve => setTimeout(resolve, 700 * (attempt + 1)));
            }
          }
        }
      }
      await Promise.all([next(), next(), next()]);
      if (!signal.aborted) await cache.put(completeKey, new Response(version));
    } catch (error) {
      if (signal.aborted) return;
      current.abort();
      failure = error.name === "QuotaExceededError" ? "设备空间不足，请释放空间后继续。"
        : "下载中断，已保存通过校验的分包。请联网后继续下载。";
    } finally {
      if (job === current) {
        job = null;
        retrying = false;
        transferred = 0;
        render();
        status();
      }
    }
  }

  function installUI() {
    el("installEntry").hidden = installed || android;
    el("apkEntry").hidden = !android || installed;
    el("apkDownload").hidden = ios || installed;
    if (android) text("downloadHeading", "网页版 · 离线词库与发音");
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
    if (android) {
      text("installHeading", "安卓应用");
      text("installAction", "添加网页版");
      hint = "已含全部词库和英式发音。1.4 及更早版本请直接覆盖安装一次，不要卸载。之后可在应用内更新。网页记录可通过下方备份迁移。";
      if (embedded) hint += "如无法下载，请用系统浏览器打开。";
    }
    text("installHint", hint);
  }

  function render() {
    const online = navigator.onLine;
    const waiting = registration?.waiting && navigator.serviceWorker?.controller;
    text("connectionState", (online ? "已联网" : "当前离线") + (installed ? " · 桌面应用" : " · 浏览器"));
    const busy = downloading();
    el("appUpdateBar").hidden = !waiting || busy || applying;
    text("appUpdateLabel", "秒懂词新版已就绪");
    text("appUpdateOpen", "应用更新");
    el("appUpdateBar").dataset.state = waiting ? "available" : "idle";
    const done = ready() && !busy;
    const loaded = (info?.loaded || 0) + transferred;
    const percent = done ? 100 : info ? Math.min(99, Math.floor(100 * loaded / info.total)) : 0;
    const partial = info?.loaded > 0;
    const error = failure;
    el("offlineBadge").dataset.state = error ? "error" : busy ? "busy" : done ? "ready" : "";
    text("offlineBadge", busy ? "下载中 " + percent + "%" : waiting ? "有新版本" : done ? "离线就绪"
      : error ? "未完成" : partial ? "已暂停 " + percent + "%" : info?.shellReady ? "词库已缓存" : "正在准备");
    label("offlineEntry", busy ? "查看进度" : waiting ? "应用更新" : done ? "离线管理" : partial ? "继续下载" : android ? "网页离线包" : "下载离线包");
    icon("offlineEntry", waiting ? "refresh-cw" : done ? "circle-check" : "cloud-download");
    for (const id of ["railProgress", "offlineProgress"]) {
      el(id).max = info?.total || 1;
      el(id).value = loaded;
      el(id).dataset.saved = info?.loaded || 0;
    }
    el("railProgress").hidden = done || (!busy && !partial);
    text("offlineSize", info ? mb(info.total) : "");
    const stats = info ? info.stages + " 个学习阶段 · " + info.clips.toLocaleString("en-US") + " 段发音（含历史错词）" : "";
    const progress = info ? mb(loaded) + " / " + mb(info.total) + " · " + percent + "%" : "";
    const message = !info ? "正在准备离线词库…" : done ? stats
      : !online ? "请联网后继续下载。" + (partial ? " 已保存 " + progress : "")
      : busy ? progress + (retrying ? " · 正在重试" : " · 下载中")
      : partial ? "已保存 " + progress : stats + "。建议使用无线网络下载。";
    text("offlineStatus", error || message);
    el("offlineStatus").dataset.error = Boolean(error);
    el("retryPack").hidden = !busy || !online;
    el("offlineDownload").disabled = !info?.files || !info.shellReady || (!busy && (done || !online));
    el("offlineDownload").dataset.ready = Boolean(done);
    label("offlineDownload", busy ? "暂停下载" : done ? "已下载，可离线使用" : partial || error ? "继续下载" : android ? "下载网页版离线包" : "下载离线包");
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
  el("offlineEntry").addEventListener("click", () => {
    if (registration?.waiting && navigator.serviceWorker.controller && !downloading() && applyUpdate()) return;
    open();
  });
  el("offlineClose").addEventListener("click", () => el("offlineDialog").close());
  el("offlineDownload").addEventListener("click", () => {
    if (downloading()) return pause();
    navigator.storage?.persist?.().catch(() => {});
    download();
  });
  el("retryPack").addEventListener("click", () => {
    pause();
    download();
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

  let lastCheck = Date.now();
  async function checkUpdate(manual = false) {
    lastCheck = Date.now();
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

  function applyUpdate() {
    if (!registration?.waiting) return checkUpdate(true);
    if (!confirm("将刷新本页并启用新版，未完成的训练会中断。现在更新吗？")) return;
    applying = true;
    render();
    registration.waiting.postMessage({ type: "offline:activate" });
    return true;
  }
  el("updateAction").addEventListener("click", applyUpdate);
  el("appUpdateOpen").addEventListener("click", applyUpdate);
  installUI();
  if (supported) {
    navigator.serviceWorker.addEventListener("message", event => {
      if (event.data?.type !== "offline:status" || event.source !== navigator.serviceWorker.controller) return;
      if (downloading()) return;
      info = event.data;
      if (!info.files) failure = "旧版离线服务尚在运行，请检查更新后重新打开。";
      if (el("versionStatus").textContent === "正在缓存词库…") text("versionStatus", "");
      render();
    });
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (applying) location.reload();
      else status();
    });
    window.addEventListener("online", () => { render(); checkUpdate(); });
    window.addEventListener("offline", () => {
      if (downloading()) pause();
      else render();
    });
    window.addEventListener("pageshow", status);
    const refresh = () => {
      if (document.hidden || !navigator.onLine || downloading() || applying) return;
      if (Date.now() - lastCheck >= 5 * 60 * 1000) checkUpdate();
    };
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) { status(); refresh(); }
    });
    setInterval(refresh, 30 * 60 * 1000);
    register();
  } else {
    failure = "当前环境不支持离线缓存，在线训练和学习备份仍可使用。";
  }
  render();
})();
