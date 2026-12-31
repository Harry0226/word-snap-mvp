// NODE_PATH=<playwright node_modules> node tools/check_offline_browser.js [webkit]
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { chromium, webkit, devices } = require("playwright");
const ios = process.argv.includes("webkit");
const root = path.resolve(__dirname, "../docs");
const prefix = "/word-snap-mvp/";
const images = process.env.PWA_SCREENSHOTS;
const mime = { js: "text/javascript", html: "text/html", webmanifest: "application/manifest+json",
  css: "text/css", mp3: "audio/mpeg", png: "image/png", svg: "image/svg+xml" };
let blocked = false, corrupt = true, update = false, stalled = false, resumed = false;
const requests = [], errors = [], rejected = [];
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  const file = url.pathname.slice(prefix.length) || "index.html";
  const full = path.resolve(root, file);
  if (blocked) {
    rejected.push(file);
    res.destroy();
    return;
  }
  if (url.pathname === prefix + "index.html") {
    res.writeHead(308, { Location: prefix + url.search }).end();
    return;
  }
  if (!url.pathname.startsWith(prefix) || !full.startsWith(root + path.sep) || !fs.existsSync(full)) {
    res.writeHead(404).end();
    return;
  }
  const send = () => {
    res.setHeader("Content-Type", mime[file.split(".").pop()] || "application/octet-stream");
    res.setHeader("Cache-Control", "no-store");
    if (corrupt && file === "offline-audio/f.bin") return res.end("incomplete");
    if (update && file === "offline-build.js") {
      return res.end(fs.readFileSync(full, "utf8").replace(/"version": "[^"]+"/, '"version": "new-version"'));
    }
    fs.createReadStream(full).pipe(res);
  };
  if (file.startsWith("offline-audio/")) {
    requests.push(file);
    // Hang the fourth package after its first bytes to reproduce the 18% stall.
    if (!resumed && !/\/[012]\.bin$/.test(file)) return;
    if (file === "offline-audio/3.bin" && !stalled && resumed) {
      stalled = true;
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      res.write(Buffer.alloc(64));
      return;
    }
    setTimeout(send, 110);
  } else send();
});

async function run() {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const url = "http://127.0.0.1:" + server.address().port + prefix;
  const browser = ios ? await webkit.launch() : null;
  const options = { ...devices[ios ? "iPhone 13" : "Pixel 5"], deviceScaleFactor: 1, timezoneId: "Asia/Shanghai" };
  const ctx = ios ? await browser.newContext(options)
    : await chromium.launchPersistentContext("", { ...options, channel: "chrome" });
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    const ev = f => page.evaluate(f);
    const wait = f => page.waitForFunction(f);
    const click = selector => page.locator(selector).click();
    const shot = async (name) => {
      assert(await ev(() => document.documentElement.scrollWidth <= innerWidth), name);
      if (!images) return;
      fs.mkdirSync(images, { recursive: true });
      await page.screenshot({ path: path.join(images, (ios ? "ios-" : "android-") + name + ".png") });
    };
    page.on("pageerror", e => errors.push(e.message));
    page.on("dialog", d => d.accept());
    const loaded = async () => {
      await wait(() => typeof state !== "undefined" && state.words.length && els.sectionSelect.dataset.key);
      await wait(() => navigator.serviceWorker.controller && offlineProgress.max > 1);
    };
    await page.goto(url);
    try {
      await loaded();
      assert.equal(await ev(async () => {
        const cached = await caches.match(new URL("./index.html", location.href));
        return cached.redirected;
      }), false, "cached start page must support offline navigation without redirects");
      assert.equal(requests.length, 0);
      assert(await page.locator("#releaseNotice").isVisible());
      assert(await ev(() => releaseTitle.textContent.endsWith(new URL(apkEntry.href).searchParams.get("v"))));
      assert.equal(await page.locator("#releaseDownload").isVisible(), !ios);
      if (!ios) assert(await ev(() => releaseDownload.href === apkEntry.href && releaseDownload.download === apkEntry.download));
      await click("#releaseDismiss");
      assert(await page.locator("#releaseNotice").isHidden());
      assert.equal(await page.locator("#apkEntry").isVisible(), !ios);
      if (!ios) {
        assert.match(await ev(() => apkEntry.href), /\/downloads\/word-snap\.apk\?v=\d+\.\d+$/);
        assert.equal(await ev(() => apkEntry.href === apkDownload.href), true);
        assert.equal(await ev(async () => Boolean(await caches.match(apkEntry.href))), false);
      }
      await shot("home");
      await click("#offlineEntry");
      assert.equal(await page.locator("#apkDownload").isVisible(), !ios);
      await shot("dialog");
      await click("#offlineDownload");
      await wait(() => Number(railProgress.dataset.saved) > 6000000);
      await click("#offlineDownload");
      await wait(() => offlineBadge.textContent.includes("暂停"));
      assert.equal(await ev(() => Math.floor(100 * railProgress.value / railProgress.max)), 18);
      assert(await ev(() => railProgress.value < railProgress.max));
      resumed = true;
      await click("#offlineDownload");
      await wait(() => railProgress.value > 8500000);
      assert(stalled);
      // The last corrupt package must be reached even while the fourth is blocked.
      await page.waitForFunction(() => offlineStatus.dataset.error === "true", null, { timeout: 40000 });
      assert.equal(requests.filter(f => f.endsWith("0.bin")).length, 1);
      assert.equal(requests.filter(f => f.endsWith("f.bin")).length, 3);
      console.log("pause at 18% + stalled fourth package bypassed + corrupt package rejected");
      corrupt = false;
      stalled = false;
      const fourthRequests = requests.filter(f => f.endsWith("3.bin")).length;
      await page.reload();
      await loaded();
      await click("#offlineEntry");
      await click("#offlineDownload");
      await page.waitForFunction(() => offlineBadge.textContent === "离线就绪", null, { timeout: 45000 });
      assert(stalled);
      assert.equal(requests.filter(f => f.endsWith("3.bin")).length, fourthRequests + 2);
      console.log("stalled package recovered automatically after timeout");
      assert.equal(requests.filter(f => f.endsWith("0.bin")).length, 1);
      await shot("ready");
      await click("#offlineClose");
      if (!ios) {
        const cdp = await ctx.newCDPSession(page);
        const result = await cdp.send("Page.getInstallabilityErrors");
        assert.deepEqual(result.installabilityErrors, []);
        console.log("Chrome installability passed");
      }
      blocked = true;
      await ctx.setOffline(true);
      await page.goto(url + "?ref=test");
      await loaded();
      await wait(() => offlineBadge.textContent === "离线就绪");
      // Chrome on loopback can report online. The server rejects every request here.
      assert(await ev(async () => {
        try { await fetch("./network-probe", { cache: "no-store" }); return false; }
        catch { return true; }
      }));
      await page.selectOption("#stageSelect", "高一课本单元词汇");
      await wait(() => getEligibleWords().length === 569);
      await page.selectOption("#sectionSelect", "8");
      await click("[data-order=ordered]");
      await click("#startBtn");
      await wait(() => state.session?.timingReady);
      assert.deepEqual(await ev(() => [state.session.current.en, pronunciationPlayer.audio.ended]), ["devote oneself to", true]);
      const ranges = await ev(async () => {
        const src = pronunciationPlayer.audio.src;
        const stats = [];
        for (const range of ["bytes=0-1", "bytes=-50", "bytes=999999-"]) {
          const r = await fetch(src, { headers: { Range: range } });
          stats.push([r.status, (await r.arrayBuffer()).byteLength]);
        }
        return stats;
      });
      assert.deepEqual(ranges, [[206, 2], [206, 50], [416, 0]]);
      await click("#unknownBtn");
      await wait(() => !els.trainContinueBtn.hidden);
      await click("#audioPromptBtn");
      await wait(() => pronunciationPlayer.audio.ended && !els.audioPromptBtn.disabled);
      await page.reload();
      await loaded();
      assert.equal(await ev(() => filteredWeakWords().length), 1);
      await ev(async () => {
        await prepareWordbookStages();
        await put("meta", {key: "wordbook:v1:word", value: {note: "记忆备注", savedAt: Date.now()}});
        await startSession({ wordIds: [getEligibleWords()[0].id], grade: els.stageSelect.value });
      });
      await wait(() => state.session?.timingReady);
      await click("#unknownBtn");
      await wait(() => !els.trainContinueBtn.hidden);
      await click("#trainContinueBtn");
      await wait(() => state.learningFlow?.phase === "spelling");
      await ev(() => submitFlowAnswer(flowCurrent().valid));
      await wait(() => !!document.querySelector("#flowFinish"));
      await wait(() => !!document.querySelector(".flow-summary-approval img")?.naturalWidth);
      await click("#flowFinish");
      assert.deepEqual(await ev(() => STAGES.map(s => state.words.filter(w => w.grade === s).length)), [0,0,305,0,0,569,0,0]);
      assert.deepEqual(await ev(async () => {
        await Promise.all(STAGES.map((stage) => ensureStageLoaded(stage)));
        await loadState();
        return STAGES.map(s => state.words.filter(w => w.grade === s).length);
      }), [406,450,305,688,1601,569,298,3509]);
      await ev(() => switchView("quiz"));
      await wait(() => els.quizSize.options.length);
      await click("#startQuizBtn");
      await wait(() => state.quiz?.currentQ);
      await page.locator('#quizChoices [data-is-correct="0"]').first().click();
      await wait(() => !els.quizContinueBtn.hidden);
      await page.reload();
      await loaded();
      await click("#offlineEntry");
      await shot("offline");
      const downloaded = page.waitForEvent("download");
      await click("#backupSave");
      const backupPath = await (await downloaded).path();
      const backup = fs.readFileSync(backupPath);
      if (process.env.TEST_EXPORT_PATH) fs.copyFileSync(backupPath, process.env.TEST_EXPORT_PATH);
      const content = JSON.parse(backup).data;
      assert.equal(content.records.length, 2);
      assert.equal(content.quizWrongAnswers.length, 1);
      assert(content.streaks.length);
      assert(content.meta.some(m => m.key.startsWith("learningCompletion:")));
      const file = { name: "study.json", mimeType: "application/json" };
      await page.setInputFiles("#backupFile", { ...file, buffer: Buffer.from("{}") });
      await wait(() => backupStatus.dataset.error === "true");
      assert.equal(await ev(async () => (await getAll("records")).length), 2);
      await ev(async () => { await clearStore("records"); await clearStore("streaks"); await clearStore("meta"); });
      const reload = page.waitForEvent("domcontentloaded");
      await page.setInputFiles("#backupFile", { ...file, buffer: backup });
      await reload;
      await loaded();
      assert.deepEqual(await ev(() => [state.records.size, state.streaks.size, state.wordbookSaved.get("word")?.note,
        state.quizWrongRecords.size, state.learningCompletions.size, state.learningDays.size]),[2, content.streaks.length,"记忆备注",1,1,1]);
      await click("#todayRecordBtn");
      await wait(() => !!document.querySelector("#flowFinish"));
      await click("#flowFinish");
      await ev(() => switchView("battle"));
      await click("#startBattleBtn");
      await wait(() => state.battle?.current);
      console.log("offline reload + audio + spelling + settlement + quiz + full restore + battle passed");
      blocked = false;
      await ctx.setOffline(false);
      await page.goto(url);
      await loaded();
      await click("#offlineEntry");
      update = true;
      await click("#updateAction");
      await wait(() => updateAction.textContent.includes("应用更新"));
      assert.equal(await ev(() => WordSnapInspector.getSnapshot().update), "available");
      await click("#offlineClose");
      const changed = page.waitForEvent("domcontentloaded");
      await click("#appUpdateOpen");
      await changed;
      await loaded();
      await wait(() => offlineBadge.textContent === "离线就绪");
      assert.equal(await ev(() => state.records.size), 2);
      assert(await page.locator("#releaseNotice").isHidden());
      assert.equal(requests.filter(f => f.endsWith("0.bin")).length, 1);
      console.log("updated without re-downloading unchanged audio");
      assert.deepEqual(errors, []);
    } catch (e) {
      console.error(errors, rejected.slice(0, 5), await ev(() => [offlineBadge.textContent,offlineStatus.textContent,versionStatus.textContent,backupStatus.textContent,els.feedback.textContent]));
      throw e;
    }
  } finally {
    await ctx.close();
    if (browser) await browser.close();
  }
}

run().catch(error => {console.error(error);process.exitCode=1;}).finally(() => server.close());
