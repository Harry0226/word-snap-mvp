const assert = require("node:assert/strict");
const fs = require("node:fs");

const html = fs.readFileSync("index.html", "utf8");
const app = fs.readFileSync("app.js", "utf8");
const guided = fs.readFileSync("guided-reading.js", "utf8");

assert.ok(html.includes('id="trainingVoiceField"'), "training voice selector should exist");
assert.ok(html.includes('id="trainingVoice"'), "training voice options should exist");
assert.ok(html.includes('<option value="bai">柏老师</option>'), "Bai voice should be selectable");
assert.ok(app.includes("function selectedTrainingVoice"), "training should read the shared voice wallet");
assert.ok(app.includes("function trainingAudioSource"), "training should resolve an audio source per voice");
assert.ok(app.includes("WordSnapBai?.readyEnglish"), "training should use English-only Bai coverage");
assert.ok(app.includes("guidedReader.openVoiceOffer?.()"), "locked Bai selection should open the existing offer dialog");
assert.ok(app.slice(app.indexOf("function nextWord"), app.indexOf("function hintForMode")).includes("trainingAudioSource"), "training prefetch should use the selected voice");
assert.ok(app.slice(app.indexOf("async function prepareTrainingPrompt"), app.indexOf("function startTimer")).includes("ensureTrainingVoiceCatalog"), "audio prompts should load the selected voice catalog");
assert.ok(guided.includes("async function openVoiceOffer"), "guided reader should expose the shared Bai offer");

console.log("training Bai voice integration checks passed");
