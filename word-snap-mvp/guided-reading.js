(function initGuidedReading(global) {
  // A saved seed restores even a 3,500-word shuffle without storing the whole queue.
  function shuffled(words, seed) {
    return global.WordSnapUtils.shuffle(words, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    });
  }

  function create(ctx) {
    const { player, stageSelect, sectionSelect, filter, storageKey } = ctx;
    const dialog = document.getElementById("readerDialog");
    const ui = {};
    for (const el of document.querySelectorAll("#readBtn, #readSource, #readerDialog [id^=read]")) {
      ui[el.id.slice(4)] = el;
    }
    ui.Stage.replaceChildren(...Array.from(stageSelect.options, (o) => new Option(o.text, o.value)));
    const settings = [ui.Speed, ui.Times, ui.Gap];
    const listenBtn = document.getElementById("listenBtn");
    const listening = global.WordSnapListeningPlayer.create(player, onListening);
    for (const pack of global.WordSnapListeningPlayer.packs) ui.Voice.add(new Option(pack.label, pack.id));
    let bilingual = false, deadline = 0;
    const selections = new Map();
    let pool = [], queue = [], index = 0, seed = 0, round = 1;
    let random = false, hidden = false, ready = false, training = false, resumeSeek = false;
    let selection, sourceKey, timer, generation = 0;

    function keyFor(key, mode = bilingual) {
      return storageKey + (mode ? ":listen:" : ":") + key;
    }
    function read(key, mode) {
      try { return JSON.parse(localStorage.getItem(keyFor(key, mode))) || {}; }
      catch { return {}; }
    }
    function write(key, data) {
      try { localStorage.setItem(keyFor(key), JSON.stringify(data)); }
      catch { /* Storage can be unavailable in private browsing. */ }
    }
    function restoreSettings() {
      const prefs = read("prefs");
      for (const el of [...settings, ui.Voice]) {
        const fallback = el === ui.Gap ? (bilingual ? "1" : "auto") : el === ui.Voice ? "official" : "1";
        el.value = [...el.options].some(o => o.value === prefs[el.id]) ? prefs[el.id] : fallback;
      }
      ui.Loop.checked = prefs.loop === true;
      ui.Sleep.value = "0";
      deadline = 0;
      hidden = prefs.hidden === true;
    }

    function saveSettings() {
      const data = { hidden, loop: ui.Loop.checked, readVoice: ui.Voice.value };
      for (const el of settings) data[el.id] = el.value;
      write("prefs", data);
    }

    function mainKey() {
      return [stageSelect.value, sectionSelect.value, filter.value].join(":");
    }

    function updateEntry() {
      ready = true;
      ui.Btn.disabled = listenBtn.disabled = training;
      // The training page goes back to its default grade on reload. Only a new
      // explicit training selection should supersede the student's last book.
      for (const mode of [false, true]) {
        if (selections.has(mode)) continue;
        const saved = read("selection", mode);
        selections.set(mode, saved.filter === filter.value ? { ...saved, main: mainKey() } : {});
      }
      selection = selections.get(bilingual);
      if (selection.main !== mainKey() || ![...ui.Stage.options].some(o => o.value === selection.stage)) {
        selection = { main: mainKey(), stage: stageSelect.value, section: sectionSelect.value };
        selections.set(bilingual, selection);
      }
      if (!bilingual) ui.Source.textContent = ctx.stageLabel(selection.stage);
    }

    function setTrainingActive(active) {
      training = active;
      ui.Btn.disabled = listenBtn.disabled = !ready || active;
      if (active && dialog.open) close();
    }

    function positionKey() {
      return sourceKey + (ui.Wrong.checked ? ":wrong" : ":all") + (random ? ":random" : ":ordered");
    }

    function savePosition() {
      if (!queue.length) return;
      write(positionKey(), { id: queue[index].id, seed, done: dialog.dataset.state === "done" });
    }

    function icon(button, name, label) {
      button.title = label;
      button.setAttribute("aria-label", label);
      const img = button.querySelector("img");
      const path = "./assets/icons/" + name + ".svg";
      if (img.getAttribute("src") !== path) img.src = path;
    }

    function active() {
      return ["playing", "gap", "replay"].includes(dialog.dataset.state);
    }

    function display(state, message) {
      dialog.dataset.state = state;
      if (!active()) dialog.dataset.language = "";
      ui.Status.textContent = message;
      const word = queue[index];
      const done = state === "done";
      ui.Play.disabled = !word && state !== "loadFailed";
      ui.Prev.disabled = !index;
      ui.Next.disabled = index >= queue.length - 1;
      ui.Seek.disabled = queue.length < 2;
      ui.Start.disabled = ui.Replay.disabled = !word;
      ui.Seek.max = Math.max(1, queue.length);
      ui.Seek.value = index + 1;
      ui.Count.value = (word ? index + 1 : 0) + " / " + queue.length;
      ui.Seek.setAttribute("aria-valuetext", ui.Count.value);
      if (active()) icon(ui.Play, "pause", bilingual ? "暂停播放" : "暂停带读");
      else if (done) icon(ui.Play, "rotate-ccw", "再听一轮");
      else icon(ui.Play, "play", state === "loadFailed" ? "重试加载" : bilingual ? "开始播放" : index ? "继续带读" : "开始带读");
      ui.Word.textContent = word?.en || "";
      ui.Word.dataset.long = String((word?.en.length || 0) > 14);
      ui.Ipa.textContent = word ? ctx.bookEntry(word.en).phonetic : "";
      ui.Meaning.hidden = !word;
      ui.Definition.textContent = hidden ? "显示释义" : [word?.pos, word?.zh].filter(Boolean).join(" ");
      icon(ui.Meaning, hidden ? "eye-off" : "eye", hidden ? "显示释义" : "隐藏释义");
      ui.Meaning.dataset.hidden = String(hidden);
      dialog.dataset.order = random ? "random" : "ordered";
      dialog.dataset.wrong = String(ui.Wrong.checked);
      for (const button of [ui.Ordered, ui.Shuffle]) {
        const selected = (button === ui.Shuffle) === random;
        button.classList.toggle("active", selected);
        button.setAttribute("aria-pressed", String(selected));
        button.disabled = !word;
      }
    }

    function stop() {
      generation++;
      clearTimeout(timer);
      if (bilingual) listening.stop();
      else if (active()) player.stop();
    }

    function pause() {
      resumeSeek = false;
      if (!active()) return;
      stop();
      display("paused", "已暂停");
    }

    function buildQueue(restart = false) {
      stop();
      const words = ui.Wrong.checked ? pool.filter(ctx.isWrongWord) : pool;
      const saved = restart ? {} : read(positionKey());
      seed = saved.seed || Math.floor(Math.random() * 4294967295) + 1;
      queue = random ? shuffled(words, seed) : words;
      index = Math.max(0, queue.findIndex(word => word.id === saved.id));
      const done = saved.done && index === queue.length - 1;
      display(done ? "done" : "ready", done ? "本组播放完成" : index ? "接着上次听" : "英式发音");
      savePosition();
    }

    async function load() {
      stop();
      if (bilingual) listening.prime();
      resumeSeek = false;
      const token = generation;
      const stage = ui.Stage.value, section = ui.Section.value;
      sourceKey = [stage, section, filter.value].join(":");
      pool = queue = [];
      index = 0;
      ui.Wrong.disabled = true;
      ui.Wrong.checked = false;
      ui.WrongCount.textContent = "";
      ui.Notice.hidden = true;
      display("loading", "正在准备词库…");
      try {
        const result = await ctx.loadReaderWords(stage, filter.value, Number(section));
        if (token !== generation || !dialog.open) return;
        pool = result.words.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)
          || (a.order || Infinity) - (b.order || Infinity));
        selection = { main: mainKey(), stage, section, filter: filter.value };
        selections.set(bilingual, selection);
        write("selection", selection);
        write("section:" + stage + ":" + filter.value, { section });
        updateEntry();
        const mistakes = pool.filter(ctx.isWrongWord).length;
        ui.Wrong.disabled = !mistakes;
        ui.WrongCount.textContent = String(mistakes);
        const mode = read(sourceKey);
        ui.Wrong.checked = mistakes > 0 && mode.wrong === true;
        random = mode.random === true;
        ui.Notice.hidden = !result.skipped;
        ui.Notice.textContent = result.skipped + " 个自定义词暂无录音，已跳过";
        if (!pool.length) return display("empty", result.skipped ? "暂无匹配的英式录音" : "当前范围没有单词");
        buildQueue();
        if (bilingual) {
          if (dialog.dataset.state === "done") buildQueue(true);
          play();
        }
      } catch {
        if (token === generation && dialog.open) display("loadFailed", "词库加载失败，点播放重试");
      }
    }

    function selectStage(section) {
      ui.Section.hidden = !ctx.populateSections(ui.Section, ui.Stage.value, filter.value === "custom");
      if (section && [...ui.Section.options].some(o => o.value === section)) ui.Section.value = section;
      load();
    }

    function changeMode(shuffle) {
      const resume = bilingual && active();
      random = shuffle;
      write(sourceKey, { random, wrong: ui.Wrong.checked });
      buildQueue();
      if (resume) play();
    }

    function onListening(state, position, repeat) {
      if (!dialog.open || !bilingual || !queue[position]) return;
      index = position;
      const messages = {
        en: "英式发音", zh: "中文释义", gap: "词间停顿", paused: "已暂停", done: "本组播放完成",
        blocked: "点播放继续听", error: "播放失败，点播放重试",
        preparing: "正在准备普通话语音…",
        voice: "中文朗读不可用，请在系统语音设置中安装普通话语音后重试。",
        sleep: "定时播放已结束"
      };
      const playing = ["en", "zh", "gap", "preparing"].includes(state);
      if (state === "sleep" || state === "done") {
        ui.Sleep.value = "0";
        deadline = 0;
      }
      dialog.dataset.language = state === "en" || state === "zh" ? state : "";
      const progress = playing && Number(ui.Times.value) > 1 ? " · " + repeat + "/" + ui.Times.value : "";
      const remaining = playing && deadline ? " · 剩余 " + Math.max(1, Math.ceil((deadline - Date.now()) / 60000)) + " 分钟" : "";
      display(playing ? (state === "gap" ? "gap" : "playing") :
        state === "done" ? "done" : ["paused", "sleep"].includes(state) ? "paused" : "failed",
        (messages[state] || messages.error) + progress + remaining);
      if (state === "en" || !playing) savePosition();
    }

    async function play(once = false) {
      if (!dialog.open || !queue.length) return;
      stop();
      if (bilingual) {
        if (deadline && deadline <= Date.now()) {
          ui.Sleep.value = "0";
          deadline = 0;
        }
        if (!deadline && Number(ui.Sleep.value)) deadline = Date.now() + Number(ui.Sleep.value) * 60000;
        display(once ? "replay" : "playing", "正在准备播放…");
        savePosition();
        listening.start({ words: queue, index, once, speed: Number(ui.Speed.value),
          repeats: Number(ui.Times.value), gap: ui.Gap.value === "auto" ? 1200 : Math.max(180, Number(ui.Gap.value) * 1000),
          loop: ui.Loop.checked, voice: ui.Voice.value, deadline });
        return;
      }
      const token = generation;
      const word = queue[index];
      display(once ? "replay" : "playing", once ? "重听当前词" : "英式发音 · " + round + "/" + ui.Times.value);
      savePosition();
      const playback = player.playWord(word, Number(ui.Speed.value));
      if (!once) player.prefetch(queue.slice(index + 1, index + 3), 2);
      const result = await playback;
      if (token !== generation || !dialog.open) return;
      if (result.status !== "played") {
        player.stop();
        display("failed", result.status === "blocked" ? "点播放继续带读" : "录音加载失败，点播放重试");
        return;
      }
      if (once) return display("paused", "已暂停");
      const duration = player.audio.duration || 1;
      const seconds = ui.Gap.value === "auto" ? Math.min(5, Math.max(1.5, duration * 1.5 / Number(ui.Speed.value))) : Number(ui.Gap.value);
      if (seconds) display("gap", "轮到你读 · " + Number(seconds.toFixed(1)) + " 秒");
      timer = setTimeout(() => {
        if (token !== generation || !dialog.open) return;
        if (round < Number(ui.Times.value)) {
          round++;
          play();
        } else if (index + 1 < queue.length) {
          jump(index + 1, true);
        } else {
          display("done", "本组带读完成");
          savePosition();
        }
      }, seconds * 1000 || 180);
    }

    function jump(target, resume) {
      stop();
      index = Math.max(0, Math.min(queue.length - 1, target));
      round = 1;
      if (resume) play();
      else {
        display("ready", "英式发音");
        savePosition();
      }
    }

    function close() {
      stop();
      dialog.dataset.state = "closed";
      if (dialog.open) dialog.close();
      if (bilingual) {
        bilingual = false;
        updateEntry();
      }
    }

    function open(listen) {
      bilingual = listen;
      dialog.dataset.mode = listen ? "listen" : "guided";
      dialog.dataset.language = "";
      ui.Title.textContent = listen ? "磨耳朵" : "单词带读";
      ui.GapLabel.textContent = listen ? "词间停顿" : "跟读停顿";
      ui.Bilingual.hidden = !listen;
      document.querySelector("#readerTitle img").src = "./assets/icons/" + (listen ? "audio-lines" : "headphones") + ".svg";
      icon(ui.Close, "x", listen ? "停止并关闭" : "关闭带读");
      restoreSettings();
      updateEntry();
      ui.Stage.value = selection.stage;
      dialog.showModal();
      selectStage(selection.section);
    }
    ui.Btn.addEventListener("click", () => open(false));
    listenBtn.addEventListener("click", () => open(true));
    ui.Close.addEventListener("click", close);
    dialog.addEventListener("close", () => {
      if (!dialog.open && dialog.dataset.state !== "closed") close();
    });
    ui.Stage.addEventListener("change", () => {
      const stage = ui.Stage.value;
      const saved = read("section:" + stage + ":" + filter.value);
      selectStage(saved.section ?? ctx.readStudyOptions(stage)?.section);
    });
    ui.Section.addEventListener("change", load);
    ui.Ordered.addEventListener("click", () => changeMode(false));
    ui.Shuffle.addEventListener("click", () => changeMode(true));
    ui.Wrong.addEventListener("change", () => changeMode(random));
    ui.Meaning.addEventListener("click", () => {
      hidden = !hidden;
      saveSettings();
      display(dialog.dataset.state, ui.Status.textContent);
    });
    for (const el of [...settings, ui.Voice, ui.Loop, ui.Sleep]) el.addEventListener("change", () => {
      saveSettings();
      if (el === ui.Sleep) deadline = 0;
      if (bilingual && active()) play();
      else if (el === ui.Speed && active()) player.audio.playbackRate = Number(ui.Speed.value);
    });
    ui.Play.addEventListener("click", () => {
      if (active()) return pause();
      if (dialog.dataset.state === "loadFailed") return load();
      if (dialog.dataset.state === "done") buildQueue(true);
      jump(index, true);
    });
    ui.Start.addEventListener("click", () => jump(0, true));
    ui.Replay.addEventListener("click", () => active() ? play() : play(true));
    ui.Prev.addEventListener("click", () => jump(index - 1, active()));
    ui.Next.addEventListener("click", () => jump(index + 1, active()));
    ui.Seek.addEventListener("input", () => {
      resumeSeek = resumeSeek || active();
      jump(Number(ui.Seek.value) - 1, false);
    });
    ui.Seek.addEventListener("change", () => {
      if (resumeSeek) play();
      resumeSeek = false;
    });

    function snapshot() {
      return { state: dialog.dataset.state, stage: ui.Stage.value, section: ui.Section.value,
        mode: dialog.dataset.mode, language: dialog.dataset.language, voice: ui.Voice.value,
        loop: ui.Loop.checked, sleep: Number(ui.Sleep.value),
        order: dialog.dataset.order, wrongOnly: ui.Wrong.checked, current: queue[index]?.en || "",
        position: queue.length ? index + 1 : 0, total: queue.length, hidden,
        speed: Number(ui.Speed.value), repeats: Number(ui.Times.value), gap: ui.Gap.value };
    }
    return { updateEntry, setTrainingActive, pause, snapshot, backgroundActive: () => bilingual && dialog.open };
  }

  global.WordSnapReader = { create };
})(window);
