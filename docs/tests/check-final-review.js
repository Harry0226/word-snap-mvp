const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const { prepareRotationBatch, completeRotationItem } = require("../rotation-queue");
const { planDailyTask, dateKey } = require("../daily-learning");

const app = fs.readFileSync("app.js", "utf8");
const html = fs.readFileSync("index.html", "utf8");
const context = {
  window: {},
  state: { words: [], records: new Map(), weakFilter: "today" },
  els: { weakSearch: { value: "" }, weakStage: { value: "" }, weakSort: { value: "recent" } },
  getDailyDateKey: dateKey
};
vm.createContext(context);
function load(file) {
  vm.runInContext(fs.readFileSync(file, "utf8"), context);
}
load("word-data/builtin-manifest.js");
for (const name of ["wordInSection", "filteredWeakWords", "mergeBackupRecord", "normalizeBuiltinWord", "slugWord"]) {
  const start = app.indexOf("function " + name + "(");
  assert(start !== -1);
  vm.runInContext(app.slice(start, app.indexOf("\n}", start) + 2), context);
}
const stages = context.window.WORD_SNAP_BUILTIN_MANIFEST.stages;
const counts = [
  [40, 46, 47, 52, 52, 55, 61, 57],
  [55, 56, 64, 56, 54, 50, 55, 62],
  [47, 47, 41, 35, 34, 26, 48, 28]
];
const lists = ["初一", "初二", "初三"].map((grade, index) => {
  const key = grade + "课本单元词汇";
  const entry = stages[key];
  load(entry.src);
  assert(html.includes(">" + grade + "期末课内复习词汇</option>"));
  const list = context.window.WORD_SNAP_STAGE_LISTS[key];
  const words = list.words.map((w, i) => context.normalizeBuiltinWord(w, i, list));
  assert.strictEqual(new Set(words.map((w) => w.id)).size, entry.count);
  assert.deepStrictEqual(Array.from(entry.unitCounts), counts[index]);
  counts[index].forEach((count, unit) => {
    const rows = words.map((w) => context.wordInSection(w, unit + 1)).filter(Boolean);
    assert.strictEqual(rows.length, count);
    assert(rows.every((w) => w.zh && w.contextSentence));
  });
  return words;
});
const fair = lists[2].find((w) => w.en === "fair");
assert.match(context.wordInSection(fair, 3).zh, /公平/);
assert.match(context.wordInSection(fair, 8).zh, /集市/);
assert.match(lists[2].find((w) => w.en === "organized").id, /-0001-organized$/);
assert.match(lists[1].find((w) => w.en === "mooncake").id, /-moon-cake$/);

const senior = stages["高一课本单元词汇"];
load(senior.src);
const textbook = context.window.WORD_SNAP_STAGE_LISTS["高一课本单元词汇"];
const words = textbook.words.map((word, i) => context.normalizeBuiltinWord(word, i, textbook));
assert.strictEqual(new Set(words.map((w) => w.id)).size, 569);
assert.deepStrictEqual(Array.from(senior.books), ["必修一", "必修二"]);
const unitCounts = [66, 66, 74, 68, 75, 76, 82, 62];
assert.deepStrictEqual(Array.from(senior.unitCounts), unitCounts);
const starts = ["potential", "nest", "on the rocks", "skip", "type", "soccer", "wedding", "devote oneself to"];
const ends = ["calligraphy", "response", "wine", "app", "pea", "diagram", "sleeve", "flash"];
unitCounts.forEach((count, i) => {
  const unit = words.filter((word) => context.wordInSection(word, i + 1));
  assert.strictEqual(unit.length, count);
  assert.strictEqual(unit[0].en, starts[i]);
  assert.strictEqual(unit.at(-1).en, ends[i]);
  assert(unit.every((word) => word.book === (i < 4 ? 1 : 2)));
});
for (const [book, count] of [[1, 274], [2, 295]]) {
  const selected = words.filter((word) => context.wordInSection(word, -book));
  assert.strictEqual(selected.length, count);
  const daily = planDailyTask(selected, new Map(), { ordered: true, limit: 100 });
  assert.deepStrictEqual(daily.wordIds, Array.from(selected.slice(0, 100), (w) => w.id));
}
assert.match(words.find((w) => w.en === "behaviour").id, /-0083-behaviour-ame-behavior$/);
assert.match(words.find((w) => w.en === "proposal").id, /-0222-proposal$/);
assert.match(words.find((w) => w.en === "pressure").id, /-0225-pressure$/);

const ids = ["first", "second", "third", "fourth"];
const ordered = { ordered: true };
let batch = prepareRotationBatch(null, ids, 3, ordered);
assert.deepStrictEqual(batch.batch, ids.slice(0, 3));
const interrupted = completeRotationItem(batch.state, "first");
batch = prepareRotationBatch(interrupted, ids, 2, ordered);
assert.deepStrictEqual(batch.batch, ["second", "third"]);
const tail = batch.batch.reduce(completeRotationItem, batch.state);
assert.deepStrictEqual(prepareRotationBatch(tail, ids, 3, ordered).batch, ["fourth"]);
const pool = ids.map((id, order) => ({ id, order })).reverse();
assert.deepStrictEqual(planDailyTask(pool, new Map(), { ordered: true, limit: 2 }).wordIds, ids.slice(0, 2));

const { state, els } = context;
state.words = lists[0].slice(0, 135);
for (const word of state.words) state.records.set(word.id, { wrong: 1, lastSeenAt: Date.now() });
assert.strictEqual(context.filteredWeakWords().length, 0, "last seen does not mean last wrong");
const record = state.records.get(state.words[0].id);
record.daily = { date: dateKey(), seen: 2, correct: 1, wrong: 1 };
record.lastWrongAt = Date.now() - 100;
assert.strictEqual(context.filteredWeakWords().length, 1);
const merged = context.mergeBackupRecord(record, { wrong: 0, lastSeenAt: 1 });
assert.strictEqual(merged.wrong, 1);
assert.strictEqual(context.mergeBackupRecord(merged, record).daily.wrong, 1);
state.weakFilter = "wrong";
assert.strictEqual(context.filteredWeakWords().length, 135);
els.weakSearch.value = "GREET";
assert.strictEqual(context.filteredWeakWords().length, 1);
els.weakStage.value = "初三课本单元词汇";
assert.strictEqual(context.filteredWeakWords().length, 0);
console.log("final review: textbook units, stable IDs, ordered queues and mistake history passed");
