// Build the small runtime IPA catalog from ipa-dict's en_UK dictionary.
// The generated file contains only terms used by the current built-in stages.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "../docs");
const source = process.env.IPA_DICT_PATH || "/tmp/ipa-dict-wordsnap/package/lib/en_UK.js";
if (!fs.existsSync(source)) {
  throw new Error(`找不到英式音标源文件：${source}。请设置 IPA_DICT_PATH。`);
}

function load(file, context) {
  vm.runInNewContext(fs.readFileSync(file, "utf8"), context, { filename: file });
}

function key(value) {
  return String(value || "").trim().toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ");
}

const manifestContext = { window: {} };
load(path.join(root, "word-data/builtin-manifest.js"), manifestContext);
const terms = new Set();
for (const [stage, entry] of Object.entries(manifestContext.window.WORD_SNAP_BUILTIN_MANIFEST.stages || {})) {
  const stageContext = { window: {} };
  load(path.join(root, entry.src.slice(2)), stageContext);
  for (const row of stageContext.window.WORD_SNAP_STAGE_LISTS?.[stage]?.words || []) {
    const term = key(row.en);
    if (term) terms.add(term);
  }
}

const sourceText = fs.readFileSync(source, "utf8");
const match = sourceText.match(/module\.exports\s*=\s*JSON\.parse\((.*?)\);/s);
if (!match) throw new Error("无法读取 ipa-dict en_UK 数据");
const dictionary = JSON.parse(JSON.parse(match[1]));
const catalog = {};
for (const term of [...terms].sort()) {
  const direct = dictionary[term]?.[0];
  const tokens = term.match(/[a-z]+(?:'[a-z]+)?/g) || [];
  const composed = tokens.length > 1 && tokens.every(token => dictionary[token]?.[0])
    ? tokens.map(token => dictionary[token][0].replace(/^\//, "").replace(/\/$/, "")).join(" ")
    : "";
  const phonetic = direct || (composed ? `/${composed}/` : "");
  if (phonetic) catalog[term] = phonetic;
}

const output = `// Generated from ipa-dict en_UK. See IPA_DICT_LICENSE.md.\nwindow.WORD_SNAP_IPA_CATALOG = ${JSON.stringify(catalog)};\n`;
fs.writeFileSync(path.join(root, "word-data/ipa-en-gb.js"), output);
console.log(`英式音标目录已生成：${Object.keys(catalog).length}/${terms.size} 个单词。`);
