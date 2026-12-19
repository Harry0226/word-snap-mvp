// NODE_PATH=<playwright node_modules> node tools/check_buddy_browser.js [webkit]
const { chromium, webkit, devices } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ios = process.argv.includes("webkit");
const base = process.env.WORD_SNAP_URL || "http://127.0.0.1:8788/";
const photos = process.env.BUDDY_SHOTS;

async function run() {
  const browser = ios ? await webkit.launch() : await chromium.launch({ channel: "chrome" });
  const errors = [];
  try {
    const ctx = await browser.newContext({ ...devices[ios ? "iPhone 13" : "Pixel 5"], deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.setDefaultTimeout(25000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("dialog", d => d.accept());
    const ev = fn => page.evaluate(fn);
    const read = () => ev(() => WordSnapInspector.getSnapshot().buddy);
    const click = key => page.locator('[data-b="' + key + '"]').click();
    const wait = fn => page.waitForFunction(fn);
    const open = async () => {
      await page.click("#buddyEntry");
      await wait(() => document.querySelector("#view-buddy").dataset.state === "ready");
    };
    async function shot(name) {
      assert(await ev(() => document.documentElement.scrollWidth <= innerWidth && buddyStudio.scrollWidth <= buddyStudio.clientWidth), name);
      if (photos) await page.screenshot({path:path.join(photos, name + ".png")});
    }
    async function pixels() {
      // Copy on the rendering frame before the WebGL drawing buffer is discarded.
      return ev(() => new Promise(resolve => {
        const canvas = buddyScene.querySelector("canvas");
        const image = document.createElement("canvas");
        image.width = image.height = 90;
        const c = image.getContext("2d");
        let attempts = 0;
        function sample() {
          c.clearRect(0,0,90,90);
          c.drawImage(canvas,0,0,90,90);
          const data = c.getImageData(0,0,90,90).data;
          let count = 0, hash = 0;
          for (let i=0; i<data.length; i+=4) {
            if (!data[i+3]) continue;
            count++;
            hash = (Math.imul(hash,31) + data[i+1]) | 0;
          }
          if (count > 1700 || ++attempts >= 120) resolve([count,hash]);
          else requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
      }));
    }
    await page.goto(base);
    await wait(() => !readBtn.disabled && navigator.serviceWorker.controller && offlineProgress.max > 1);
    assert(await ev(() => !window.THREE && !buddyScene.querySelector("canvas")));
    const once = async () => {
      await ev(async () => {
        els.practiceMode.value = "enToZhChoice";
        await startSession({wordIds:[getEligibleWords()[0].id]});
      });
      await wait(() => state.session?.timingReady);
      await ev(() => [...els.choices.children].find(b => b.dataset.choiceId === state.session.current.id).click());
      await wait(() => document.querySelector("#flowBuddy") && state.session === null);
    };
    await once();
    assert.equal((await read()).balance,1);
    assert.match(await page.textContent("#flowBuddy"), /\+1 金币/);
    await page.click("#flowFinish");
    await once();
    assert.equal((await read()).balance,1);
    await page.click("#flowBuddy");
    await wait(() => document.querySelector("#view-buddy").dataset.state === "ready");
    assert.equal((await read()).today,1);
    for (const [width,height] of [[390,844],[768,1024],[1280,800]]) {
      await page.setViewportSize({width,height});
      await page.waitForTimeout(550);
      const [nonblank,initial] = await pixels();
      assert(nonblank > 1700, "blank WebGL scene at width " + width);
      await page.waitForTimeout(350);
      assert.notEqual((await pixels())[1], initial,"animation");
      await shot("buddy-"+width);
      const box = await page.locator("#buddyScene canvas").boundingBox();
      await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
      await page.mouse.down();
      await page.mouse.move(box.x+box.width*.78,box.y+box.height*.52,{steps:8});
      await page.mouse.up();
      assert.equal(await page.locator('[data-b="turn"],[data-b^="series:"]').count(),0);
      await click("next");
      console.log(width, "canvas pixels", nonblank);
    }
    assert.equal(await page.locator(".b-friend").count(),9);
    for (let id=0; id<9; id++) {
      await click("preview:"+id);
      assert.equal((await read()).preview,id);
      assert((await pixels())[0] > 1700);
    }
    await click("next");
    assert.equal((await read()).preview,0);
    await click("choose");
    assert.match(await page.textContent("#buddyDialog"),/首次免费/);
    await click("unlock:0");
    await wait(()=>WordSnapInspector.getSnapshot().buddy.selected==="0");
    assert.equal((await read()).balance,1);
    await click("tab:friends");
    await click("preview:1");
    assert.match(await page.textContent("#buddyPanel"),/还差 299 金币/);
    assert.equal(await page.locator('[data-b="choose"]').count(),0);
    await click("train");
    // Simulate a returning student in the isolated Playwright profile.
    await ev(async () => {
      const record=(await getAll("meta")).find(m=>m.key==="companion:v1");
      record.value.coins=341;
      record.value.xp=260;
      await put("meta",record);
    });
    await open();
    await click("tab:friends");
    await click("preview:1");
    await click("choose");
    assert.match(await page.textContent("#buddyDialog"),/300 金币/);
    await shot("front-confirm");
    await page.click("#buddyDialog .b-cancel");
    assert.equal((await read()).balance,341);
    await click("choose");
    await click("unlock:1");
    await wait(()=>WordSnapInspector.getSnapshot().buddy.balance===41);
    assert.equal((await read()).selected,"1");
    assert.equal(await page.locator('.b-friend,[data-b="next"],[data-b="turn"]').count(),0);
    assert.equal(await page.locator('[data-b="tab:friends"]').count(),1);
    await wait(()=>WordSnapInspector.getSnapshot().buddy.motion==="idle");
    const scene = await page.locator("#buddyScene canvas").boundingBox();
    const touch = y => page.touchscreen.tap(scene.x+scene.width/2,scene.y+scene.height*y);
    await touch(.30);
    assert.equal((await read()).motion,"pat");
    await touch(.53);
    assert.equal((await read()).motion,"jump");
    await click("play:love");
    assert.equal((await read()).motion,"love");
    await page.waitForTimeout(800);
    await shot("front-love");
    await click("tab:dress");
    await click("try:night");
    await click("buy");
    assert.match(await page.textContent("#buddyDialog"),/还差/);
    await click("close");
    await click("try:jacket");
    assert.equal((await read()).outfit,"base");
    await click("buy");
    await click("purchase:jacket");
    await wait(()=>WordSnapInspector.getSnapshot().buddy.balance === 9);
    await click("tab:food");
    await click("food:apple");
    await click("feed:apple");
    await wait(()=>WordSnapInspector.getSnapshot().buddy.xp===272);
    assert.equal((await read()).motion,"eat");
    await click("name");
    await page.fill("#bAlias","风铃");
    await click("rename");
    await wait(()=>WordSnapInspector.getSnapshot().buddy.name==="风铃");
    await click("tab:home");
    await click("train");
    await page.click("#offlineEntry");
    const download = page.waitForEvent("download");
    await page.click("#backupSave");
    const file = fs.readFileSync(await (await download).path());
    const save = JSON.parse(file).data.meta.find(x=>x.key==="companion:v1").value;
    assert.equal(save.coins,1);
    assert.equal(save.who,1);
    assert.equal(save.outfits[1],"jacket");
    await ev(()=>remove("meta","companion:v1"));
    const restored = page.waitForEvent("domcontentloaded");
    await page.setInputFiles("#backupFile",{name:"test.json",mimeType:"application/json",buffer:file});
    await restored;
    await wait(()=>!readBtn.disabled);
    assert.equal((await read()).name,"风铃");
    assert.equal((await read()).outfit,"jacket");
    const other = await ctx.newPage();
    await other.goto(base);
    await other.waitForFunction(()=>!readBtn.disabled);
    await Promise.all([page,other].map(p => p.evaluate(async () => {
      WordSnapBuddy.reward("Duplicate", getDailyDateKey());
      // Wait for the queued read-write transaction before closing either tab.
      await new Promise((resolve, reject) => {
        const tx = state.db.transaction("meta");
        tx.objectStore("meta").get("companion:v1");
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
    })));
    await other.close();
    await ctx.setOffline(true);
    await page.reload();
    await wait(()=>!readBtn.disabled);
    await open();
    assert.equal((await read()).balance,2);
    assert.equal((await read()).xp,273);
    assert.equal((await read()).selected,"1");
    assert.equal((await read()).name,"风铃");
    assert.equal((await read()).outfit,"jacket");
    await click("train");
    await ev(async () => {
      els.practiceMode.value = "enToZhChoice";
      await startSession({wordIds:[getEligibleWords()[0].id]});
    });
    await wait(() => state.session?.timingReady);
    await ev(() => [...els.choices.children].find(b => b.dataset.choiceId !== state.session.current.id &&
      b.dataset.choiceEnglish !== normalizeEnglishWord(state.session.current.en)).click());
    await wait(() => WordSnapInspector.getSnapshot().buddy.balance === 0);
    await wait(() => state.session?.lastAnswerFeedback.includes("扣 2 金币"));
    assert.equal((await read()).penalties,2);
    assert.deepEqual(errors, []);
    console.log("Training, settlement, free choice, paid switch, wardrobe, food, backup restore, duplicate credit, offline reload and penalty passed.");
  } finally { await browser.close(); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
