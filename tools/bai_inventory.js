const fs = require("node:fs"),
  path = require("node:path");
const root = path.resolve(__dirname, "..");
global.window = global;
require("../docs/pronunciation-audio.js");
require("../docs/bai-voice.js");
require("../docs/word-data/builtin-manifest.js");
const index = WORD_SNAP_BUILTIN_MANIFEST.stages;
const dictionary = new Map(),
  pairs = [],
  stages = {};
function sayEn(term) {
  const text = WordSnapPronunciationAudio.normalizeAudioTerm(term);
  return text
    .replace(/\bsb's\b/g, "somebody's")
    .replace(/\bsb\b/g, "somebody")
    .replace(/\bsth\b/g, "something");
}
function entry(w, stage, section) {
  const ids = WordSnapBai.keys(w);
  const raw = { en: sayEn(w.en), zh: WordSnapBai.gloss(w.zh) };
  const pair = { stage, section, en: w.en, zh: w.zh, keys: ids };
  for (const lang of ["en", "zh"]) {
    const id = ids[lang],
      text = raw[lang];
    if (!id || !text) throw Error(JSON.stringify(pair));
    const key = lang + "/" + id;
    if (dictionary.has(key) && dictionary.get(key).text !== text) throw Error("collision: " + key);
    if (!dictionary.has(key)) dictionary.set(key, { lang, id, text, stage, section });
  }
  pairs.push(pair);
}
for (const [stage, spec] of Object.entries(index)) {
  require(path.join(root, "docs", spec.src));
  stages[stage] = WORD_SNAP_STAGE_LISTS[stage].words;
}
const names = Object.keys(stages),
  junior = names.find((n) => n.startsWith("初三"));
const unit8 = stages[junior]
  .filter((w) => w.unit === 8 || w.unitSenses?.[8])
  .map((w) => ({ ...w, ...w.unitSenses?.[8] }));
unit8.sort((a, b) => (a.en === "classic" ? -1 : b.en === "classic" ? 1 : 0));
for (const w of unit8) entry(w, junior, 8);
const first = pairs.splice(0);
for (const stage of [junior, ...names.filter((n) => n !== junior)]) {
  for (const w of stages[stage]) {
    entry(w, stage, w.unit || 0);
    for (const [u, sense] of Object.entries(w.unitSenses || {}))
      if (sense.zh !== w.zh) entry({ ...w, ...sense }, stage, +u);
  }
}
const clips = Array.from(dictionary.values());
const dir = path.join(root, "output/bai");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "inventory.json"), JSON.stringify({ clips, pairs, first }));
console.log({
  rows: Object.values(stages).flat().length,
  withSenses: pairs.length,
  en: clips.filter((c) => c.lang === "en").length,
  zh: clips.filter((c) => c.lang === "zh").length,
  clips: clips.length,
  first: first.length,
});
