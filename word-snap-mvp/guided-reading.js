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
    const bai = global.WordSnapListeningPlayer.packs.find(pack => pack.id === "bai");
    const wallet = global.WordSnapBuddy;
    const fetchOnDemand = global.WordSnapAndroid?.baiBundled?.() === false;
    let voice = "official", available = false, sampleToken = 0;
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
      for (const el of settings) {
        const fallback = el === ui.Gap ? (bilingual ? "1" : "auto") : "1";
        el.value = [...el.options].some(o => o.value === prefs[el.id]) ? prefs[el.id] : fallback;
      }
      ui.Loop.checked = prefs.loop === true;
      ui.Sleep.value = "0";
      deadline = 0;
      hidden = prefs.hidden === true;
    }

    function saveSettings() {
      const data = { hidden, loop: ui.Loop.checked };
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

    function englishLabel() {
      return voice === "bai" ? "柏老师 · 英文" : "英式发音";
    }

    // Voice ownership and selection share one wallet across the two modes.
    // A pack is sold only when both languages cover the entire group, even in wrong-only mode.
    function packReady() {
      return !!(pool.length && ui.Notice.hidden && bai?.ready(pool));
    }

    function syncVoice() {
      const { selected, owned, price } = wallet.voiceState();
      voice = owned ? selected : "official";
      available = packReady();
      ui.Voice.value = voice;
      ui.Voice.disabled = ui.Offer.disabled = false;
      dialog.dataset.voice = voice;
      dialog.dataset.baiOwned = String(owned);
      dialog.dataset.baiReady = String(available);
      ui.OfferLabel.textContent = !owned ? "试听柏老师 · " + price + " 金币兑换" :
        available ? "试听柏老师 · 已兑换" : "查看柏老师录制进度";
    }

    function renderOffer() {
      const { owned, balance, price } = wallet.voiceState();
      const progress = global.WordSnapBai?.progress();
      const sample = global.WordSnapBai?.sample();
      const haveAudio = !!(sample && bai?.ready([sample]));
      ui.Sample.disabled = !haveAudio;
      ui.SampleLabel.textContent = haveAudio ? "免费试听 · " + sample.en + "\n" + sample.zh : "暂无试听录音";
      const scope = progress?.scope ? "已开放 " + progress.scope + "。" : "";
      const details = progress?.total && !progress.complete ? "录制进度 " + progress.done + " / " + progress.total + " 条。" : "";
      if (progress?.cachedOnly) {
        ui.Availability.textContent = "离线模式，仅可播放已缓存录音。" + (available ? "本组已缓存。" : "本组尚未完整缓存。");
      } else if (!progress?.total) {
        ui.Availability.textContent = "暂时无法读取录音目录，请联网后重试。";
      } else {
        ui.Availability.textContent = (available ? (progress.complete ? "本组中英录音已齐。" : "本组已开放，其余录音制作中。") :
          "本组中英录音未齐，暂不可用。" + scope) + details;
      }
      if (fetchOnDemand && available) ui.Availability.textContent = "首次播放需联网。录音会保存在本机，听过的词可离线播放。";
      ui.Wallet.textContent = owned ? "已兑换，无需再次支付" : "余额 " + balance + " 金币" +
        (balance < price ? "，还差 " + (price - balance) + " 金币" : "，兑换后剩余 " + (balance - price) + " 金币");
      ui.Redeem.textContent = owned ? "使用柏老师" : "确认兑换 · " + price + " 金币";
      ui.Redeem.disabled = !available || (!owned && balance < price);
    }

    async function showOffer() {
      pause();
      ui.Voice.value = voice;
      ui.Redeem.disabled = ui.Sample.disabled = true;
      ui.Redeem.textContent = "正在检查…";
      ui.Wallet.textContent = "";
      ui.SampleLabel.textContent = "免费试听";
      ui.Availability.textContent = "正在检查录音和余额…";
      ui.PackDialog.showModal();
      const token = ++sampleToken;
      try {
        await Promise.all([global.WordSnapBai.refresh(), wallet.refreshVoice()]);
        if (!ui.PackDialog.open || token !== sampleToken) return;
        syncVoice();
        if (queue.length && voice === "bai") display("ready", englishLabel());
        renderOffer();
      } catch {
        if (token !== sampleToken) return;
        ui.Availability.textContent = "暂时无法检查录音和余额，请稍后再试。";
        ui.Redeem.textContent = "暂不可兑换";
      }
    }

    function stopSample() {
      sampleToken++;
      if (ui.PackDialog.dataset.playing === "true") player.stop();
      ui.PackDialog.dataset.playing = "false";
    }

    async function preview() {
      const sample = global.WordSnapBai?.sample();
      if (!sample || !bai?.ready([sample]) || !ui.PackDialog.open) return;
      const token = ++sampleToken;
      ui.PackDialog.dataset.playing = "true";
      ui.Sample.disabled = true;
      ui.Redeem.disabled = true;
      for (const src of [bai.english(sample), bai.chinese(sample)]) {
        const result = await player.playWord(sample, 1, src || "");
        if (token !== sampleToken || !ui.PackDialog.open) return;
        if (result.status !== "played") {
          ui.Availability.textContent = "试听加载失败，请检查网络后重试。";
          ui.PackDialog.dataset.playing = "false";
          ui.Sample.disabled = false;
          return;
        }
      }
      ui.PackDialog.dataset.playing = "false";
      renderOffer();
    }

    async function chooseVoice(id, confirm = false) {
      if (id === "bai" && (!packReady() || !wallet.voiceState().owned) && !confirm) return showOffer();
      if (confirm && (!ui.PackDialog.open || !packReady())) return;
      const resume = active() || confirm;
      pause();
      stopSample();
      const token = generation, offer = sampleToken, group = pool;
      ui.Redeem.disabled = ui.Sample.disabled = true;
      ui.Voice.value = voice;
      try {
        if (confirm && !wallet.voiceState().owned) {
          ui.Redeem.textContent = "正在检查…";
          await global.WordSnapBai.refresh();
          if (!ui.PackDialog.open || offer !== sampleToken || token !== generation) return;
          if (!packReady()) {
            syncVoice();
            return renderOffer();
          }
          // The small upgrade APK has a local catalog, even without connectivity.
          // Prove a playable, non-demo pair is available before spending coins.
          if (fetchOnDemand) {
            const sample = global.WordSnapBai.sample();
            const word = [queue[index], ...group].find(w => w && bai.english(w) !== bai.english(sample)) || group[0];
            const ready = await Promise.all([bai.english(word), bai.chinese(word)].map(async src => {
              const response = await fetch(src, { signal: global.AbortSignal?.timeout?.(20000) });
              return response.ok && (await response.arrayBuffer()).byteLength > 800;
            })).then(ok => ok.every(Boolean), () => false);
            if (!ui.PackDialog.open || offer !== sampleToken || token !== generation || group !== pool) return;
            if (!ready) {
              renderOffer();
              ui.Availability.textContent = "录音加载失败，未扣金币。请联网后重试。";
              return;
            }
          }
        }
        ui.Voice.disabled = ui.Offer.disabled = true;
        const result = await wallet.selectVoice(id, confirm, pool);
        if (group !== pool || !dialog.open) return;
        syncVoice();
        if (token !== generation || (confirm && !ui.PackDialog.open)) return;
        if (result.selected !== id) return renderOffer();
        if (ui.PackDialog.open) ui.PackDialog.close();
        if (resume) play();
        else if (queue.length) display("ready", englishLabel());
      } catch {
        if (group !== pool || !dialog.open) return;
        syncVoice();
        if (ui.PackDialog.open) {
          renderOffer();
          ui.Availability.textContent = "兑换未保存，请重试。";
        } else display("failed", "语音包选择未保存，请重试");
      }
    }

    function display(state, message) {
      dialog.dataset.state = state;
      if (!active()) dialog.dataset.language = "";
      ui.Status.textContent = message;
      const word = queue[index];
      const done = state === "done";
      const unavailable = word && voice === "bai" && !available;
      if (unavailable) ui.Status.textContent = "本组柏老师录音未齐，请切换官方版或换组";
      ui.Play.disabled = unavailable || (!word && state !== "loadFailed");
      ui.Prev.disabled = !index;
      ui.Next.disabled = index >= queue.length - 1;
      ui.Seek.disabled = queue.length < 2;
      ui.Start.disabled = ui.Replay.disabled = !word || unavailable;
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
      if (ui.PackDialog.dataset.playing === "true") {
        stopSample();
        renderOffer();
      }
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
      display(done ? "done" : "ready", done ? "本组播放完成" : index ? "接着上次听" : englishLabel());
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
      ui.Offer.disabled = ui.Voice.disabled = true;
      index = 0;
      ui.Wrong.disabled = true;
      ui.Wrong.checked = false;
      ui.WrongCount.textContent = "";
      ui.Notice.hidden = true;
      display("loading", "正在准备词库…");
      try {
        const catalog = global.WordSnapBai?.refresh();
        const [result] = await Promise.all([ctx.loadReaderWords(stage, filter.value, Number(section)),
          wallet.refreshVoice().catch(() => null)]);
        if (wallet.voiceState().selected === "bai") await catalog;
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
        syncVoice();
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
        en: englishLabel(), zh: "中文释义", gap: "词间停顿", paused: "已暂停", done: "本组播放完成",
        blocked: "点播放继续听", error: voice === "bai" ? "录音加载失败，请联网重试" : "播放失败，点播放重试",
        preparing: voice === "bai" ? "正在加载柏老师录音…" : "正在准备普通话语音…",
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
      if (!dialog.open || !queue.length || ui.PackDialog.open) return;
      stop();
      if (voice === "bai" && (!wallet.voiceState().owned || !available || !bai.ready([queue[index]]))) {
        return display("failed", "录音暂不可用，请切换官方版或换组");
      }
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
          loop: ui.Loop.checked, voice, deadline });
        return;
      }
      const token = generation;
      const word = queue[index];
      const recorded = voice === "bai";
      dialog.dataset.language = recorded ? "en" : "";
      display(once ? "replay" : "playing", once ? "重听当前词" : englishLabel() + " · " + round + "/" + ui.Times.value);
      savePosition();
      const playback = player.playWord(word, Number(ui.Speed.value), recorded ? bai.english(word) : undefined);
      if (!once) player.prefetch(queue.slice(index + 1, index + 3), 2, recorded ? bai.english : undefined);
      if (recorded) player.prefetch(queue.slice(index, index + (once ? 1 : 2)), 2, bai.chinese);
      let result = await playback;
      if (token !== generation || !dialog.open) return;
      const duration = player.audio.duration || 1;
      if (recorded && result.status === "played") {
        dialog.dataset.language = "zh";
        display(once ? "replay" : "playing", "柏老师 · 中文释义");
        result = await player.playWord(word, Number(ui.Speed.value), bai.chinese(word));
        if (token !== generation || !dialog.open) return;
        dialog.dataset.language = "";
      }
      if (result.status !== "played") {
        player.stop();
        display("failed", result.status === "blocked" ? "点播放继续带读" : "录音加载失败，点播放重试");
        return;
      }
      if (once) return display("paused", "已暂停");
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
        display("ready", englishLabel());
        savePosition();
      }
    }

    function close() {
      if (ui.PackDialog.open) {
        stopSample();
        ui.PackDialog.close();
      }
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

    async function openVoiceOffer() {
      if (!dialog.open) open(false);
      const started = Date.now();
      while (dialog.open && ui.Offer.disabled && Date.now() - started < 30000) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      if (!dialog.open || ui.Offer.disabled) return wallet.voiceState();
      ui.Offer.click();
      if (!ui.PackDialog.open) return wallet.voiceState();
      await new Promise(resolve => ui.PackDialog.addEventListener("close", resolve, { once: true }));
      return wallet.voiceState();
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
    ui.Voice.addEventListener("change", () => chooseVoice(ui.Voice.value));
    ui.Offer.addEventListener("click", showOffer);
    ui.Sample.addEventListener("click", preview);
    ui.Cancel.addEventListener("click", () => ui.PackDialog.close());
    ui.PackDialog.addEventListener("close", () => {
      // close is queued and may arrive after the next offer has already opened.
      if (!ui.PackDialog.open) stopSample();
    });
    ui.Redeem.addEventListener("click", () => chooseVoice("bai", true));
    for (const el of [...settings, ui.Loop, ui.Sleep]) el.addEventListener("change", () => {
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
        mode: dialog.dataset.mode, language: dialog.dataset.language, voice,
        baiOwned: wallet.voiceState().owned, baiReady: available, voiceOffer: ui.PackDialog.open,
        loop: ui.Loop.checked, sleep: Number(ui.Sleep.value),
        order: dialog.dataset.order, wrongOnly: ui.Wrong.checked, current: queue[index]?.en || "",
        position: queue.length ? index + 1 : 0, total: queue.length, hidden,
        speed: Number(ui.Speed.value), repeats: Number(ui.Times.value), gap: ui.Gap.value };
    }
    return { updateEntry, setTrainingActive, pause, openVoiceOffer, snapshot, backgroundActive: () => bilingual && dialog.open && !ui.PackDialog.open };
  }

  global.WordSnapReader = { create };
})(window);
