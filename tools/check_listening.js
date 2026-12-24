// Run against the preview with Playwright: node tools/check_listening.js [webkit]
const assert = require("node:assert/strict");
const { chromium, webkit, devices } = require("playwright");

async function test() {
  const ios = process.argv.includes("webkit");
  const browser = ios ? await webkit.launch() : await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ ...devices[ios ? "iPhone 13" : "Pixel 5"], deviceScaleFactor: 1 });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const click = id => page.click("#" + id);
    const select = (id, value) => page.selectOption("#" + id, value);
    const wait = fn => page.waitForFunction(fn);
    const snapshot = () => page.evaluate(() => WordSnapInspector.getSnapshot().reading);
    page.setDefaultTimeout(15000);
    await page.goto(process.env.WORD_SNAP_URL || "http://127.0.0.1:8788/");
    await wait(() => !listenBtn.disabled);
    const stages = await page.evaluate(() => STAGES);
    // Exercise the real English clips but make Mandarin completion deterministic on CI.
    await page.addInitScript(() => {
      window.spoken = [];
      Object.defineProperty(window, "speechSynthesis", { value: {
        getVoices: () => [], cancel() {},
        speak(u) {
          spoken.push([readWord.textContent, u.text, u.lang]);
          setTimeout(() => u.onend(), 150);
        }
      } });
      const schedule = window.setTimeout;
      window.setTimeout = (fn, ms, ...args) => schedule(fn, ms >= 599000 && ms <= 600000 ? 450 : ms, ...args);
    });
    await page.reload();
    await wait(() => !listenBtn.disabled);
    await select("stageSelect", stages[3]);
    await wait(() => readSource.textContent.includes("688"));
    await click("listenBtn");
    await wait(() => spoken.length >= 2);
    assert.deepEqual(await page.evaluate(() => spoken.slice(0, 2)), [["make", "制作", "zh-CN"], ["around", "周围", "zh-CN"]]);
    await click("readPlay");
    assert.equal((await snapshot()).state, "paused");
    assert.deepEqual(await page.evaluate(() => Array.from(readVoice.options, o => [o.value, o.text])), [["official", "官方"], ["bai", "柏老师"]]);
    await click("readClose");
    await click("readBtn");
    await wait(() => readerDialog.dataset.state === "ready");
    assert.equal((await snapshot()).position, 1);
    assert.equal((await snapshot()).gap, "auto");
    await click("readClose");
    await click("listenBtn");
    await wait(() => readerDialog.dataset.language === "en");
    assert.equal((await snapshot()).current, "around");
    await select("readSleep", "10");
    await wait(() => readStatus.textContent.includes("定时播放已结束"));
    assert.equal((await snapshot()).state, "paused");
    await select("readGap", "0");
    await click("readLoop");
    await page.evaluate(() => {
      readSeek.value = "688";
      readSeek.dispatchEvent(new Event("input"));
      readSeek.dispatchEvent(new Event("change"));
    });
    await click("readPlay");
    await wait(() => readWord.textContent === "make" && readerDialog.dataset.language === "en");
    await click("readLoop");
    const counts = [406, 450, 305, 688, 1601, 569, 298, 3509];
    for (const [i, stage] of stages.entries()) {
      await select("readStage", stage);
      await wait(() => readerDialog.dataset.language === "en");
      assert.equal((await snapshot()).total, counts[i]);
    }
    await select("readSection", "48");
    await wait(() => readWord.textContent === "gun" && readerDialog.dataset.language === "zh");
    await click("readClose");
    const before = await page.evaluate(() => spoken.length);
    await page.waitForTimeout(700);
    assert.equal(await page.evaluate(() => spoken.length), before);
    assert.equal(await page.evaluate(() => state.records.size + state.dailyTasks.size + state.streaks.size), 0);
    await click("listenBtn");
    await wait(() => readerDialog.dataset.language === "en");
    await click("readPlay");
    for (const [width, height] of [[320,568], [390,844], [768,1024], [1366,768]]) {
      await page.setViewportSize({width,height});
      assert(await page.evaluate(() => readerDialog.scrollWidth <= readerDialog.clientWidth &&
        document.documentElement.scrollWidth <= innerWidth));
    }
    await click("readClose");
    await click("startDailyTaskBtn");
    await wait(() => state.session?.current);
    assert(await page.evaluate(() => readBtn.disabled && listenBtn.disabled));
    assert.deepEqual(errors, []);
    console.log("Bilingual order, independent resume, timer, loop, all books, rapid changes, close, layout and training passed.");
  } finally { await browser.close(); }
}
test().catch(e => { console.error(e); process.exitCode = 1; });
