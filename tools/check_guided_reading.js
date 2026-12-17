// Run with the local docs preview: NODE_PATH=<playwright node_modules> node tools/check_guided_reading.js [webkit]
const assert = require("node:assert/strict");
const { chromium, webkit, devices } = require("playwright");
const ios = process.argv.includes("webkit");
const url = process.env.WORD_SNAP_URL || "http://127.0.0.1:8766/";

async function run() {
  const browser = ios ? await webkit.launch() : await chromium.launch({ channel: "chrome" });
  try {
    const ctx = await browser.newContext({ ...devices[ios ? "iPhone 13" : "Pixel 5"], deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    const errors = [];
    p.on("pageerror", e => errors.push(e.message));
    p.setDefaultTimeout(12000);
    const click = id => p.click("#" + id);
    const select = (id, value) => p.selectOption("#" + id, value);
    const snapshot = () => p.evaluate(() => WordSnapInspector.getSnapshot().reading);
    const ready = () => p.waitForFunction(() => readerDialog.dataset.state === "ready");
    const seek = n => p.evaluate(value => {
      readSeek.value = value;
      readSeek.dispatchEvent(new Event("input"));
      readSeek.dispatchEvent(new Event("change"));
    }, n);
    const fit = async () => assert(await p.evaluate(() =>
      readerDialog.scrollWidth <= readerDialog.clientWidth && document.documentElement.scrollWidth <= innerWidth));
    await p.goto(url);
    await p.waitForFunction(() => !readBtn.disabled);
    const stages = await p.evaluate(() => STAGES);
    const book = stages[3];
    await select("stageSelect", book);
    await p.waitForFunction(() => readSource.textContent.includes("688"));
    await click("readBtn");
    await ready();
    assert.equal((await snapshot()).current, "make");
    await select("readSpeed", "1.2");
    await select("readTimes", "2");
    await select("readGap", "0");
    await p.evaluate(() => {
      window.clips = [];
      pronunciationAudio.addEventListener("ended", () => clips.push(readWord.textContent));
    });
    await click("readPlay");
    await p.waitForFunction(() => readWord.textContent === "around" && pronunciationAudio.currentTime > 0);
    await click("readPlay");
    assert.deepEqual(await p.evaluate(() => clips.slice(0, 2)), ["make", "make"]);
    assert.equal((await snapshot()).state, "paused");
    await click("readMeaning");
    await p.reload();
    await click("readBtn");
    await ready();
    assert.equal((await snapshot()).current, "around");
    assert.equal((await snapshot()).hidden, true);
    assert.equal((await snapshot()).speed, 1.2);
    await click("readShuffle");
    await seek(124);
    const shuffled = await snapshot();
    await click("readNext");
    const next = await snapshot();
    await click("readPrev");
    await click("readClose");
    await p.reload();
    await click("readBtn");
    await ready();
    assert.deepEqual(await snapshot(), shuffled);
    await click("readNext");
    assert.deepEqual(await snapshot(), next);
    await click("readOrdered");
    assert.equal((await snapshot()).current, "around");
    await select("readTimes", "1");
    await seek(688);
    await click("readPlay");
    await p.waitForFunction(() => readerDialog.dataset.state === "done");
    assert.equal((await snapshot()).position, 688);
    await click("readPlay");
    assert.equal((await snapshot()).current, "make");
    await click("readNext");
    await click("readClose");
    assert(await p.evaluate(() => pronunciationAudio.paused));
    assert.equal(await p.evaluate(() => state.records.size + state.dailyTasks.size + state.streaks.size), 0);
    await click("readBtn");
    await ready();
    const counts = [406, 450, 305, 688, 1601, 569, 298, 3509];
    for (const [i, stage] of stages.entries()) {
      await select("readStage", stage);
      await ready();
      assert.equal((await snapshot()).total, counts[i], stage);
      await fit();
    }
    await select("readSection", "48");
    await ready();
    assert.equal((await snapshot()).current, "gun");
    assert.equal((await snapshot()).total, 73);
    await select("readStage", stages[5]);
    await select("readSection", "8");
    await ready();
    assert.equal((await snapshot()).current, "devote oneself to");
    assert.equal((await snapshot()).total, 62);
    for (const [width, height] of [[320, 568], [768, 1024], [1366, 768]]) {
      await p.setViewportSize({ width, height });
      await fit();
    }
    await p.evaluate(async stage => {
      const rows = await getWordsByStage(stage);
      const word = en => rows.find(w => w.en === en);
      state.records.set(word("make").id, { wrong: 1 });
      state.records.set(word("around").id, { slow: 1 });
    }, book);
    await select("readStage", book);
    await ready();
    await click("readWrong");
    assert.equal((await snapshot()).total, 1);
    assert.equal((await snapshot()).current, "make");
    await click("readWrong");
    await p.evaluate(() => {
      const original = pronunciationPlayer.playWord.bind(pronunciationPlayer);
      pronunciationPlayer.playWord = () => {
        pronunciationPlayer.playWord = original;
        return Promise.resolve({ status: "blocked" });
      };
    });
    await click("readPlay");
    await p.waitForFunction(() => readerDialog.dataset.state === "failed");
    await select("readGap", "1");
    await click("readPlay");
    await p.waitForFunction(() => readerDialog.dataset.state === "gap");
    await click("readPlay");
    const paused = await snapshot();
    await p.waitForTimeout(1250);
    assert.deepEqual(await snapshot(), paused);
    await click("readClose");
    await p.waitForFunction(() => navigator.serviceWorker.controller && offlineProgress.max > 1);
    await click("offlineEntry");
    await click("offlineDownload");
    await p.waitForFunction(() => offlineBadge.textContent === "离线就绪", null, { timeout: 45000 });
    await ctx.setOffline(true);
    await p.goto(url + "?offline=reader");
    await click("readBtn");
    await ready();
    await select("readGap", "0");
    await click("readStart");
    await p.waitForFunction(() => readWord.textContent === "around" && pronunciationAudio.currentTime > 0);
    await click("readClose");
    await click("startDailyTaskBtn");
    await p.waitForFunction(() => state.session?.current && pronunciationAudio.currentTime > 0);
    assert.equal(await p.evaluate(() => pronunciationAudio.playbackRate), 1);
    assert.equal(await p.evaluate(() => readBtn.disabled), true);
    assert.deepEqual(errors, []);
    console.log((ios ? "WebKit" : "Chrome") + ": 8 books, audio, repeats, resume, shuffle, mistakes, interruption, offline and training passed.");
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
