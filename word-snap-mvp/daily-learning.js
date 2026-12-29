(function initDailyLearning(root, factory) {
  const api = factory(root);
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.WordSnapDailyLearning = api;
})(typeof window !== "undefined" ? window : globalThis, function createDailyLearning(root) {
  const HOUR_MS = 60 * 60 * 1000;
  const DAY_MS = 24 * HOUR_MS;
  const DAILY_TASK_LIMIT = 100;
  const DUE_REVIEW_LIMIT = 100;
  const REVIEW_INTERVAL_DAYS = [1, 3, 7, 14, 30];
  const FsrsLib = root?.FSRS || (
    typeof require === "function"
      ? require("./vendor/ts-fsrs.cjs")
      : null
  );
  const adaptiveScheduler = FsrsLib?.fsrs({
    request_retention: 0.9,
    maximum_interval: 3650,
    enable_fuzz: false,
    enable_short_term: true,
    learning_steps: ["4h", "1d"],
    relearning_steps: ["4h"]
  });

  function recordFor(records, wordId) {
    if (records instanceof Map) return records.get(wordId) || null;
    return records?.[wordId] || null;
  }

  function isDueRecord(record, now = Date.now()) {
    return Boolean(record?.seen > 0 && Number(record.nextReviewAt || 0) > 0 && Number(record.nextReviewAt) <= now);
  }

  function getRetrievability(record, now = Date.now()) {
    if (!record || Number(record.seen || 0) <= 0) return 0;
    if (adaptiveScheduler && FsrsLib && record.fsrsCard) {
      try {
        const card = hydrateFsrsCard(record.fsrsCard, now);
        return clamp(Number(adaptiveScheduler.get_retrievability(card, new Date(now), false)), 0, 1);
      } catch {
        // Older records can contain incomplete cards. The fallback below keeps them schedulable.
      }
    }
    const last = Number(record.lastReviewedAt || record.lastSeenAt || 0);
    if (!last && Number.isFinite(Number(record.retrievability)) && Number(record.retrievability) > 0) {
      return clamp(Number(record.retrievability), 0, 1);
    }
    const stabilityDays = Math.max(1, Number(record.fsrsCard?.stability || REVIEW_INTERVAL_DAYS[record.reviewStep] || 1));
    if (!last) return 0;
    const elapsedDays = Math.max(0, (now - last) / DAY_MS);
    return clamp(Math.exp(-elapsedDays / (stabilityDays * 1.25)), 0, 1);
  }

  function getForgettingRisk(record, now = Date.now()) {
    return Number(record?.seen || 0) > 0 ? clamp(1 - getRetrievability(record, now), 0, 1) : 0;
  }

  function isSevenDayEligible(record, now = Date.now()) {
    return Boolean(
      Number(record?.firstLearnedAt || 0) > 0
      && now >= Number(record.firstLearnedAt) + 7 * DAY_MS
      && !Number(record.sevenDayTestedAt || 0)
    );
  }

  function dateKey(now = Date.now()) {
    const date = new Date(now);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function stableHash(value) {
    let hash = 2166136261;
    const text = String(value || "");
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function uniqueWords(words) {
    const seen = new Set();
    return (Array.isArray(words) ? words : []).filter((word) => {
      if (!word?.id || seen.has(word.id)) return false;
      seen.add(word.id);
      return true;
    });
  }

  function duePriority(word, records, now, seed) {
    const record = recordFor(records, word.id) || {};
    const sevenDayBoost = isSevenDayEligible(record, now) ? 1_000_000_000 : 0;
    const overdue = Math.max(0, now - Number(record.nextReviewAt || now));
    const weakBoost = (Number(record.wrong || 0) * 10 + Number(record.slow || 0) * 5) * HOUR_MS;
    const riskBoost = getForgettingRisk(record, now) * 14 * DAY_MS;
    return sevenDayBoost + riskBoost + overdue + weakBoost + stableHash(`${seed}:${word.id}`) % HOUR_MS;
  }

  function sortedDueWords(words, records, now) {
    const seed = dateKey(now);
    return uniqueWords(words)
      .filter((word) => {
        const record = recordFor(records, word.id);
        return isDueRecord(record, now) || getForgettingRisk(record, now) >= 0.7 || isSevenDayEligible(record, now);
      })
      .sort((left, right) => duePriority(right, records, now, seed) - duePriority(left, records, now, seed));
  }

  function sortedNewWords(words, records, now) {
    const seed = dateKey(now);
    return uniqueWords(words)
      .filter((word) => Number(recordFor(records, word.id)?.seen || 0) === 0)
      .sort((left, right) => stableHash(`${seed}:${left.id}`) - stableHash(`${seed}:${right.id}`));
  }

  function planDailyTask(words, records, options = {}) {
    const now = Number(options.now || Date.now());
    const limit = Math.max(1, Number(options.limit || DAILY_TASK_LIMIT));
    const dueWords = sortedDueWords(words, records, now);
    const selectedDue = dueWords.slice(0, limit);
    const newWords = sortedNewWords(words, records, now);
    if (options.ordered) newWords.sort((a, b) => a.order - b.order);
    const selectedNew = newWords.slice(0, Math.max(0, limit - selectedDue.length));
    const selected = [...selectedDue, ...selectedNew];
    if (options.ordered) selected.sort((a, b) => a.order - b.order);
    return {
      wordIds: selected.map((word) => word.id),
      dueWordIds: selectedDue.map((word) => word.id),
      newWordIds: selectedNew.map((word) => word.id),
      dueCount: selectedDue.length,
      newCount: selectedNew.length,
      total: selectedDue.length + selectedNew.length,
      dueAvailable: dueWords.length,
      newAvailable: newWords.length
    };
  }

  function getDueReviewWordIds(words, records, options = {}) {
    const now = Number(options.now || Date.now());
    const limit = Math.max(1, Number(options.limit || DUE_REVIEW_LIMIT));
    return sortedDueWords(words, records, now).slice(0, limit).map((word) => word.id);
  }

  function resizeDailyTask(savedTask, limit = DAILY_TASK_LIMIT, now = Date.now()) {
    if (!savedTask || (savedTask.wordIds || []).length <= limit) return { task: savedTask, changed: false };
    const originalIds = savedTask.wordIds;
    const completedSet = new Set(savedTask.completedIds || []);
    const selectedIds = [
      ...originalIds.filter((id) => completedSet.has(id)),
      ...originalIds.filter((id) => !completedSet.has(id))
    ].slice(0, limit);
    const selectedSet = new Set(selectedIds);
    const dueWordIds = (savedTask.dueWordIds || originalIds.slice(0, savedTask.dueCount || 0))
      .filter((id) => selectedSet.has(id));
    const newWordIds = selectedIds.filter((id) => !dueWordIds.includes(id));
    const completedIds = selectedIds.filter((id) => completedSet.has(id));
    return {
      changed: true,
      task: {
        ...savedTask,
        wordIds: [...dueWordIds, ...newWordIds],
        dueWordIds,
        newWordIds,
        dueCount: dueWordIds.length,
        newCount: newWordIds.length,
        completedIds,
        completedAt: completedIds.length === selectedIds.length ? (savedTask.completedAt || now) : 0
      }
    };
  }

  function creditDailyTask(savedTask, wordId, options = {}) {
    if (!savedTask || !wordId) return { task: savedTask || null, changed: false };
    let wordIds = [...(savedTask.wordIds || [])];
    let newWordIds = [...(savedTask.newWordIds || [])];
    const completedSet = new Set(savedTask.completedIds || []);
    if (completedSet.has(wordId)) return { task: savedTask, changed: false };

    if (!wordIds.includes(wordId)) {
      if (!options.allowExternal) return { task: savedTask, changed: false };
      const replaceIndex = newWordIds.findIndex((id) => !completedSet.has(id));
      if (replaceIndex < 0) return { task: savedTask, changed: false };
      const replacedId = newWordIds[replaceIndex];
      newWordIds[replaceIndex] = wordId;
      wordIds = wordIds.map((id) => id === replacedId ? wordId : id);
    }

    completedSet.add(wordId);
    const completedIds = [...completedSet];
    const now = Number(options.now || Date.now());
    return {
      changed: true,
      task: {
        ...savedTask,
        wordIds,
        newWordIds,
        completedIds,
        completedAt: completedIds.length >= wordIds.length ? now : 0
      }
    };
  }

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
  }

  function toDate(value, fallback) {
    const date = value instanceof Date ? value : new Date(Number(value));
    return Number.isNaN(date.getTime()) ? new Date(fallback) : date;
  }

  function serializeFsrsCard(card) {
    return {
      ...card,
      due: card.due.getTime(),
      last_review: card.last_review ? card.last_review.getTime() : 0
    };
  }

  function hydrateFsrsCard(savedCard, now) {
    if (!savedCard) return null;
    return {
      ...savedCard,
      due: toDate(savedCard.due, now),
      last_review: Number(savedCard.last_review || 0)
        ? toDate(savedCard.last_review, now)
        : undefined
    };
  }

  function bootstrapFsrsCard(previous, now) {
    const seenBefore = Number(previous.seen || 0);
    if (!seenBefore) return FsrsLib.createEmptyCard(new Date(now));

    const oldStep = clamp(Number(previous.reviewStep || 0), 0, REVIEW_INTERVAL_DAYS.length - 1);
    const priorInterval = REVIEW_INTERVAL_DAYS[oldStep] || 1;
    const attempts = Math.max(1, seenBefore);
    const weakRatio = (Number(previous.wrong || 0) + Number(previous.slow || 0) * 0.5) / attempts;
    const lastReview = Number(previous.lastSeenAt || 0) || now;
    const due = Number(previous.nextReviewAt || 0) || (lastReview + priorInterval * DAY_MS);
    return {
      due: new Date(due),
      stability: priorInterval,
      difficulty: clamp(5 + weakRatio * 3, 1, 10),
      elapsed_days: Math.max(0, Math.round((now - lastReview) / DAY_MS)),
      scheduled_days: priorInterval,
      reps: seenBefore,
      lapses: Number(previous.wrong || 0),
      learning_steps: 0,
      state: FsrsLib.State.Review,
      last_review: new Date(lastReview)
    };
  }

  function ratingForResult(result) {
    if (!result.isCorrect) return FsrsLib?.Rating.Again || 1;
    if (result.isFast) return FsrsLib?.Rating.Easy || 4;
    if (result.isSlow) return FsrsLib?.Rating.Hard || 2;
    return FsrsLib?.Rating.Good || 3;
  }

  function applyLegacyLearningResult(previous, result, now) {
    const seenBefore = Number(previous.seen || 0);
    const priorStep = Number.isFinite(Number(previous.reviewStep))
      ? Math.max(-1, Number(previous.reviewStep))
      : (seenBefore > 0 ? 0 : -1);
    const reviewStep = result.isCorrect
      ? Math.min(REVIEW_INTERVAL_DAYS.length - 1, priorStep + 1)
      : Math.max(0, priorStep - 1);
    return {
      reviewStep,
      nextReviewAt: result.isCorrect
        ? now + REVIEW_INTERVAL_DAYS[reviewStep] * DAY_MS
        : now + 4 * HOUR_MS,
      fsrsCard: null
    };
  }

  function applyLearningResult(savedRecord, result = {}, now = Date.now()) {
    const previous = savedRecord || {};
    const firstLearnedAt = Number(previous.firstLearnedAt || 0) || now;
    const sevenDayDue = now >= firstLearnedAt + 7 * DAY_MS && !Number(previous.sevenDayTestedAt || 0);
    const correct = Boolean(result.isCorrect);
    let schedule;
    if (adaptiveScheduler && FsrsLib) {
      const card = hydrateFsrsCard(previous.fsrsCard, now) || bootstrapFsrsCard(previous, now);
      const scheduled = adaptiveScheduler.next(card, new Date(now), ratingForResult(result)).card;
      if (!correct) {
        scheduled.due = new Date(now + 4 * HOUR_MS);
        scheduled.scheduled_days = 0;
      }
      schedule = {
        reviewStep: Math.max(0, Number(scheduled.reps || 1) - 1),
        nextReviewAt: scheduled.due.getTime(),
        fsrsCard: serializeFsrsCard(scheduled)
      };
    } else {
      schedule = applyLegacyLearningResult(previous, result, now);
    }

    const nextRecord = {
      firstLearnedAt,
      ...schedule,
      sevenDayTestedAt: sevenDayDue ? now : Number(previous.sevenDayTestedAt || 0),
      sevenDayCorrect: sevenDayDue ? correct : Boolean(previous.sevenDayCorrect),
      sevenDayTestMode: sevenDayDue ? String(result.mode || "") : String(previous.sevenDayTestMode || "")
    };
    nextRecord.retrievability = correct
      ? getRetrievability({ ...previous, ...nextRecord, lastReviewedAt: now, seen: Number(previous.seen || 0) + 1 }, now)
      : 0.15;
    nextRecord.forgettingRisk = clamp(1 - nextRecord.retrievability, 0, 1);
    nextRecord.memoryState = nextRecord.forgettingRisk >= 0.7 ? "at-risk" : nextRecord.forgettingRisk >= 0.4 ? "review" : "stable";
    return nextRecord;
  }

  function getLearningMetrics(words, records, now = Date.now()) {
    const rows = uniqueWords(words).map((word) => ({ word, record: recordFor(records, word.id) })).filter(({ record }) => record);
    const seenWords = rows.filter(({ record }) => Number(record.seen || 0) > 0);
    const mastered = seenWords.filter(({ record }) => Number(record.mastery || 0) >= 80 && getForgettingRisk(record, now) < 0.4).length;
    const risks = seenWords.map(({ record }) => getForgettingRisk(record, now));
    const today = dateKey(now);
    const currentWrong = seenWords.reduce((sum, { record }) => sum + (record.daily?.date === today ? Number(record.daily.wrong || 0) : 0), 0);
    const weekStart = now - 7 * DAY_MS;
    const previousStart = now - 14 * DAY_MS;
    const countWrongSince = (from, to) => seenWords.reduce((sum, { record }) => sum + (record.history || []).filter((item) => item.at >= from && item.at < to && !item.correct).length, 0);
    const previousWrong = countWrongSince(previousStart, weekStart);
    const recentWrong = countWrongSince(weekStart, now + 1);
    const wrongTrend = previousWrong ? Math.round(((recentWrong - previousWrong) / previousWrong) * 100) : (recentWrong ? 100 : 0);
    return {
      seenWords: seenWords.length,
      mastered,
      masteryRate: seenWords.length ? Math.round((mastered / seenWords.length) * 100) : 0,
      forgettingRate: risks.length ? Math.round((risks.reduce((sum, value) => sum + value, 0) / risks.length) * 100) : 0,
      currentWrong,
      previousWrong,
      recentWrong,
      wrongTrend
    };
  }

  function getSevenDayRetentionStats(words, records, now = Date.now()) {
    let tested = 0;
    let retained = 0;
    let pending = 0;
    uniqueWords(words).forEach((word) => {
      const record = recordFor(records, word.id);
      if (!record) return;
      if (Number(record.sevenDayTestedAt || 0) > 0) {
        tested += 1;
        if (record.sevenDayCorrect) retained += 1;
      } else if (isSevenDayEligible(record, now)) {
        pending += 1;
      }
    });
    return {
      tested,
      retained,
      pending,
      rate: tested > 0 ? Math.round((retained / tested) * 100) : null
    };
  }

  function getTodayStageCompletion(words, records, now = Date.now()) {
    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);
    const totalWords = uniqueWords(words);
    const completed = totalWords.reduce((count, word) => {
      const record = recordFor(records, word.id);
      return count + (Number(record?.lastSeenAt || 0) >= dayStart.getTime() ? 1 : 0);
    }, 0);
    return {
      total: totalWords.length,
      completed,
      remaining: Math.max(0, totalWords.length - completed),
      isComplete: totalWords.length > 0 && completed === totalWords.length
    };
  }

  return {
    HOUR_MS,
    DAY_MS,
    DAILY_TASK_LIMIT,
    DUE_REVIEW_LIMIT,
    REVIEW_INTERVAL_DAYS,
    ratingForResult,
    dateKey,
    isDueRecord,
    getRetrievability,
    getForgettingRisk,
    isSevenDayEligible,
    planDailyTask,
    resizeDailyTask,
    getDueReviewWordIds,
    creditDailyTask,
    applyLearningResult,
    getLearningMetrics,
    getSevenDayRetentionStats,
    getTodayStageCompletion
  };
});
