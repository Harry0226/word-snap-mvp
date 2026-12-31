const assert = require("node:assert/strict");
const fs = require("node:fs");

const index = fs.readFileSync("index.html", "utf8");
const app = fs.readFileSync("app.js", "utf8");
const flow = fs.readFileSync("learning-flow.js", "utf8");
const storage = fs.readFileSync("storage.js", "utf8");
const offline = fs.readFileSync("../tools/build_offline.js", "utf8");

assert(!index.includes('src="./word-data/wordbook.js'), "wordbook must not block initial paint");
assert(!index.includes('src="./word-data/listening-bank.js'), "listening bank must not block initial paint");
assert(flow.includes("ensureLearningAssets"), "learning assets should load on demand");
assert(flow.includes("const loader = window.WordSnapAssetLoader?.loadScriptWithRetry") && flow.includes("loader(WORD_BOOK_ASSET)"), "wordbook should use the retrying loader");
assert(flow.includes("await ensureStageLoaded(stage)"), "wordbook should load the selected stage first");
assert(flow.includes("getWordbookSearchIndex"), "wordbook search should reuse an in-memory index");
assert(storage.includes("function readStores"), "storage should batch readonly store reads");
assert(app.includes('storage.readStores(state.db, ["words", "records", "meta", "quizWrongAnswers"])'), "startup should batch IndexedDB reads");
assert(app.includes("id=\"stageRetryBtn\"" ) || index.includes('id="stageRetryBtn"'), "stage loading should offer a retry action");
assert(app.includes("async function retryStageLoad"), "stage retry action should be wired");
assert(offline.includes('"word-data/wordbook.js", "word-data/listening-bank.js"'), "offline builds should retain lazy assets");

console.log("search index, IndexedDB batching, retry and lazy-load checks passed");
