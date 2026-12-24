// End-to-end check of a complete voice pack served by a local static server.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const url = process.env.WORD_SNAP_URL || "http://127.0.0.1:8788/";

async function check() {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(url);
    await page.waitForFunction(() => !readBtn.disabled);
    const state = await page.evaluate(async () => {
      const pack = WordSnapBai;
      await pack.refresh();
      const counts = {}, paths = new Set(), missing = [];
      for (const stage of STAGES) {
        const { words } = await loadReaderWords(stage, "builtin", 0);
        const options = document.createElement("select");
        populateSections(options, stage, false);
        counts[stage] = { words: words.length, sections: 0 };
        for (const opt of options.options) {
          const group = selectWords(words, stage, "builtin", Number(opt.value));
          if (!group.length) continue;
          if (opt.value) counts[stage].sections++;
          if (!pack.ready(group)) {
            for (const word of group.filter(w => !pack.ready([w]))) {
              missing.push([stage, opt.value, word.en, word.zh]);
            }
          }
          for (const word of group) {
            paths.add(pack.english(word));
            paths.add(pack.chinese(word));
          }
        }
      }
      return { progress: pack.progress(), counts, missing: missing.slice(0, 10), distinct: paths.size };
    });
    console.log(JSON.stringify(state));
    assert.equal(state.progress.complete, true);
    assert.deepEqual(state.missing, []);
    assert.equal(state.distinct, state.progress.total);
    if (process.argv.includes("--decode")) {
      const result = await page.evaluate(async () => {
        const data = await (await fetch("./audio/bai-v1/catalog.json")).json();
        const paths = ["en", "zh"].flatMap(lang => data[lang].map(id => "./audio/bai-v1/" + lang + "/" + id + ".mp3"));
        const decoder = new OfflineAudioContext(1, 1, 24000);
        let decoded = 0;
        const failed = [];
        async function next() {
          while (paths.length) {
            const path = paths.pop();
            try {
              const response = await fetch(path, { cache: "no-store" });
              if (!response.ok) throw Error("HTTP " + response.status);
              const clip = await decoder.decodeAudioData(await response.arrayBuffer());
              if (clip.duration < 0.2 || clip.numberOfChannels !== 1) throw Error("Empty or invalid recording");
              decoded++;
            } catch (error) {
              failed.push([path, error.message]);
            }
          }
        }
        await Promise.all(Array.from({ length: 4 }, next));
        return { decoded, failed: failed.slice(0, 10) };
      });
      console.log(JSON.stringify(result));
      assert.equal(result.decoded, state.progress.total);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
