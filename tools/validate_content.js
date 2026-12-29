// Validate the built-in vocabulary catalog, British pronunciation coverage and stage metadata.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "../docs");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const load = (file, context) => vm.runInNewContext(read(file), context, { filename: file });
const errors = [];
const warnings = [];
const fail = message => errors.push(message);
const warn = message => warnings.push(message);
const normalize = value => String(value || "").trim().toLowerCase().replace(/[’]/g, "'")
  .replace(/\s+(?:(?:n|v|adj|adv|prep|conj|pron|num|int)\.)?All Rights Reserved\..*$/i, "")
  .replace(/\s+copyright.*$/i, "")
  .replace(/\s+(?:n|v|adj|adv|prep|conj|pron|num|int)\.$/i, "")
  .replace(/\s*\([^)]*\)/g, " ")
  .replace(/\.{3,}/g, " ")
  .match(/[A-Za-z]+(?:[-'][A-Za-z]+)*/g)?.join(" ").toLowerCase() || "";
const fnv1a32 = value => {
  let hash = 0x811c9dc5;
  for (const byte of Buffer.from(value, "utf8")) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return hash >>> 0;
};
const djb2xor32 = value => {
  let hash = 5381;
  for (const byte of Buffer.from(value, "utf8")) hash = (Math.imul(hash, 33) ^ byte) >>> 0;
  return hash >>> 0;
};
const audioFile = term => `${fnv1a32(term).toString(16).padStart(8, "0")}${djb2xor32(term).toString(16).padStart(8, "0")}.mp3`;

const context = { window: {} };
load("word-data/builtin-manifest.js", context);
const manifest = context.window.WORD_SNAP_BUILTIN_MANIFEST;
const stageContext = { window: {} };
const allRows = [];
for (const [stage, entry] of Object.entries(manifest.stages || {})) {
  const relative = entry.src.replace(/^\.\//, "");
  load(relative, stageContext);
  const list = stageContext.window.WORD_SNAP_STAGE_LISTS?.[stage];
  if (!list || !Array.isArray(list.words)) {
    fail(`${stage}: stage file did not register a word list`);
    continue;
  }
  if (entry.count !== list.words.length) fail(`${stage}: manifest count ${entry.count} != rows ${list.words.length}`);
  const seen = new Set();
  for (const [index, row] of list.words.entries()) {
    const label = `${stage} row ${index + 1}`;
    if (!String(row.en || "").trim()) fail(`${label}: missing English term`);
    if (!String(row.zh || "").trim()) fail(`${label}: missing Chinese meaning`);
    if (row.unit !== undefined && row.unit !== null && (!Number.isInteger(Number(row.unit)) || Number(row.unit) < 0 || Number(row.unit) > 8)) {
      fail(`${label}: invalid unit ${row.unit}`);
    }
    const key = `${normalize(row.en)}\u0000${String(row.zh || "").trim()}`;
    if (seen.has(key)) warn(`${label}: exact duplicate ${row.en} / ${row.zh} (seed dedupe will collapse it)`);
    seen.add(key);
    allRows.push({ stage, row });
  }
}

const bookContext = { window: {} };
load("word-data/wordbook.js", bookContext);
load("word-data/ipa-en-gb.js", bookContext);
const wordbook = Array.isArray(bookContext.window.WORD_SNAP_WORDBOOK) ? bookContext.window.WORD_SNAP_WORDBOOK : [];
const ipaCatalog = bookContext.window.WORD_SNAP_IPA_CATALOG || {};
const ipaKey = value => String(value || "").trim().toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ");
const bookMap = new Map();
for (const entry of wordbook) {
  const key = normalize(entry.word);
  if (!key || !entry.definition) fail(`wordbook: missing word or definition near ${entry.word || "(blank)"}`);
  if (entry.phonetic && !/^\/.+\/$/.test(entry.phonetic) && !entry.phonetic.includes("/")) warn(`wordbook: unusual IPA ${entry.word}`);
  const sameWord = wordbook.filter(candidate => normalize(candidate.word) === key);
  if (sameWord.length > 1 && !sameWord.some(candidate => candidate.definition !== entry.definition)) {
    fail(`wordbook: exact duplicate word ${entry.word}`);
  }
  bookMap.set(key, entry);
}

const audioRoot = path.join(root, "audio/en-gb-v1");
const missingAudio = [];
const missingIpa = [];
const missingPos = [];
for (const { stage, row } of allRows) {
  const term = normalize(row.en);
  if (!term) continue;
  if (!fs.existsSync(path.join(audioRoot, audioFile(term)))) missingAudio.push(`${stage}: ${row.en}`);
  const book = bookMap.get(term);
  if (!book?.phonetic && !ipaCatalog[ipaKey(row.en)]) missingIpa.push(`${stage}: ${row.en}`);
  if (!String(row.pos || book?.pos || "").trim() && !String(book?.definition || row.zh || "").match(/(?:^|[;；,，])\s*(?:vt|vi|v|n|adj|adv|prep|pron|conj|num|int)\./i)) {
    missingPos.push(`${stage}: ${row.en}`);
  }
}
if (missingAudio.length) fail(`British audio missing for ${missingAudio.length} terms: ${missingAudio.slice(0, 8).join(", ")}`);
if (missingIpa.length) warn(`curated IPA missing for ${missingIpa.length} stage terms; UI shows a transparent fallback and audio remains available`);
if (missingPos.length) warn(`part of speech missing for ${missingPos.length} stage terms; UI infers it from the definition when possible`);

const configMatch = read("pronunciation-audio-config.js").match(/"termCount":\s*(\d+)/);
const audioFiles = fs.readdirSync(audioRoot).filter(file => /^[a-f0-9]{16}\.mp3$/.test(file));
const requiredAudioTerms = new Set(allRows.map(({ row }) => normalize(row.en)).filter(Boolean));
if (configMatch && Number(configMatch[1]) !== requiredAudioTerms.size) fail(`audio config termCount ${configMatch[1]} != active terms ${requiredAudioTerms.size}`);
if (!audioFiles.length) fail("no British pronunciation files found");

console.log(`内容校验：${Object.keys(manifest.stages || {}).length} 个阶段，${allRows.length} 条原始词条，${wordbook.length} 条释义，${audioFiles.length} 段英式发音。`);
if (warnings.length) console.warn(`警告 ${warnings.length} 条：${warnings.slice(0, 3).join("；")}${warnings.length > 3 ? "；…" : ""}`);
if (errors.length) {
  console.error(`失败 ${errors.length} 条：`);
  errors.slice(0, 30).forEach(error => console.error("- " + error));
  process.exitCode = 1;
} else {
  console.log("内容校验通过：释义、发音、阶段/单元字段和重复词检查均通过。" + (missingIpa.length ? " 未收录词条已列为警告。" : ""));
}
