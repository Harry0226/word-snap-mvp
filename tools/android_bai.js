// The in-app updater in 1.6 only accepts APKs up to 25 MiB. Ship a signed
// digest index in the small APK and the exact same clips in the offline build.
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const android = path.join(root, "android");
const docs = path.join(root, "docs");
const voice = "audio/bai-v1";
const catalogFile = voice + "/catalog.json";
const preview = path.join(root, "output/android/bai-build.json");
const apk = path.join(root, "output/android/word-snap-bai.apk");

function hash(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function snapshot(shell) {
  const native = fs.readdirSync(android).filter(f => f.endsWith(".java") || f === "AndroidManifest.xml")
    .sort().map(f => [f, hash(fs.readFileSync(path.join(android, f)))]);
  return { shell: hash(JSON.stringify(shell)), native: hash(JSON.stringify(native)) };
}

function recordingPaths(catalog) {
  const clips = [];
  if (catalog.version !== 1 || !Number.isInteger(catalog.total)) throw new Error("Invalid Bai catalog");
  for (const lang of ["en", "zh"]) {
    const names = catalog[lang];
    if (!Array.isArray(names) || !names.length || new Set(names).size !== names.length)
      throw new Error("Missing or duplicate Bai clips: " + lang);
    for (const name of names) {
      if (!/^[0-9a-f]{16}$/.test(name)) throw new Error("Invalid Bai clip: " + name);
      clips.push(voice + "/" + lang + "/" + name + ".mp3");
    }
  }
  if (clips.length > catalog.total) throw new Error("Too many Bai clips");
  return clips;
}

function sampleFiles(catalog) {
  const ctx = { window: {} };
  for (const name of ["pronunciation-audio.js", "bai-voice.js"]) {
    require("node:vm").runInNewContext(fs.readFileSync(path.join(docs, name), "utf8"), ctx);
  }
  const keys = ctx.window.WordSnapBai.keys(catalog.sample);
  return ["en", "zh"].map(lang => voice + "/" + lang + "/" + keys[lang] + ".mp3");
}

function checksums(catalog) {
  const files = recordingPaths(catalog);
  if (files.length !== catalog.total) throw new Error("Bai catalog is incomplete");
  const hashes = {};
  for (const file of files) {
    const data = fs.readFileSync(path.join(docs, file));
    if (data.length < 800 || data.length > 256 * 1024) throw new Error("Invalid clip size: " + file);
    hashes[file.slice(voice.length + 1)] = hash(data);
  }
  const bytes = JSON.stringify(hashes);
  if (Buffer.byteLength(bytes) > 2 * 1024 * 1024) throw new Error("Native digest index too large");
  return bytes;
}

function stageRecordings(assets, bundled) {
  const bytes = fs.readFileSync(path.join(docs, catalogFile));
  const catalog = JSON.parse(bytes);
  const clips = bundled ? recordingPaths(catalog) : sampleFiles(catalog);
  for (const lang of ["en", "zh"]) fs.mkdirSync(path.join(assets, voice, lang), { recursive: true });
  for (const file of clips) fs.copyFileSync(path.join(docs, file), path.join(assets, file));
  fs.writeFileSync(path.join(assets, catalogFile), bytes);
  if (!bundled) fs.writeFileSync(path.join(assets, voice, "checksums.json"), checksums(catalog));
  console.log("柏老师语音包共 " + catalog.total + " 段，内置 " + clips.length + " 段");
}

function verifyApk(shell) {
  const readAsset = file => execFileSync("unzip", ["-p", apk, "assets/" + file], { maxBuffer: 32 * 1024 * 1024 });
  for (const [file, digest] of Object.entries(shell)) {
    if (hash(readAsset(file)) !== digest) throw new Error("Stale APK asset: " + file);
  }
  const catalog = JSON.parse(readAsset(catalogFile));
  const clips = recordingPaths(catalog);
  const live = new Set(recordingPaths(JSON.parse(fs.readFileSync(path.join(docs, catalogFile)))));
  // Stored MP3s are required by AssetManager.openFd in the background service.
  const entries = execFileSync("unzip", ["-Z", "-l", apk, "assets/" + voice + "/*/*.mp3"],
    { maxBuffer: 8 * 1024 * 1024, encoding: "utf8" }).split("\n");
  const stored = new Map();
  for (const row of entries) {
    const match = row.match(/\s(\d+)\s+stor\s+\S+\s+\S+\s+assets\/(.*\.mp3)$/);
    if (match) stored.set(match[2], Number(match[1]));
  }
  if (stored.size !== clips.length) throw new Error("APK MP3 directory differs from catalog");
  for (const file of clips) {
    if (!live.has(file) || !stored.get(file) || stored.get(file) !== fs.statSync(path.join(docs, file)).size)
      throw new Error("Missing or stale Bai clip: " + file);
  }
  // unzip -p follows ZIP entry order. Compare small batches to avoid loading the entire voice bank.
  for (const lang of ["en", "zh"]) for (const digit of "0123456789abcdef") {
    const prefix = voice + "/" + lang + "/" + digit;
    const batch = [...stored.keys()].filter(file => file.startsWith(prefix));
    if (!batch.length) continue;
    const bytes = readAsset(prefix + "*.mp3");
    let offset = 0;
    for (const file of batch) {
      const end = offset + stored.get(file);
      if (!bytes.subarray(offset, end).equals(fs.readFileSync(path.join(docs, file))))
        throw new Error("Bai recording differs from source: " + file);
      offset = end;
    }
    if (offset !== bytes.length) throw new Error("Unexpected recordings: " + prefix);
  }
  return { ...snapshot(shell), sha256: hash(fs.readFileSync(apk)),
    english: catalog.en.length, chinese: catalog.zh.length, total: catalog.total };
}

module.exports = { apk, preview, snapshot, stageRecordings, verifyApk, sampleFiles, checksums };
