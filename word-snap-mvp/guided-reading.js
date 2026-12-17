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
    let pool = [], queue = [], index = 0, seed = 0, round = 1;
    let random = false, hidden = false, ready = false, training = false, resumeSeek = false;
    let selection, sourceKey, timer, generation = 0;

    function read(key) {
      try { return JSON.parse(localStorage.getItem(storageKey + ":" + key)) || {}; }
      catch { return {}; }
    }
    function write(key, data) {
      try { localStorage.setItem(storageKey + ":" + key, JSON.stringify(data)); }
      catch { /* Storage can be unavailable in private browsing. */ }
    }
    const prefs = read("prefs");
    for (const el of settings) {
      if ([...el.options].some(o => o.value === prefs[el.id])) el.value = prefs[el.id];
    }
    hidden = prefs.hidden === true;

    function saveSettings() {
      const data = { hidden };
      for (const el of settings) data[el.id] = el.value;
      write("prefs", data);
    }

    function mainKey() {
      return [stageSelect.value, sectionSelect.value, filter.value].join(":");
    }

    function updateEntry() {
      ready = true;
      ui.Btn.disabled = training;
      // The training page goes back to its default grade on reload. Only a new
      // explicit training selection should supersede the student's last book.
      if (!selection) {
        const saved = read("selection");
        selection = saved.filter === filter.value ? { ...saved, main: mainKey() } : {};
      }
      if (selection.main !== mainKey() || ![...ui.Stage.options].some(o => o.value === selection.stage)) {
        selection = { main: mainKey(), stage: stageSelect.value, section: sectionSelect.value };
      }
      ui.Source.textContent = ctx.stageLabel(selection.stage);
    }

    function setTrainingActive(active) {
      training = active;
      ui.Btn.disabled = !ready || active;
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
      if (active()) icon(ui.Play, "pause", "暂停带读");
      else if (done) icon(ui.Play, "rotate-ccw", "再听一轮");
      else icon(ui.Play, "play", state === "loadFailed" ? "重试加载" : index ? "继续带读" : "开始带读");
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
      if (active()) player.stop();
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
      display(done ? "done" : "ready", done ? "本组带读完成" : index ? "接着上次听" : "英式发音");
      savePosition();
    }

    async function load() {
      stop();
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
      random = shuffle;
      write(sourceKey, { random, wrong: ui.Wrong.checked });
      buildQueue();
    }

    async function play(once = false) {
      if (!dialog.open || !queue.length) return;
      stop();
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
    }

    ui.Btn.addEventListener("click", () => {
      updateEntry();
      ui.Stage.value = selection.stage;
      dialog.showModal();
      selectStage(selection.section);
    });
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
    for (const el of settings) el.addEventListener("change", () => {
      saveSettings();
      if (el === ui.Speed && active()) player.audio.playbackRate = Number(ui.Speed.value);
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
        order: dialog.dataset.order, wrongOnly: ui.Wrong.checked, current: queue[index]?.en || "",
        position: queue.length ? index + 1 : 0, total: queue.length, hidden,
        speed: Number(ui.Speed.value), repeats: Number(ui.Times.value), gap: ui.Gap.value };
    }
    return { updateEntry, setTrainingActive, pause, snapshot };
  }

  global.WordSnapReader = { create };
})(window);
