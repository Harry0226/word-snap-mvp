const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const catalog = JSON.parse(fs.readFileSync("audio/bai-v1/catalog.json"));
const prefetched = [], spoken = [], played = [], states = [];
const context = vm.createContext({
  setTimeout, clearTimeout,
  fetch: async url => {
    if (url === "./audio/bai-v1/catalog.json") return { ok: true, json: async () => catalog };
    prefetched.push(url);
    return { ok: true };
  },
  SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
  speechSynthesis: {
    getVoices: () => [], cancel() {},
    speak(utt) { spoken.push(utt.text); utt.onend(); }
  }
});
context.window = context;
for (const file of ["pronunciation-audio.js", "bai-voice.js", "listening.js"]) {
  vm.runInContext(fs.readFileSync(file, "utf8"), context);
}
const Player = context.WordSnapListeningPlayer;
const [official, bai] = Player.packs;
assert.equal(official.id, "official");
assert.equal(bai.id, "bai");
assert.equal(bai.label, "柏老师");
  assert.equal(typeof context.WordSnapBai.readyEnglish, "function");
const sample = catalog.sample;
const options = { words: [sample], index: 0, repeats: 2, speed: 0.85, gap: 0, voice: "bai" };
const listeners = new Map();
const player = new context.WordSnapPronunciationAudio.PronunciationAudioPlayer({
  pause() {}, load() {},
  addEventListener(key, fn) { listeners.set(key, fn); },
  removeEventListener(key) { listeners.delete(key); },
  play() { played.push([this.src, this.playbackRate]); }
});
const { start, stop } = Player.create(player, state => states.push(state));
const complete = async (result = "ended") => {
  listeners.get(result)();
  await new Promise(resolve => setImmediate(resolve));
};
const nextPair = () => new Promise(resolve => setTimeout(resolve, 5));

(async () => {
  start(options);
  assert.deepEqual(states.splice(0), ["error"], "Playback must wait for the catalog");
  await context.WordSnapBai.refresh();
  assert(bai.ready(options.words));
  assert(context.WordSnapBai.readyEnglish(options.words));
  const en = bai.english(sample), zh = bai.chinese(sample);
  assert.match(en, /^\.\/audio\/bai-v1\/en\/[a-f0-9]{16}\.mp3$/);
  assert.match(zh, /^\.\/audio\/bai-v1\/zh\/[a-f0-9]{16}\.mp3$/);
  for (const file of [en, zh]) assert(fs.statSync(file).size > 900, file);
  start({ ...options, words: [sample, { ...sample, zh: "测试缺失的释义" }] });
  assert.deepEqual(states.splice(0), ["error"]);
  assert.deepEqual(played, []);

  start(options);
  for (let turn = 1; turn <= options.repeats; turn++) {
    await complete();
    await complete();
    await nextPair();
  }
  assert.deepEqual(states.splice(0), ["en", "zh", "gap", "en", "zh", "gap", "done"]);
  assert.deepEqual(played.splice(0), [[en, 0.85], [zh, 0.85], [en, 0.85], [zh, 0.85]]);
  assert.deepEqual(prefetched, [zh]);
  player.prefetch([sample], 1, bai.english);
  assert.deepEqual(prefetched, [zh, en]);

  start(options);
  await complete();
  await complete("error");
  assert.deepEqual(states.splice(0), ["en", "zh", "error"]);
  start(options);
  await complete();
  stop();
  await nextPair();
  assert.deepEqual(states.splice(0), ["en", "zh"]);
  assert.equal(listeners.size, 0);
  assert.deepEqual(spoken, [], "Bai playback must never use a device voice, including on error");

  start({ ...options, voice: "official", once: true });
  await complete();
  assert.deepEqual(states.splice(0), ["en", "zh", "paused"]);
  assert.deepEqual(spoken, [official.chinese(sample)]);
  assert.match(played.at(-1)[0], /audio\/en-gb-v1\/[a-f0-9]{16}\.mp3$/);

  let request;
  context.WordSnapAndroid = {};
  context.WordSnapListening = { start(data) { request = JSON.parse(data); }, stop() {} };
  const android = Player.create(player, state => states.push(state));
  android.start(options);
  assert.equal(request.voice, "bai");
  assert.deepEqual(request.words, [[en, zh, sample.en]]);
  const oldToken = request.token;
  android.start({ ...options, voice: "official" });
  context.wordSnapListeningEvent(oldToken, "zh");
  assert.deepEqual(states, [], "Ignore stale events from a previous Android queue");
  assert.match(request.words[0][0], /audio\/en-gb-v1\/[a-f0-9]{16}\.ogg$/);
  assert.equal(request.words[0][1], official.chinese(sample));
  android.stop();
  console.log("Bai bilingual playback, retries, cancellation and Android queue checks passed");
})().catch(error => { console.error(error); process.exitCode = 1; });
