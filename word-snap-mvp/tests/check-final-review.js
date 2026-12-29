const assert = require("assert");
const api = require("../final-review.js");

assert.strictEqual(api.TRACKS.junior.totalScore, 130);
assert.strictEqual(api.TRACKS.junior.days, 13);
assert.strictEqual(api.TRACKS.junior.dailyWords, 200);
assert.strictEqual(api.TRACKS.junior.accuracy, 88);
assert.strictEqual(api.TRACKS.senior.totalScore, 150);
assert.strictEqual(api.TRACKS.senior.days, 15);
assert.strictEqual(api.TRACKS.senior.dailyWords, 200);
assert.strictEqual(api.TRACKS.senior.accuracy, 85);
assert.strictEqual(api.accuracyPercent({words: 200, correct: 175}), 87.5);
assert.strictEqual(api.qualifies({words: 200, correct: 175}, "junior"), false);
assert.strictEqual(api.qualifies({words: 200, correct: 176}, "junior"), true);
assert.strictEqual(api.trackForStage("初三期末课内复习词汇"), "junior");
assert.strictEqual(api.trackForStage("高中3500刷词专栏"), "senior");
assert.strictEqual(api.trackForStage("高一课本单元词汇"), "senior");

const today = "2026-12-29";
let state = api.normalizeState({ examDate: "2027-01-20", activeTrack: "junior" }, Date.parse(`${today}T12:00:00`));
state = api.addActivity(state, "junior", 199, true, { date: today, stage: "初三课本单元词汇", now: Date.now() });
assert.strictEqual(api.qualifies(api.getDay(state, "junior", today), "junior"), false);
state = api.addActivity(state, "junior", 1, true, { date: today, stage: "初三课本单元词汇", now: Date.now() });
assert.strictEqual(api.qualifies(api.getDay(state, "junior", today), "junior"), true);
let activated = api.activateDay(state, "junior", today);
assert.strictEqual(activated.changed, true);
state = activated.state;
assert.strictEqual(api.totalPoints(state, "junior"), 10);
assert.strictEqual(api.activateDay(state, "junior", today).changed, false);

state = api.addActivity(state, "senior", 200, false, { date: today });
assert.strictEqual(api.qualifies(api.getDay(state, "senior", today), "senior"), false);
state = api.addActivity(state, "senior", 200, true, { date: "2026-12-30" });
assert.strictEqual(api.accuracyFor(api.getDay(state, "senior", "2026-12-30")), 100);
assert.strictEqual(api.countdown("2027-01-20", Date.parse("2026-12-29T00:00:00")), 22);

console.log("final review scoring, one-time check-in and countdown checks passed");
