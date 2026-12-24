// Run against a local docs preview. Only the ephemeral browser context gets a test wallet.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium, webkit, devices } = require("playwright");
const { initial } = require("../docs/buddy.js");
const url = process.env.WORD_SNAP_URL || "http://127.0.0.1:8788/";

async function test() {
  const ios = process.argv.includes("webkit");
  const browser = ios ? await webkit.launch() : await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({
      ...devices[ios ? "iPhone 13" : "Pixel 5"], deviceScaleFactor: 1, serviceWorkers: "block"
    });
    const errors = [];
    context.on("page", p => p.on("pageerror", e => errors.push(e.message)));
    context.setDefaultTimeout(30000);
    await context.addInitScript(() => {
      window.clips = [];
      document.addEventListener("ended", event => {
        if (event.target.id === "pronunciationAudio") clips.push(new URL(event.target.currentSrc).pathname);
      }, true);
    });
    const page = await context.newPage();
    const balance = () => page.evaluate(() => WordSnapBuddy.voiceState());
    const seed = coins => page.evaluate(value => put("meta", { key: "companion:v1", value }), { ...initial(), coins });
    const open = async p => {
      await p.goto(url);
      await p.waitForFunction(() => !readBtn.disabled, null, { polling: 100 });
      await p.click("#readBtn");
      await p.selectOption("#readSection", "8");
      await p.waitForFunction(() => readerDialog.dataset.state === "ready" && readCount.value === "1 / 28");
    };
    const offer = async p => {
      await p.selectOption("#readVoice", "bai");
      await p.waitForFunction(() => readPackDialog.open && readWallet.textContent.length);
    };
    const pair = async (preview = false) => {
      await page.waitForFunction(() => clips.length >= 2);
      const { actual, expected } = await page.evaluate(isPreview => {
        const word = isPreview ? WordSnapBai.sample() : { en: readWord.textContent, zh: readDefinition.textContent };
        const path = value => new URL(value, location.href).pathname;
        return { actual: clips.slice(0, 2), expected: [path(WordSnapBai.english(word)), path(WordSnapBai.chinese(word))] };
      }, preview);
      assert.deepEqual(actual, expected);
    };

    await open(page);
    assert.equal(await page.inputValue("#readVoice"), "official");
    await seed(4999);
    await offer(page);
    assert(await page.isDisabled("#readRedeem"));
    assert.match(await page.textContent("#readWallet"), /还差 1 金币/);
    await page.click("#readSample");
    await pair(true);
    assert.equal((await balance()).balance, 4999);
    await page.click("#readCancel");

    // Retain a valid sample but omit the rest of the group's Chinese files,
    // including when every recording in the actual installation is finished.
    await seed(10500);
    const catalog = "**/audio/bai-v1/catalog.json";
    const sampleKey = await page.evaluate(() => WordSnapBai.keys(WordSnapBai.sample()).zh);
    await page.route(catalog, async route => {
      const data = await (await route.fetch()).json();
      await route.fulfill({ json: { ...data, zh: [sampleKey] } });
    });
    await offer(page);
    assert(await page.isDisabled("#readRedeem"));
    assert.match(await page.textContent("#readAvailability"), /未齐/);
    assert.equal((await balance()).balance, 10500);
    await page.click("#readCancel");
    await page.unroute(catalog);

    // A group can disappear while the student is deciding. Confirm must recheck it.
    let cached = true;
    await page.route(catalog, async route => {
      if (!cached) return route.abort("internetdisconnected");
      const data = await (await route.fetch()).json();
      await route.fulfill({ json: { ...data, cachedOnly: true } });
    });
    await offer(page);
    assert.match(await page.textContent("#readAvailability"), /离线模式/);
    assert(await page.isEnabled("#readRedeem"));
    cached = false;
    await page.click("#readRedeem");
    await page.waitForFunction(() => readAvailability.textContent.includes("联网后重试"));
    assert(await page.isDisabled("#readRedeem"));
    assert.equal((await balance()).balance, 10500);
    await page.click("#readCancel");
    await page.unroute(catalog);

    const second = await context.newPage();
    await open(second);
    await offer(second);
    await page.bringToFront();
    await offer(page);
    assert(await page.isEnabled("#readRedeem"));
    assert.equal((await balance()).balance, 10500);
    await Promise.all([page.click("#readRedeem"), second.click("#readRedeem")]);
    for (const p of [page, second]) {
      await p.waitForFunction(() => !readPackDialog.open && readVoice.value === "bai");
      assert.equal(await p.evaluate(() => WordSnapBuddy.voiceState().balance), 5500);
    }
    await second.close();
    await page.bringToFront();
    await page.evaluate(() => {
      if (["playing", "gap", "replay"].includes(readerDialog.dataset.state)) readPlay.click();
      clips.length = 0;
      readReplay.click();
    });
    await pair();
    await page.click("#readClose");
    await page.evaluate(() => { clips.length = 0; });
    await page.click("#listenBtn");
    await page.selectOption("#readSection", "8");
    await page.waitForFunction(() => readerDialog.dataset.language === "en" && readVoice.value === "bai");
    await pair();
    await page.click("#readPlay");
    for (const [width, height] of [[320, 568], [393, 727], [768, 1024]]) {
      await page.setViewportSize({ width, height });
      assert(await page.evaluate(() => readerDialog.scrollWidth <= readerDialog.clientWidth));
    }
    await page.click("#readClose");

    const [download] = await Promise.all([
      page.waitForEvent("download"), page.evaluate(() => backupSave.click())
    ]);
    const file = await download.path();
    const { data } = JSON.parse(fs.readFileSync(file, "utf8"));
    const wallet = data.meta.find(row => row.key === "companion:v1").value;
    assert.equal(wallet.voiceId, "bai");
    assert.equal(wallet.ledger.filter(item => item.amount === -5000).length, 1);
    await page.reload();
    await page.click("#readBtn");
    await page.waitForFunction(() => readerDialog.dataset.state === "ready" && readVoice.value === "bai");
    for (const id of ["official", "bai", "official"]) {
      await page.selectOption("#readVoice", id);
      await page.waitForFunction(selected => readerDialog.dataset.voice === selected, id);
      assert.equal((await balance()).balance, 5500);
    }
    await page.click("#readClose");
    await seed(0);
    page.once("dialog", dialog => dialog.accept());
    await Promise.all([page.waitForEvent("load"), page.setInputFiles("#backupFile", {
      name: "restore.json", mimeType: "application/json", buffer: fs.readFileSync(file)
    })]);
    await page.waitForFunction(() => !readBtn.disabled);
    assert.deepEqual(await balance(), { balance: 5500, owned: true, selected: "bai", price: 5000 });
    assert.deepEqual(errors, []);
    console.log("Bai pack: free sample, insufficient balance, partial availability, two-tab redemption, both modes, persistence and backup passed.");
  } finally {
    await browser.close();
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
