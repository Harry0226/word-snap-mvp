(function initFinalReview(root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.WordSnapFinalReview = api;
})(typeof window !== "undefined" ? window : globalThis, function createFinalReview() {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const TRACKS = Object.freeze({
    junior: Object.freeze({
      key: "junior",
      label: "初中英语",
      shortLabel: "初中 130 分",
      totalScore: 130,
      days: 13,
      dailyWords: 200,
      accuracy: 88,
      keywords: ["初一", "初二", "初三", "初中"]
    }),
    senior: Object.freeze({
      key: "senior",
      label: "高中英语",
      shortLabel: "高中 150 分",
      totalScore: 150,
      days: 15,
      dailyWords: 200,
      accuracy: 85,
      keywords: ["高一", "高二", "高三", "高中"]
    })
  });

  function dateKey(value = Date.now()) {
    const date = value instanceof Date ? value : new Date(Number(value));
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function parseDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return null;
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function defaultExamDate(now = Date.now()) {
    const current = new Date(now);
    const year = current.getMonth() >= 6 ? current.getFullYear() + 1 : current.getFullYear();
    return `${year}-${year === current.getFullYear() ? "06" : "01"}-20`;
  }

  function trackForStage(stage) {
    const value = String(stage || "");
    return Object.values(TRACKS).find((track) => track.keywords.some((keyword) => value.includes(keyword)))?.key || null;
  }

  function emptyDay() {
    return { words: 0, correct: 0, activated: false, points: 0, updatedAt: 0, stage: "" };
  }

  function normalizeDay(value) {
    const day = value && typeof value === "object" ? value : {};
    return {
      words: Math.max(0, Number(day.words || 0)),
      correct: Math.max(0, Number(day.correct || 0)),
      activated: Boolean(day.activated),
      points: Boolean(day.activated) ? 10 : 0,
      updatedAt: Number(day.updatedAt || 0),
      stage: String(day.stage || "")
    };
  }

  function normalizeState(value, now = Date.now()) {
    const source = value && typeof value === "object" ? value : {};
    const tracks = {};
    for (const key of Object.keys(TRACKS)) {
      const saved = source.tracks?.[key] || {};
      tracks[key] = {
        days: Object.fromEntries(Object.entries(saved.days || {}).map(([day, entry]) => [day, normalizeDay(entry)]))
      };
    }
    const activeTrack = TRACKS[source.activeTrack] ? source.activeTrack : "junior";
    return {
      version: 1,
      examDate: parseDate(source.examDate) ? source.examDate : defaultExamDate(now),
      activeTrack,
      tracks
    };
  }

  function getTrack(trackKey) {
    return TRACKS[trackKey] || TRACKS.junior;
  }

  function getDay(state, trackKey, day = dateKey()) {
    const track = state?.tracks?.[trackKey];
    return normalizeDay(track?.days?.[day]);
  }

  function addActivity(state, trackKey, amount = 1, correct = false, options = {}) {
    const next = normalizeState(state, options.now);
    if (!TRACKS[trackKey] || Number(amount) <= 0) return next;
    const day = options.date || dateKey(options.now);
    const current = getDay(next, trackKey, day);
    current.words += Math.max(0, Number(amount) || 0);
    if (correct) current.correct += Math.max(0, Number(amount) || 0);
    current.updatedAt = Number(options.now || Date.now());
    current.stage = String(options.stage || current.stage || "");
    next.tracks[trackKey].days[day] = current;
    return next;
  }

  function accuracyFor(day) {
    return day.words ? Math.round((day.correct / day.words) * 100) : 0;
  }

  function accuracyPercent(day) {
    return day.words ? (Number(day.correct || 0) / Number(day.words || 0)) * 100 : 0;
  }

  function qualifies(day, trackKey) {
    const track = getTrack(trackKey);
    return day.words >= track.dailyWords && accuracyPercent(day) >= track.accuracy;
  }

  function activateDay(state, trackKey, day = dateKey(), now = Date.now()) {
    const next = normalizeState(state, now);
    const current = getDay(next, trackKey, day);
    const track = getTrack(trackKey);
    if (current.activated) return { state: next, changed: false, reason: "already" };
    if (activatedDays(next, trackKey) >= track.days) return { state: next, changed: false, reason: "complete" };
    if (!qualifies(current, trackKey)) return { state: next, changed: false, reason: "not-ready" };
    current.activated = true;
    current.points = 10;
    current.updatedAt = now;
    next.tracks[trackKey].days[day] = current;
    return { state: next, changed: true, reason: "activated" };
  }

  function totalPoints(state, trackKey) {
    return Object.values(state?.tracks?.[trackKey]?.days || {})
      .reduce((sum, day) => sum + (normalizeDay(day).activated ? 10 : 0), 0);
  }

  function activatedDays(state, trackKey) {
    return Object.values(state?.tracks?.[trackKey]?.days || {})
      .filter((day) => normalizeDay(day).activated).length;
  }

  function countdown(examDate, now = Date.now()) {
    const target = parseDate(examDate);
    if (!target) return 0;
    return Math.max(0, Math.ceil((target.getTime() - Number(now)) / DAY_MS));
  }

  function formatDate(value) {
    const date = parseDate(value);
    return date ? `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日` : "未设置";
  }

  return {
    DAY_MS,
    TRACKS,
    dateKey,
    defaultExamDate,
    trackForStage,
    normalizeState,
    getTrack,
    getDay,
    addActivity,
    accuracyFor,
    accuracyPercent,
    qualifies,
    activateDay,
    totalPoints,
    activatedDays,
    countdown,
    formatDate
  };
});
