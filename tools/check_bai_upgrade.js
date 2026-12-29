// Playwright upgrade check with an isolated on-disk Chrome profile.
// node tools/check_bai_upgrade.js [path/to/current.apk]
// Use the old APK's real web assets, restart Chromium on the same WebView origin,
// then load the new APK's assets or the source bundle. No external requests.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, devices } = require("playwright");
const root = path.resolve(__dirname, "..");
const docs = path.join(root, "docs");
const workspace = path.join(root, "output/bai/upgrade-test");
const previous = "a85761c173fea6e04612832415b6ce20940d22f8";
const origin = "https://appassets.androidplatform.net/";
const oldDigest = "f83219a16745e9f733d93f95371f74249b6e59d6be71f789fbaef4dfe6327c02";
const git = name => execFileSync("git", ["show", previous + ":" + name], { cwd: root, maxBuffer: 32 * 1024 ** 2 });
const digest = bytes => crypto.createHash("sha256").update(bytes).digest("hex");

function extract(apk, out) {
  fs.mkdirSync(out, { recursive: true });
  execFileSync("unzip", ["-q", apk, "assets/*", "-d", out]);
  return path.join(out, "assets");
}

async function visit(run, assets, fn) {
  const ctx = await chromium.launchPersistentContext(path.join(run, "profile"), {
    channel: "chrome", ...devices["Pixel 5"], deviceScaleFactor: 1, serviceWorkers: "block",
    args: ["--autoplay-policy=no-user-gesture-required"]
  });
  try {
    const errors = [];
    const checksumFile = path.join(assets, "audio/bai-v1/checksums.json");
    const hashes = fs.existsSync(checksumFile) ? JSON.parse(fs.readFileSync(checksumFile, "utf8")) : null;
    const onDemand = hashes !== null || assets === docs;
    const network = { onDemand, blocked: false, attempts: [], delivered: [] };
    ctx.setDefaultTimeout(15000);
    await ctx.addInitScript(onDemand => {
      // Select the Android UI and block the production updater in this local test.
      window.WordSnapAndroid = { saveJson: () => {}, baiBundled: () => !onDemand };
      window.WordSnapUpdates = { check() {}, download() {}, install() {}, notifications() {} };
    }, onDemand);
    await ctx.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(origin).origin) return route.abort();
      const name = decodeURIComponent(url.pathname.slice(1));
      if (name.includes("..") || name.startsWith("/")) return route.abort();
      let file = path.join(assets, name);
      // Emulate failure or a verified response for external MP3s only. The catalog
      // and all non-audio application files must come from the APK itself.
      const match = /^audio\/bai-v1\/((en|zh)\/[0-9a-f]{16}\.mp3)$/.exec(name);
      if (match && onDemand && (assets === docs || !fs.existsSync(file))) {
        network.attempts.push(match[2]);
        if (network.blocked) return route.fulfill({ status: 404, body: "" });
        file = path.join(docs, name);
        if (hashes) assert.equal(digest(fs.readFileSync(file)), hashes[match[1]], name);
        network.delivered.push(match[2]);
      }
      if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: "" });
      await route.fulfill({ path: file, headers: { "cache-control": "no-store" } });
    });
    const page = await ctx.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin + "index.html");
    await page.waitForFunction(() => !readBtn.disabled && state.db);
    await fn(page, network);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
}

async function snapshot(page) {
  return page.evaluate(async () => {
    const stores = {};
    for (const name of state.db.objectStoreNames) stores[name] = await getAll(name);
    const companion = stores.meta.find(x => x.key === "companion:v1").value;
    stores.meta = stores.meta.filter(x => x.key !== "companion:v1");
    // The boot loader intentionally timestamps these two catalog markers on every launch.
    for (const marker of stores.meta) {
      if (["builtinSeedVersion", "builtinSeeded"].includes(marker.key)) delete marker.at;
    }
    const words = stores.words;
    // Compare every word without dumping the entire textbook on assertion failure.
    stores.words = {
      count: words.length,
      digest: Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(words)))))
    };
    return {
      origin: location.origin, db: state.db.name, version: state.db.version, stores, companion,
      prefs: Object.fromEntries(Object.entries(localStorage)),
      wrongWords: Array.from(state.records.values()).filter(r => r.wrong).map(r => r.wordId)
    };
  });
}

async function test() {
  fs.mkdirSync(workspace, { recursive: true });
  const run = fs.mkdtempSync(path.join(workspace, "isolated-"));
  try {
    const first = git("docs/downloads/word-snap.apk");
    assert.equal(digest(first), oldDigest);
    const oldApk = path.join(run, "1.6.apk");
    fs.writeFileSync(oldApk, first);
    const old = extract(oldApk, path.join(run, "old"));
    const next = process.argv[2] ? extract(path.resolve(process.argv[2]), path.join(run, "new")) : docs;
    for (const source of [git("android/MainActivity.java").toString(), fs.readFileSync(path.join(root, "android/MainActivity.java"), "utf8")]) {
      assert(source.includes('ORIGIN = "' + origin + '"'));
      assert(source.includes("setDomStorageEnabled(true)"));
    }
    let before;
    await visit(run, old, async page => {
      assert.equal(await page.evaluate(() => typeof WordSnapBai), "undefined");
      await page.selectOption("#sectionSelect", "8");
      await page.click("#readBtn");
      await page.waitForFunction(() => readerDialog.dataset.state === "ready");
      await page.selectOption("#readSpeed", "0.9");
      await page.selectOption("#readTimes", "2");
      await page.click("#readClose");
      await page.evaluate(async () => {
        const { key, task } = await ensureDailyTask();
        const [correct, wrong] = task.wordIds.map(id => state.words.find(w => w.id === id));
        await recordAnswer(correct, true, true, false, true);
        await completeDailyTaskItem(key, correct.id);
        await recordDailyActivity("train", correct.grade);
        await recordAnswer(wrong, false, false, false, true);
        await recordDailyActivity("train", wrong.grade);
        await put("quizWrongAnswers", {
          questionId: "g9-upgrade", grade: wrong.grade, sentence: wrong.zh, answer: wrong.en,
          userAnswer: correct.en, lastWrongAt: Date.now(), wrongCount: 2
        });
        await put("words", { id: "custom-upgrade", grade: wrong.grade, sourceType: "custom", en: "practice", zh: "练习" });
        const wallet = (await getAll("meta")).find(x => x.key === "companion:v1");
        Object.assign(wallet.value, { coins: 5087, xp: 392, who: 1, owned: ["base", "jacket"] });
        wallet.value.aliases[1] = "风铃";
        wallet.value.outfits[1] = "jacket";
        if (!WordSnapBuddy.valid(wallet.value)) throw Error("Invalid 1.6 test wallet");
        await put("meta", wallet);
      });
      before = await snapshot(page);
      assert.equal(before.companion.baiVoiceOwned, undefined);
      assert.equal(before.stores.records.length, 2);
      assert.equal(before.wrongWords.length, 1);
      assert.equal(before.stores.quizWrongAnswers.length, 1);
      assert.equal(before.stores.streaks[0].todayCount, 2);
      assert(before.stores.meta.some(row => row.value?.completedIds?.length === 1));
      assert(Object.keys(before.prefs).some(x => x.includes("studyOptions:")));
    });

    await visit(run, next, async (page, network) => {
      const after = await snapshot(page);
      assert.deepEqual(after, before);
      const buddy = await page.evaluate(() => WordSnapBuddy.snapshot());
      assert.equal(buddy.balance, 5087);
      assert.equal(buddy.name, "风铃");
      assert.equal(buddy.outfit, "jacket");
      assert.equal(buddy.xp, 392);
      assert.deepEqual(await page.evaluate(() => WordSnapBuddy.voiceState()),
        { balance: 5087, owned: false, price: 1000, selected: "official" });
      await page.click("#readBtn");
      await page.waitForFunction(() => readerDialog.dataset.state === "ready");
      assert.equal(await page.inputValue("#readSpeed"), "0.9");
      assert.equal(await page.inputValue("#readTimes"), "2");
      await page.selectOption("#readVoice", "bai");
      await page.waitForFunction(() => readPackDialog.open && !readRedeem.disabled);
      assert.equal((await snapshot(page)).companion.coins, 5087);
      if (network.onDemand) {
        network.blocked = true;
        await page.click("#readRedeem");
        await page.waitForFunction(() => readPackDialog.open && readAvailability.textContent.includes("未扣金币"));
        assert.deepEqual(network.attempts.sort(), ["en", "zh"]);
        assert.deepEqual(network.delivered, []);
        assert.deepEqual((await snapshot(page)).companion, before.companion);
        assert.equal(await page.isEnabled("#readRedeem"), true);
        network.blocked = false;
      }
      await page.click("#readRedeem");
      await page.waitForFunction(() => !readPackDialog.open && readVoice.value === "bai");
      if (network.onDemand) {
        assert.deepEqual(network.delivered.slice(0, 2).sort(), ["en", "zh"]);
        console.log("On-demand upgrade: offline purchase blocked without charging, both clips verified on retry.");
      }
      await page.click("#readClose");
      assert.equal((await snapshot(page)).companion.coins, 87);
    });

    await visit(run, next, async page => {
      const after = await snapshot(page);
      assert.deepEqual(after.stores, before.stores);
      assert.deepEqual(after.wrongWords, before.wrongWords);
      const { coins, ledger, baiVoiceOwned, voiceId, ...rest } = after.companion;
      const { coins: oldCoins, ledger: oldLog, ...oldRest } = before.companion;
      assert.equal(coins, oldCoins - 1000);
      assert.equal(baiVoiceOwned, true);
      assert.equal(voiceId, "bai");
      assert.equal(ledger[0].amount, -1000);
      assert.deepEqual(ledger.slice(1), oldLog);
      assert.deepEqual(rest, oldRest);
      assert.deepEqual(await page.evaluate(() => WordSnapBuddy.voiceState()),
        { balance: 4087, owned: true, price: 1000, selected: "bai" });
      console.log("1.6 APK to", process.argv[2] || "current docs", "passed across browser process restarts.",
        JSON.stringify({ origin: after.origin, db: after.db, schema: after.version, records: after.stores.records.length,
          wrongWords: after.wrongWords.length, quizMistakes: after.stores.quizWrongAnswers.length,
          beforeUpgrade: oldCoins, afterUpgrade: oldCoins, afterConfirmedPurchase: coins }));
    });
  } finally {
    fs.rmSync(run, { recursive: true, force: true });
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
