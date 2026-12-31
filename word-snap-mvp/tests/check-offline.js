const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");

execFileSync(process.execPath, ["../tools/build_offline.js", "--check"], { stdio: "inherit" });
const manifest = JSON.parse(fs.readFileSync("manifest.webmanifest"));
assert.equal(manifest.display, "standalone");
for (const field of ["start_url", "scope", "id"]) assert.equal(manifest[field], "./");
for (const icon of manifest.icons) {
  const bytes = fs.readFileSync(icon.src);
  assert.equal(bytes.toString("ascii", 1, 4), "PNG");
  assert.equal(bytes.readUInt32BE(16) + "x" + bytes.readUInt32BE(20), icon.sizes);
}
const ctx = { self: {}, window: {} };
vm.runInNewContext(fs.readFileSync("offline-build.js", "utf8"), ctx);
vm.runInNewContext(fs.readFileSync("word-data/builtin-manifest.js", "utf8"), ctx);
const { shell, packs, clips, delta } = ctx.self.OFFLINE_BUILD;
assert.equal(delta.strategy, "hash-reuse");
assert.equal(delta.audioShards, 16);
for (const { src } of Object.values(ctx.window.WORD_SNAP_BUILTIN_MANIFEST.stages)) assert(shell[src.slice(2)]);
for (const file of ["index.html", "app.js", "backup.js", "offline.js", "word-data/wordbook.js",
  "word-data/ipa-en-gb.js", "audio/unlock.mp3", "assets/teacher-approval.png", "manifest.webmanifest"]) assert(shell[file], file);
assert(!Object.keys(shell).some(file => /^(tests|functions|tools|api|downloads)\//.test(file)));
const apk = fs.readFileSync("downloads/word-snap.apk");
assert.equal(apk.readUInt32LE(0), 0x04034b50);
assert(apk.includes(Buffer.from("APK Sig Block 42")));
assert(apk.length < 25 * 1024 * 1024);
const html = fs.readFileSync("index.html", "utf8");
const manifestXml = fs.readFileSync("../android/AndroidManifest.xml", "utf8");
const androidVersion = manifestXml.match(/android:versionName="([^"]+)"/)[1];
const release = JSON.parse(fs.readFileSync("downloads/android-version.json", "utf8"));
assert.deepEqual(release, {
  versionCode: Number(manifestXml.match(/android:versionCode="(\d+)"/)[1]),
  versionName: androidVersion, size: apk.length,
  sha256: require("node:crypto").createHash("sha256").update(apk).digest("hex")
});
assert.equal(html.split(`href="./downloads/word-snap.apk?v=${androidVersion}" download="word-snap-${androidVersion}.apk"`).length, 3);
assert(fs.readFileSync("_headers", "utf8").includes(`filename="word-snap-${androidVersion}.apk"`));
// Verify that the in-app upgrade contains a trusted digest for every Bai recording.
const bai = require("../../tools/android_bai");
const packagedAsset = file => execFileSync("unzip", ["-p", "downloads/word-snap.apk", "assets/" + file],
  { maxBuffer: 4 * 1024 * 1024 });
const catalog = JSON.parse(fs.readFileSync("audio/bai-v1/catalog.json"));
assert.deepEqual(JSON.parse(packagedAsset("audio/bai-v1/catalog.json")), catalog);
assert.equal(packagedAsset("audio/bai-v1/checksums.json").toString(), bai.checksums(catalog));
for (const file of bai.sampleFiles(catalog)) assert(packagedAsset(file).equals(fs.readFileSync(file)));
assert.equal(release.versionCode >= 8, true);
assert(manifestXml.includes('package="cc.loc.teacherdai.wordsnap"'));
const characters=Object.keys(shell).filter(f=>f.startsWith("assets/islanders/") && f.endsWith(".png"));
assert.equal(characters.length,9);
for (const file of ["index.html", "app.js", "guided-reading.js", "guided-reading.css", "offline.js", "pronunciation-audio.js", "bai-voice.js",
  ...characters, "assets/islanders/outlines.js", "islanders.js",
  "buddy.js", "buddy.css", "buddy-scene.js", "offline.css", "learning-flow.js", "word-data/ipa-en-gb.js", "listening.js", "vendor/three-0.160.1.min.js", "vendor/three.LICENSE"]) {
  assert(shell[file], file);
  const packaged = execFileSync("unzip", ["-p", "downloads/word-snap.apk", "assets/" + file]);
  assert(packaged.equals(fs.readFileSync(file)), "Stale APK: " + file + ". Rebuild the signed Android release.");
}
const files = new Set();
for (const id of Object.keys(packs)) {
  const bytes = fs.readFileSync("offline-audio/" + id + ".bin");
  let offset = 4 + bytes.readUInt32BE(0);
  for (const [name, size] of Object.entries(JSON.parse(bytes.subarray(4, offset)))) {
    assert(name.startsWith(id) && !files.has(name));
    assert(fs.readFileSync("audio/en-gb-v1/" + name).equals(bytes.subarray(offset, offset + size)), name);
    files.add(name);
    offset += size;
  }
  assert.equal(offset, bytes.length);
}
assert.equal(files.size, clips);
assert.deepEqual(files, new Set(fs.readdirSync("audio/en-gb-v1").filter(file => file.endsWith(".mp3"))));
console.log("Offline shell, install icons and all packed MP3 bytes verified");
