(function initDecksModule(root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.WordSnapDecks = api;
})(typeof window !== "undefined" ? window : globalThis, function createDecksModule() {
  const { escapeHtml, escapeAttr } = typeof window !== "undefined" && window.WordSnapUtils
    ? window.WordSnapUtils
    : require("./utils.js");
  const COMMON_NOISE = new Set(["the", "and", "for", "with", "from", "this", "that", "page", "unit", "name", "class"]);

  function isSectionHeader(line) {
    return /^[A-Z](?:-[A-Z])?$/.test(line);
  }

  function matchCompactWordLine(line) {
    const match = line.match(/^([A-Za-z][A-Za-z'-]{0,24})([\u4e00-\u9fff].*)$/);
    if (!match) return null;
    return [match[0], match[1], "", "", match[2]];
  }

  function parseWordsFromText(text) {
    const rows = [];
    const seen = new Set();
    String(text || "").split(/\n|;/).forEach((raw) => {
      const line = raw.replace(/\s+/g, " ").trim();
      if (!line || isSectionHeader(line)) return;
      const pipeParts = line.split("|").map((part) => part.trim());
      if (pipeParts.length >= 2 && /^[A-Za-z][A-Za-z'-]{0,24}$/.test(pipeParts[0])) {
        const en = pipeParts[0].toLowerCase();
        if (!seen.has(en) && !COMMON_NOISE.has(en)) {
          seen.add(en);
          rows.push({ en, zh: pipeParts[1] || "", pos: pipeParts[2] || "", notes: pipeParts.slice(3).join(" | ") });
        }
        return;
      }
      const compactMatch = matchCompactWordLine(line);
      const match = compactMatch || line.match(/^([A-Za-z][A-Za-z'-]{0,24})\s*(?:\(([^)]{1,12})\)|\b(n\.|v\.|adj\.|adv\.|prep\.|conj\.|pron\.)\b)?\s*[:：\-—]?\s*(.*)$/i);
      if (!match) return;
      const en = match[1].toLowerCase();
      if (seen.has(en) || COMMON_NOISE.has(en)) return;
      seen.add(en);
      const pos = (match[2] || match[3] || "").trim();
      const rest = (match[4] || "").trim();
      const zhMatch = rest.match(/[\u4e00-\u9fa5][\u4e00-\u9fa5，、；;（）() ]{0,50}/);
      rows.push({ en, zh: zhMatch ? zhMatch[0].trim() : "", pos, notes: rest.slice(0, 120) });
    });
    return rows;
  }

  function setImportStatus(els, text) {
    if (!els.importStatus) return;
    els.importStatus.textContent = text;
    els.importStatus.hidden = !text;
  }

  const MAX_IMPORT_ROWS = 20000;
  const MAX_IMPORT_BYTES = 25 * 1024 * 1024;

  function importText(value, fallback = "", maxLength = 4000) {
    const text = typeof value === "string" ? value : String(value ?? fallback);
    return text.trim().slice(0, maxLength);
  }

  function importInteger(value, fallback = 0, min = 0, max = Number.MAX_SAFE_INTEGER) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, Math.round(number)));
  }

  function sanitizeImportedWord(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const id = importText(value.id, "", 180);
    const en = importText(value.en, "", 120);
    if (!id || !en) return null;
    const grade = importText(value.grade, "自定义词库", 120) || "自定义词库";
    const goals = Array.isArray(value.goals)
      ? value.goals.map((goal) => importText(goal, "", 120)).filter(Boolean).slice(0, 20)
      : [];
    return {
      ...value,
      id,
      en,
      zh: importText(value.zh, "待补充中文", 2000) || "待补充中文",
      pos: importText(value.pos, "", 120),
      notes: importText(value.notes, "", 4000),
      grade,
      goals: goals.length ? goals : [grade],
      source: importText(value.source, "自定义词库", 160) || "自定义词库",
      sourceType: value.sourceType === "builtin" ? "builtin" : "custom",
      frequency: importInteger(value.frequency, 0, 0, 1000000000),
      createdAt: importInteger(value.createdAt, 0),
      order: importInteger(value.order, 0, 0, 1000000000),
      fixedMode: importText(value.fixedMode, "", 80),
      promptText: importText(value.promptText, "", 500),
      promptLabel: importText(value.promptLabel, "", 120),
      answerText: importText(value.answerText, "", 500),
      answerFeedback: importText(value.answerFeedback, "", 2000),
      contextSentence: importText(value.contextSentence, "", 2000)
    };
  }

  function sanitizeImportedRecord(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const wordId = importText(value.wordId, "", 180);
    if (!wordId) return null;
    return {
      ...value,
      wordId,
      seen: importInteger(value.seen, 0, 0, 1000000000),
      correct: importInteger(value.correct, 0, 0, 1000000000),
      wrong: importInteger(value.wrong, 0, 0, 1000000000),
      fast: importInteger(value.fast, 0, 0, 1000000000),
      slow: importInteger(value.slow, 0, 0, 1000000000),
      mastery: importInteger(value.mastery, 0, 0, 100),
      lastSeenAt: importInteger(value.lastSeenAt, 0),
      nextReviewAt: importInteger(value.nextReviewAt, 0),
      firstLearnedAt: importInteger(value.firstLearnedAt, 0),
      reviewStep: importInteger(value.reviewStep, -1, -1, 1000),
      fsrsCard: value.fsrsCard && typeof value.fsrsCard === "object" && !Array.isArray(value.fsrsCard)
        ? value.fsrsCard
        : null,
      sevenDayTestedAt: importInteger(value.sevenDayTestedAt, 0),
      sevenDayCorrect: Boolean(value.sevenDayCorrect),
      sevenDayTestMode: importText(value.sevenDayTestMode, "", 80)
    };
  }

  function sanitizeImportPayload(data) {
    const payload = data && typeof data === "object" && !Array.isArray(data) ? data : {};
    const rawWords = Array.isArray(payload.words) ? payload.words : [];
    const rawRecords = Array.isArray(payload.records) ? payload.records : [];
    const words = [];
    const wordIds = new Set();
    rawWords.slice(0, MAX_IMPORT_ROWS).forEach((value) => {
      const word = sanitizeImportedWord(value);
      if (!word || wordIds.has(word.id)) return;
      wordIds.add(word.id);
      words.push(word);
    });
    const records = rawRecords.slice(0, MAX_IMPORT_ROWS).map(sanitizeImportedRecord).filter(Boolean);
    return {
      words,
      records,
      droppedWords: rawWords.length - words.length,
      droppedRecords: rawRecords.length - records.length
    };
  }

  function renderReviewRows(state, els) {
    els.reviewBody.innerHTML = "";
    state.reviewRows.forEach((row, index) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><input data-field="en" data-index="${index}" value="${escapeAttr(row.en)}"></td>
        <td><input data-field="zh" data-index="${index}" value="${escapeAttr(row.zh)}"></td>
        <td><input data-field="pos" data-index="${index}" value="${escapeAttr(row.pos)}"></td>
        <td><input data-field="notes" data-index="${index}" value="${escapeAttr(row.notes)}"></td>
        <td><button type="button" class="secondary danger" data-remove="${index}">删除</button></td>
      `;
      els.reviewBody.append(tr);
    });
  }

  function syncReviewRowsFromDom(state, els) {
    els.reviewBody.querySelectorAll("input").forEach((input) => {
      const index = Number(input.dataset.index);
      state.reviewRows[index][input.dataset.field] = input.value.trim();
    });
  }

  async function saveReviewDeck(ctx) {
    const { state, els, putBatch, loadState } = ctx;
    syncReviewRowsFromDom(state, els);
    const stage = els.uploadStage.value;
    const source = els.sourceName.value.trim() || "自定义词库";
    const createdAt = Date.now();
    const rows = state.reviewRows.filter((row) => row.en.trim()).map((row, index) => ({
      id: `custom-${createdAt}-${index}-${row.en.toLowerCase()}`,
      en: row.en.trim(),
      zh: row.zh.trim() || "待补充中文",
      pos: row.pos.trim(),
      notes: row.notes.trim(),
      grade: stage,
      goals: [stage],
      source,
      sourceType: "custom",
      frequency: 0,
      createdAt,
      order: index + 1
    }));
    if (!rows.length) {
      setImportStatus(els, "没有可保存的英文词条。");
      return;
    }
    await putBatch("words", rows);
    state.reviewRows = [];
    els.reviewPanel.hidden = true;
    els.textImport.value = "";
    setImportStatus(els, `已保存 ${rows.length} 个词到 ${stage}。`);
    await loadState();
  }

  async function exportData(state, storage) {
    const payload = { version: 2, exportedAt: new Date().toISOString(), words: await storage.getAll(state.db, "words"), records: [...state.records.values()] };
    if (window.WordSnapAndroid) return window.WordSnapAndroid.saveJson(JSON.stringify(payload), false);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `秒懂词词库-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function importData(file, ctx) {
    const { state, els, putBatch, loadState, ensureStageLoaded, STAGES, storage, archiveWord, mergeBackupRecord } = ctx;
    if (file.size > MAX_IMPORT_BYTES) {
      setImportStatus(els, "导入文件超过 25 MB，已拒绝处理。");
      return;
    }
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      setImportStatus(els, "导入文件不是有效的 JSON。");
      return;
    }
    const { words, records, droppedWords, droppedRecords } = sanitizeImportPayload(data);
    const getAll = (store) => storage.getAll(state.db, store);
    // 导入旧备份时沿用新版词义与分组，只恢复缺少的历史词。旧快照不能覆盖更新的答题记录。
    const stages = new Set(words.filter((word) => word.sourceType === "builtin" && STAGES.includes(word.grade))
      .map((word) => word.grade));
    await Promise.all([...stages].map(ensureStageLoaded));
    const existing = new Map((await getAll("words")).map((word) => [word.id, word]));
    const conflictCount = words.filter((word) => word.sourceType === "custom" && existing.get(word.id)?.sourceType === "custom").length;
    if (conflictCount && !confirm(`有 ${conflictCount} 个自定义词会被覆盖，确定继续？`)) return;
    const imported = words.filter((word) => existing.get(word.id)?.sourceType !== "builtin")
      .map((word) => word.sourceType === "builtin" ? archiveWord(word) : word);
    await putBatch("words", imported);
    const current = new Map((await getAll("records")).map((record) => [record.wordId, record]));
    const restored = records.map((record) => mergeBackupRecord(current.get(record.wordId), record));
    await putBatch("records", restored);
    await loadState();
    const dropped = droppedWords + droppedRecords;
    setImportStatus(els, `已导入 ${imported.length} 个词、合并 ${records.length} 条练习记录。${dropped ? `（忽略 ${dropped} 条无效数据）` : ""}`);
  }

  function renderDecks(state, els, stageLabel) {
    const groups = new Map();
    state.words.forEach((word) => {
      if (word.archived) return;
      const key = `${word.sourceType}|${word.source}|${word.grade}`;
      if (!groups.has(key)) groups.set(key, { ...word, count: 0 });
      groups.get(key).count += 1;
    });
    if (!groups.size) {
      els.deckList.innerHTML = "<p class='empty-state'>暂无词库</p>";
      return;
    }
    els.deckList.innerHTML = [...groups.values()].sort((a, b) => a.grade.localeCompare(b.grade, "zh")).map((deck) => `
      <div class="deck-card">
        <div class="deck-card-main">
          <strong>${escapeHtml(deck.source)}</strong>
          <span class="meta">${escapeHtml(stageLabel(deck.grade))}</span>
        </div>
        <div class="deck-card-aside">
          <span class="deck-count">${deck.count} 词</span>
          <span class="deck-type">${deck.sourceType === "builtin" ? "内置" : "自定义"}</span>
        </div>
      </div>
    `).join("");
  }

  function renderReport(ctx) {
    const { state, els, STAGES, stageMatches, priorityScore, percent, getDailyDateKey, stageLabel } = ctx;
    const now = Date.now();
    const today = getDailyDateKey();
    const stageStats = new Map();
    STAGES.forEach((stage) => stageStats.set(stage, { stage, total: 0, practiced: 0, mastered: 0 }));
    let due = 0;
    let todaySeen = 0;
    let todayCorrect = 0;
    const seenWords = [];
    for (const word of state.words) {
      const record = state.records.get(word.id);
      for (const stage of STAGES) {
        if (stageMatches(word, stage)) {
          const stat = stageStats.get(stage);
          stat.total += 1;
          if (record?.seen > 0) stat.practiced += 1;
          if ((record?.mastery || 0) >= 80) stat.mastered += 1;
        }
      }
      if (!record) continue;
      if (record.seen > 0) {
        if (record.nextReviewAt <= now) due += 1;
        seenWords.push(word);
      }
      if (record.daily?.date === today) {
        todaySeen += record.daily.seen;
        todayCorrect += record.daily.correct;
      }
    }
    const byStage = [...stageStats.values()].filter((item) => item.total > 0);
    seenWords.sort((a, b) => priorityScore(b) - priorityScore(a));
    const topReview = seenWords.slice(0, 10);
    const todayAccuracy = todaySeen > 0 ? percent(todayCorrect, todaySeen) : "—";

    const overviewHtml = `
      <div class="report-summary-row">
        <div class="report-card"><strong>${todaySeen}</strong><span>今日练习</span></div>
        <div class="report-card"><strong>${todayAccuracy}</strong><span>今日正确率</span></div>
        <div class="report-card"><strong>${due}</strong><span>待复习</span></div>
        <div class="report-card report-card-wide"><strong>${topReview.length ? topReview.map((w) => escapeHtml(w.en)).slice(0, 5).join(" · ") : "—"}</strong><span>优先复习</span></div>
      </div>
    `;

    const stagesHtml = byStage.length ? `
      <div class="report-stage-list">
        ${byStage.map((item) => {
          const pct = item.total ? Math.round((item.practiced / item.total) * 100) : 0;
          return `<div class="report-stage-row">
            <div class="report-stage-info">
              <strong>${escapeHtml(stageLabel(item.stage))}</strong>
              <span>${item.practiced}/${item.total} 已练 · ${item.mastered} 已掌握</span>
            </div>
            <div class="report-stage-bar"><div style="width:${pct}%"></div></div>
            <span class="report-stage-pct">${pct}%</span>
          </div>`;
        }).join("")}
      </div>
    ` : "";

    els.reportContent.innerHTML = overviewHtml + stagesHtml;
  }

  function bindDecksEvents(ctx) {
    const { state, els, storage, loadState, resetStreak } = ctx;
    els.parseTextBtn.addEventListener("click", () => {
      state.reviewRows = parseWordsFromText(els.textImport.value);
      if (!state.reviewRows.length) state.reviewRows = [{ en: "", zh: "", pos: "", notes: "" }];
      renderReviewRows(state, els);
      els.reviewPanel.hidden = false;
      setImportStatus(els, `从文字中解析到 ${state.reviewRows.length} 条候选词，请确认后保存。`);
    });
    els.addRowBtn.addEventListener("click", () => {
      syncReviewRowsFromDom(state, els);
      state.reviewRows.push({ en: "", zh: "", pos: "", notes: "" });
      renderReviewRows(state, els);
    });
    els.reviewBody.addEventListener("click", (event) => {
      const remove = event.target.dataset.remove;
      if (remove === undefined) return;
      syncReviewRowsFromDom(state, els);
      state.reviewRows.splice(Number(remove), 1);
      renderReviewRows(state, els);
    });
    els.saveDeckBtn.addEventListener("click", () => saveReviewDeck(ctx));
    els.clearCustomDecksBtn.addEventListener("click", async () => {
      if (!confirm("确定清空所有自定义词库吗？内置词库和练习记录会保留。")) return;
      await storage.deleteWordsBySourceType(state.db, "custom");
      await loadState();
    });
    els.resetRecordsBtn.addEventListener("click", async () => {
      if (!confirm(`确定清空所有练习记录吗？词库会保留，${els.stageSelect.value}的刷词火花将从 0 开始。`)) return;
      await storage.clearStore(state.db, "records");
      await resetStreak("train", els.stageSelect.value);
      await loadState();
    });
    els.exportBtn.addEventListener("click", () => exportData(state, storage));
    els.importJson.addEventListener("change", () => {
      const file = els.importJson.files?.[0];
      if (file) importData(file, ctx).catch(() => setImportStatus(els, "导入失败，请检查备份文件。"));
    });

  }

  return {
    COMMON_NOISE,
    isSectionHeader,
    matchCompactWordLine,
    parseWordsFromText,
    renderReviewRows,
    syncReviewRowsFromDom,
    saveReviewDeck,
    exportData,
    importData,
    sanitizeImportPayload,
    renderDecks,
    renderReport,
    bindDecksEvents
  };
});
