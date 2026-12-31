(function (global) {
  "use strict";
  const dir = "./audio/bai-v1/";
  const audio = global.WordSnapPronunciationAudio;
  function gloss(str) {
    return String(str || "")
      .normalize("NFC")
      .replace(/[，,、;；／/]+/g, "，")
      .replace(/[（(]/g, "，")
      .replace(/[）)]/g, "，")
      .replace(/(?:\.{2,}|…+|～+|~+)/g, "")
      .replace(/\s+/g, "")
      .replace(/，+/g, "，")
      .replace(/^[。，]+|[。，]+$/g, "");
  }
  function hash(text) {
    let a = 2166136261,
      b = 5381;
    for (let i = 0; i < text.length; i++) {
      a = Math.imul(a ^ text.charCodeAt(i), 16777619);
      b = Math.imul(b, 33) ^ text.charCodeAt(i);
    }
    return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, "0")).join("");
  }
  function keys(word) {
    return {
      en: audio.audioFileNameForTerm(word?.en).slice(0, -4),
      zh: gloss(word?.zh) ? hash(gloss(word.zh)) : "",
    };
  }
  const path = (word, lang) => {
    const id = keys(word)[lang];
    return id ? dir + lang + "/" + id + ".mp3" : "";
  };
  let available = { en: new Set(), zh: new Set() },
    total = 0,
    sample = null,
    pending,
    cachedOnly = false;
  function ready(words) {
    return (
      Boolean(words?.length) &&
      words.every((word) => {
        const { en, zh } = keys(word);
        return available.en.has(en) && available.zh.has(zh);
      })
    );
  }
  function readyEnglish(words) {
    return Boolean(words?.length) && words.every((word) => available.en.has(keys(word).en));
  }
  function progress() {
    const done = available.en.size + available.zh.size;
    return {
      done,
      total,
      complete: total > 0 && done === total,
      cachedOnly,
      scope: !cachedOnly && sample && done < total ? "初三期末课内复习词汇 · Unit 8" : "",
    };
  }
  async function loadCatalog() {
    // Browsers restrict fetch from file://. Double-clicking the local mirror
    // uses the catalog that was bundled by npm run sync.
    if (global.location?.protocol === "file:") {
      await global.WordSnapAssetLoader.loadScriptWithRetry(dir + "catalog.js?v=1");
      return global.WORD_SNAP_BAI_CATALOG;
    }
    const res = await fetch(dir + "catalog.json", {
      cache: "no-store",
      signal: global.AbortSignal?.timeout?.(10000),
    });
    if (!res.ok) throw Error("语音目录暂时不可用");
    return res.json();
  }
  function refresh() {
    if (!pending)
      pending = loadCatalog()
        .then((data) => {
          if (
            data.version !== 1 ||
            !Array.isArray(data.en) ||
            !Array.isArray(data.zh) ||
            !Number.isInteger(data.total) ||
            data.total < data.en.length + data.zh.length
          )
            throw Error("无效语音目录");
          available = { en: new Set(data.en), zh: new Set(data.zh) };
          total = data.total;
          cachedOnly = !!data.cachedOnly;
          sample = data.sample && ready([data.sample]) ? data.sample : null;
          return true;
        })
        .catch(() => {
          available = { en: new Set(), zh: new Set() };
          total = 0;
          sample = null;
          cachedOnly = false;
          return false;
        })
        .finally(() => {
          pending = null;
        });
    return pending;
  }
  global.WordSnapBai = {
    english: (w) => path(w, "en"),
    chinese: (w) => path(w, "zh"),
    keys,
    gloss,
    ready,
    readyEnglish,
    refresh,
    progress,
    sample: () => sample,
  };
})(window);
