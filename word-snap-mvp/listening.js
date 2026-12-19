(function initListening(root) {
  // New packs supply their own recordings and, optionally, different spoken glosses.
  const packs = [{
    id: "official", label: "官方",
    english: word => root.WordSnapPronunciationAudio.sourceForWord(word),
    chinese: word => String(word.zh || "").replace(/[,，;；、/]+/g, "，").trim()
  }];

  function create(player, report) {
    const native = root.WordSnapListening;
    const synth = root.speechSynthesis;
    let id = 0, running = false, speech, timer, watchdog, sleep;
    let session, current, turn;

    function stop() {
      id++;
      clearTimeout(timer);
      clearTimeout(watchdog);
      clearTimeout(sleep);
      if (running) {
        if (native) native.stop();
        else {
          player.stop();
          if (speech) synth.cancel();
        }
      }
      running = false;
      speech = null;
    }

    function event(token, state, index = current, round = turn) {
      if (token !== id || !running) return;
      current = index;
      turn = round;
      if (!["en", "zh", "gap", "preparing"].includes(state)) stop();
      report(state, index, round);
    }

    function speak(token, text) {
      if (!synth || !root.SpeechSynthesisUtterance || !text) return event(token, "voice");
      const utt = new SpeechSynthesisUtterance(text);
      const choices = synth.getVoices().filter(v => /^(zh[-_](cn|hans|sg)|cmn)/i.test(v.lang));
      const voice = choices.find(v => v.localService) || choices[0];
      if (voice) utt.voice = voice;
      utt.lang = voice?.lang || "zh-CN";
      utt.rate = session.speed;
      speech = utt;
      utt.onend = () => {
        if (token !== id || utt !== speech) return;
        clearTimeout(watchdog);
        speech = null;
        if (session.once) return event(token, "paused");
        event(token, "gap");
        timer = setTimeout(() => {
          if (token !== id) return;
          if (turn < session.repeats) turn++;
          else {
            turn = 1;
            if (current + 1 < session.words.length) current++;
            else if (session.loop) current = 0;
            else return event(token, "done");
          }
          playPair(token);
        }, session.gap);
      };
      utt.onerror = e => event(token, e.error === "not-allowed" ? "blocked" : "voice");
      watchdog = setTimeout(() => event(token, "voice"), Math.max(12000, text.length * 800));
      try { synth.speak(utt); } catch { event(token, "voice"); }
    }

    async function playPair(token) {
      if (token !== id) return;
      if (session.deadline && Date.now() >= session.deadline) return event(token, "sleep");
      event(token, "en");
      const { words, pack, speed } = session;
      const word = words[current];
      const playback = player.playWord(word, speed, pack.english(word));
      player.prefetch(words.slice(current + 1, current + 3), 2);
      const result = await playback;
      if (token !== id) return;
      if (result.status !== "played") return event(token, result.status === "blocked" ? "blocked" : "error");
      event(token, "zh");
      speak(token, pack.chinese(word));
    }

    if (native) root.wordSnapListeningEvent = event;

    function start(options) {
      stop();
      const token = id;
      const pack = packs.find(p => p.id === options.voice) || packs[0];
      session = { ...options, pack };
      current = options.index;
      turn = 1;
      running = true;
      if (native) {
        const rows = options.words.map(w => [pack.english(w), pack.chinese(w), w.en]);
        try {
          native.start(JSON.stringify({ ...options, words: rows, token }));
        } catch { event(token, "error"); }
        return;
      }
      if (session.deadline) sleep = setTimeout(() => event(token, "sleep"), Math.max(0, session.deadline - Date.now()));
      playPair(token);
    }

    function prime() {
      if (!native) {
        synth?.getVoices();
        player.prime();
      }
    }
    return { start, stop, prime };
  }
  root.WordSnapListeningPlayer = { packs, create };
})(window);
