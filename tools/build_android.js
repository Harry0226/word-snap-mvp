// JDK 17, Android 35 platform and build tools, ffmpeg with libopus.
const { execFileSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const bai = require("./android_bai");
const includeBai = process.argv.includes("--bai");
const publish = process.argv.includes("--publish-file");
if (publish && includeBai) throw new Error("The offline bundle exceeds the in-app update limit. Remove --publish-file.");

const root = path.resolve(__dirname, "..");
const docs = path.join(root, "docs");
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!sdk) throw new Error("Set ANDROID_HOME and put Android build-tools on PATH.");
const platform = path.join(sdk, "platforms/android-35/android.jar");
const buildTools = path.join(sdk, "build-tools/35.0.0");
const signing = process.env.WORD_SNAP_SIGNING_DIR || path.join(os.homedir(), ".local/share/word-snap-android");
const key = path.join(signing, "release.p12");
const password = path.join(signing, "release.pass");
const androidTool = cmd => ["aapt", "aapt2", "apksigner", "d8", "zipalign"].includes(cmd)
  ? path.join(buildTools, cmd) : cmd;
const run = (cmd, args, cwd = root) => execFileSync(androidTool(cmd), args, { cwd, stdio: "inherit" });
const mkdir = dir => fs.mkdirSync(dir, { recursive: true });
const fileHash = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

if (process.argv.includes("--init-key")) {
  if (fs.existsSync(key) || fs.existsSync(password)) throw new Error("Signing key already exists");
  fs.mkdirSync(signing, { recursive: true, mode: 0o700 });
  fs.writeFileSync(password, crypto.randomBytes(32).toString("hex"), { flag: "wx", mode: 0o600 });
  run("keytool", ["-genkeypair", "-keystore", key, "-storetype", "PKCS12", "-storepass:file", password,
    "-alias", "wordsnap", "-keyalg", "RSA", "-keysize", "3072", "-validity", "11000",
    "-dname", "CN=Word Snap, O=Teacher Dai"]);
  fs.chmodSync(key, 0o600);
}
if (!fs.existsSync(key) || !fs.existsSync(password)) throw new Error("Restore original signing files before building.");
run(process.execPath, ["tools/build_offline.js", "--check"]);
const ctx = { self: {} };
vm.runInNewContext(fs.readFileSync(path.join(docs, "offline-build.js"), "utf8"), ctx);
const { shell, clips } = ctx.self.OFFLINE_BUILD;
const work = fs.mkdtempSync(path.join(os.tmpdir(), "word-snap-apk-"));
const output = includeBai ? bai.apk : path.join(root, "output/android/word-snap.apk");
try {
  for (const file of [...Object.keys(shell), "vendor/ts-fsrs.LICENSE",
    "word-data/CONTEXT_SENTENCES_LICENSE.md", "word-data/LISTENING_BANK_LICENSE.md"]) {
    const dest = path.join(work, "assets", file);
    mkdir(path.dirname(dest));
    fs.copyFileSync(path.join(docs, file), dest);
  }
  bai.stageRecordings(path.join(work, "assets"), includeBai);
  const voice = "audio/en-gb-v1";
  const audio = fs.readdirSync(path.join(docs, voice)).filter(name => name.endsWith(".mp3"));
  if (audio.length !== clips) throw new Error("Incomplete pronunciation sources");
  mkdir(path.join(work, "assets", voice));
  const cache = path.join(root, "output/android/opus-24k");
  mkdir(cache);
  for (const name of audio) {
    const src = path.join(docs, voice, name);
    const encoded = path.join(cache, fileHash(src) + ".ogg");
    if (!fs.existsSync(encoded)) {
      const tmp = path.join(work, "clip.ogg");
      run("ffmpeg", ["-nostdin", "-loglevel", "error", "-i", src, "-map_metadata", "-1", "-c:a", "libopus",
        "-application", "voip", "-b:a", "24k", "-vbr", "constrained", "-frame_duration", "40", tmp]);
      fs.renameSync(tmp, encoded);
    }
    fs.copyFileSync(encoded, path.join(work, "assets", voice, name.replace(/\.mp3$/, ".ogg")));
  }
  mkdir(path.join(work, "res/drawable-nodpi"));
  fs.copyFileSync(path.join(docs, "assets/app-192.png"), path.join(work, "res/drawable-nodpi/app_icon.png"));
  run("aapt2", ["compile", "--dir", "res", "-o", "resources.zip"], work);
  run("aapt2", ["link", "-I", platform, "--manifest", path.join(root, "android/AndroidManifest.xml"),
    "-A", "assets", "-0", "mp3", "-o", "unsigned.apk", "resources.zip"], work);
  run("javac", ["--release", "8", "-encoding", "UTF-8", "-classpath", platform, "-d", "classes",
    ...fs.readdirSync(path.join(root, "android")).filter(f => f.endsWith(".java"))
      .map(f => path.join(root, "android", f))], work);
  run("jar", ["cf", "classes.jar", "-C", "classes", "."], work);
  run("d8", ["--release", "--min-api", "26", "--lib", platform, "--output", ".", "classes.jar"], work);
  run("zip", ["-q", "unsigned.apk", "classes.dex"], work);
  run("zipalign", ["-p", "4", "unsigned.apk", "aligned.apk"], work);
  run("apksigner", ["sign", "--ks", key, "--ks-pass", "file:" + password, "--v4-signing-enabled", "false",
    "--out", output, "aligned.apk"], work);
  run("apksigner", ["verify", "--verbose", "--print-certs", output]);
  const cert = execFileSync(androidTool("apksigner"), ["verify", "--print-certs", output], { encoding: "utf8" });
  if (!cert.includes("certificate SHA-256 digest: 79342eadcb6981cd313f20ce12fa7cf57c819ab8cc2cdb84b7ea6dc51786f0ab"))
    throw new Error("APK signer does not match the installed app");
  const app = execFileSync(androidTool("aapt"), ["dump", "badging", output], { encoding: "utf8" });
  if (!app.startsWith("package: name='cc.loc.teacherdai.wordsnap' ")) throw new Error("Wrong Android package");
  if (includeBai) {
    const snapshot = bai.verifyApk(shell);
    fs.writeFileSync(bai.preview, JSON.stringify(snapshot, null, 2) + "\n");
    console.log(output, snapshot.sha256);
  } else {
    if (fs.statSync(output).size > 25 * 1024 * 1024) throw new Error("APK exceeds the Pages file size limit");
    console.log(output, fileHash(output));
  }
  if (publish) {
    const manifest = fs.readFileSync(path.join(root, "android/AndroidManifest.xml"), "utf8");
    const release = {
      versionCode: Number(manifest.match(/android:versionCode="(\d+)"/)[1]),
      versionName: manifest.match(/android:versionName="([\d.]+)"/)[1],
      size: fs.statSync(output).size,
      sha256: fileHash(output)
    };
    const releaseFile = path.join(docs, "downloads/android-version.json");
    if (fs.existsSync(releaseFile) && release.versionCode <= JSON.parse(fs.readFileSync(releaseFile)).versionCode)
      throw new Error("Increment Android versionCode before publishing. Existing download left untouched.");
    mkdir(path.join(docs, "downloads"));
    fs.copyFileSync(output, path.join(docs, "downloads/word-snap.apk"));
    fs.writeFileSync(releaseFile, JSON.stringify(release, null, 2) + "\n");
  }
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
