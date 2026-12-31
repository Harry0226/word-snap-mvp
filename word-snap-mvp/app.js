const STAGES = ["初一课本单元词汇", "初二课本单元词汇", "初三课本单元词汇", "初中688高频词", "初中1600", "高一课本单元词汇", "高一课改词库", "高中3500刷词专栏"];
const PAUSED_STAGES = new Set(["高二课本单元词汇", "高二课内词汇", "高二暑期必背词汇"]);
const RENAMED_STAGE_LEGACY_NAMES = new Set(["初一暑期必背词汇", "初二暑期必背词汇", "初三暑期必背词汇", "高一暑期必背词汇", "高二暑期必背词汇"]);
const BUILTIN_SEED_VERSION = 21;
const FAST_PICK_LIMIT = 2000;
const SLOW_PICK_LIMIT = 3500;
const CORRECT_ADVANCE_DELAY_MS = 180;
const CHOICE_KEYS = ["A", "B", "C", "D", "E"];
const ROTATION_META_PREFIX = "rotation:v2:";
const BACKUP_SITE_URL = "https://word-snap-mvp.pages.dev/";
const DAILY_TASK_META_PREFIX = "dailyTask:v2:";
const FULL_STAGE_CELEBRATION_META_PREFIX = "fullStageCelebration:v1:";
const TRAINING_RESUME_META_KEY = "trainingResume:v1";
const FINAL_REVIEW_META_KEY = "finalReview:v1";

const storage = window.WordSnapStorage;
const { DB_NAME } = storage;
const { escapeHtml, escapeAttr, shuffle, uniqueById, percent, formatDuration } = window.WordSnapUtils;
const { prepareRotationBatch, completeRotationItem } = window.WordSnapRotation;
const {
  normalizeDisplayedChoiceText: normalizeChoiceDisplayText,
  normalizeEnglishWord,
  dedupeVocabularyEntries,
  vocabularyEntryKey,
  isEquivalentVocabularyAnswer,
  splitChineseSenses,
  hasMeaningConflict
} = window.WordSnapChoiceUtils;
const { getCheckinThreshold, makeProgressKey, advanceDailyProgress, reconcileTrainingStreak } = window.WordSnapDailyStreaks;
const finalReview = window.WordSnapFinalReview;
const {
  DAILY_TASK_LIMIT,
  DUE_REVIEW_LIMIT,
  dateKey: getDailyDateKey,
  isSevenDayEligible,
  planDailyTask,
  resizeDailyTask,
  getDueReviewWordIds,
  creditDailyTask,
  applyLearningResult,
  getForgettingRisk,
  getLearningMetrics,
  getSevenDayRetentionStats,
  getTodayStageCompletion
} = window.WordSnapDailyLearning;
const { loadScriptWithRetry } = window.WordSnapAssetLoader;
const decksModule = window.WordSnapDecks;
const battleModule = window.WordSnapBattle;
const quizModule = window.WordSnapQuiz;

const state = {
  db: null,
  words: [],
  records: new Map(),
  rotationQueues: new Map(),
  session: null,
  battle: null,
  quiz: null,
  quizWrongRecords: new Map(),
  quizStats: new Map(),
  reviewRows: [],
  lastReport: null,
  weakFilter: "today",
  weakPage: 0,
  studyPreferences: new Map(),
  queueNotice: "",
  streaks: new Map(),
  stageLoads: new Map(),
  failedStage: "",
  stageIndex: new Map(),
  wordByKey: new Map(),
  choicePools: new Map(),
  choicePoolAll: [],
  selectionCache: new Map(),
  dailyTasks: new Map(),
  fullStageCelebrations: new Set(),
  wordbookSaved: new Map(),
  learningFlow: null,
  learningDays: new Set(),
  learningCompletions: new Map(),
  viewedCompletion: null,
  trainingResume: null,
  finalReview: null,
  wordbookIndexVersion: 0
};

const els = {
  sectionSelect: document.querySelector("#sectionSelect"),
  orderField: document.querySelector("#orderField"),
  orderButtons: [...document.querySelectorAll("[data-order]")],
  unknownBtn: document.querySelector("#unknownBtn"),
  weakStage: document.querySelector("#weakStage"),
  weakSearch: document.querySelector("#weakSearch"),
  weakSort: document.querySelector("#weakSort"),
  weakPrev: document.querySelector("#weakPrev"),
  weakNext: document.querySelector("#weakNext"),
  tabs: [...document.querySelectorAll(".tab")],
  mobileViewButtons: [...document.querySelectorAll("[data-mobile-view]")],
  mobileMoreButton: document.querySelector("[data-mobile-more]"),
  mobileMoreMenu: document.querySelector("#mobileMoreMenu"),
  views: {
    train: document.querySelector("#view-train"),
    buddy: document.querySelector("#view-buddy"),
    battle: document.querySelector("#view-battle"),
    decks: document.querySelector("#view-decks"),
    wrong: document.querySelector("#view-wrong"),
    report: document.querySelector("#view-report"),
    quiz: document.querySelector("#view-quiz")
  },
  // Training
  trainerPanel: document.querySelector(".trainer"),
  totalWords: document.querySelector("#totalWords"),
  doneCount: document.querySelector("#doneCount"),
  accuracy: document.querySelector("#accuracy"),
  fastRate: document.querySelector("#fastRate"),
  weakCount: document.querySelector("#weakCount"),
  masteryRate: document.querySelector("#masteryRate"),
  forgettingRate: document.querySelector("#forgettingRate"),
  wrongTrend: document.querySelector("#wrongTrend"),
  reviewStreak: document.querySelector("#reviewStreak"),
  dailyTaskPanel: document.querySelector("#dailyTaskPanel"),
  dailyTaskSummary: document.querySelector("#dailyTaskSummary"),
  dailyDueCount: document.querySelector("#dailyDueCount"),
  dailyNewCount: document.querySelector("#dailyNewCount"),
  homeDueCount: document.querySelector("#homeDueCount"),
  homeNewCount: document.querySelector("#homeNewCount"),
  homeWrongCount: document.querySelector("#homeWrongCount"),
  homeResumeCount: document.querySelector("#homeResumeCount"),
  homeDueBtn: document.querySelector("#homeDueBtn"),
  homeNewBtn: document.querySelector("#homeNewBtn"),
  homeWrongBtn: document.querySelector("#homeWrongBtn"),
  homeResumeBtn: document.querySelector("#homeResumeBtn"),
  sevenDayRetention: document.querySelector("#sevenDayRetention"),
  sevenDayPending: document.querySelector("#sevenDayPending"),
  startDailyTaskBtn: document.querySelector("#startDailyTaskBtn"),
  startDueReviewBtn: document.querySelector("#startDueReviewBtn"),
  stageSelect: document.querySelector("#stageSelect"),
  sessionSize: document.querySelector("#sessionSize"),
  trainingScope: document.querySelector("#trainingScope"),
  practiceMode: document.querySelector("#practiceMode"),
  trainingVoiceField: document.querySelector("#trainingVoiceField"),
  trainingVoice: document.querySelector("#trainingVoice"),
  trainingVoiceHint: document.querySelector("#trainingVoiceHint"),
  deckFilter: document.querySelector("#deckFilter"),
  startBtn: document.querySelector("#startBtn"),
  progressText: document.querySelector("#progressText"),
  stageRetryBtn: document.querySelector("#stageRetryBtn"),
  progressBar: document.querySelector("#progressBar"),
  tag: document.querySelector("#tag"),
  word: document.querySelector("#word"),
  audioPromptBtn: document.querySelector("#audioPromptBtn"),
  pronunciationAudio: document.querySelector("#pronunciationAudio"),
  hint: document.querySelector("#hint"),
  contextSentence: document.querySelector("#contextSentence"),
  timer: document.querySelector("#timer"),
  choices: document.querySelector("#choices"),
  feedback: document.querySelector("#feedback"),
  wordbookExplanation: document.querySelector("#wordbookExplanation"),
  resumeFlowBtn: document.querySelector("#resumeFlowBtn"),
  todayRecordBar: document.querySelector("#todayRecordBar"),
  todayRecordBtn: document.querySelector("#todayRecordBtn"),
  todayRecordStatus: document.querySelector("#todayRecordStatus"),
  finalReviewEntry: document.querySelector("#finalReviewEntry"),
  finalReviewEntryMeta: document.querySelector("#finalReviewEntryMeta"),
  finalReviewEntryDays: document.querySelector("#finalReviewEntryDays"),
  finalReviewDialog: document.querySelector("#finalReviewDialog"),
  finalReviewClose: document.querySelector("#finalReviewClose"),
  finalReviewTrack: document.querySelector("#finalReviewTrack"),
  finalReviewExamDate: document.querySelector("#finalReviewExamDate"),
  finalReviewSave: document.querySelector("#finalReviewSave"),
  finalReviewCountdown: document.querySelector("#finalReviewCountdown"),
  finalReviewExamLabel: document.querySelector("#finalReviewExamLabel"),
  finalReviewTrackLabel: document.querySelector("#finalReviewTrackLabel"),
  finalReviewScore: document.querySelector("#finalReviewScore"),
  finalReviewTotalScore: document.querySelector("#finalReviewTotalScore"),
  finalReviewDayLabel: document.querySelector("#finalReviewDayLabel"),
  finalReviewToday: document.querySelector("#finalReviewToday"),
  finalReviewTodayStatus: document.querySelector("#finalReviewTodayStatus"),
  finalReviewTodayPoints: document.querySelector("#finalReviewTodayPoints"),
  finalReviewTodayProgress: document.querySelector("#finalReviewTodayProgress"),
  finalReviewWords: document.querySelector("#finalReviewWords"),
  finalReviewAccuracy: document.querySelector("#finalReviewAccuracy"),
  finalReviewHint: document.querySelector("#finalReviewHint"),
  finalReviewDays: document.querySelector("#finalReviewDays"),
  finalReviewActivate: document.querySelector("#finalReviewActivate"),
  trainContinueBtn: document.querySelector("#trainContinueBtn"),
  skipBtn: document.querySelector("#skipBtn"),
  sessionReport: document.querySelector("#sessionReport"),
  // Decks
  uploadStage: document.querySelector("#uploadStage"),
  sourceName: document.querySelector("#sourceName"),
  importStatus: document.querySelector("#importStatus"),
  textImport: document.querySelector("#textImport"),
  parseTextBtn: document.querySelector("#parseTextBtn"),
  reviewPanel: document.querySelector("#reviewPanel"),
  reviewBody: document.querySelector("#reviewBody"),
  addRowBtn: document.querySelector("#addRowBtn"),
  saveDeckBtn: document.querySelector("#saveDeckBtn"),
  deckList: document.querySelector("#deckList"),
  clearCustomDecksBtn: document.querySelector("#clearCustomDecksBtn"),
  exportBtn: document.querySelector("#exportBtn"),
  importJson: document.querySelector("#importJson"),
  wordbookSearch: document.querySelector("#wordbookSearch"),
  wordbookResults: document.querySelector("#wordbookResults"),
  // Wrong words
  weakList: document.querySelector("#weakList"),
  weakFilterBtns: [...document.querySelectorAll("[data-weak-filter]")],
  trainWeakBtn: document.querySelector("#trainWeakBtn"),
  resetRecordsBtn: document.querySelector("#resetRecordsBtn"),
  // Report
  reportContent: document.querySelector("#reportContent"),
  // Battle
  battleStage: document.querySelector("#battleStage"),
  battleSize: document.querySelector("#battleSize"),
  battleMode: document.querySelector("#battleMode"),
  startBattleBtn: document.querySelector("#startBattleBtn"),
  resetBattleBtn: document.querySelector("#resetBattleBtn"),
  skipBattleBtn: document.querySelector("#skipBattleBtn"),
  battleProgress: document.querySelector("#battleProgress"),
  battlePrompt: document.querySelector("#battlePrompt"),
  battleHint: document.querySelector("#battleHint"),
  battleStatus: document.querySelector("#battleStatus"),
  leftBattleScore: document.querySelector("#leftBattleScore"),
  rightBattleScore: document.querySelector("#rightBattleScore"),
  leftBattleChoices: document.querySelector("#leftBattleChoices"),
  rightBattleChoices: document.querySelector("#rightBattleChoices"),
  // Quiz
  quizStage: document.querySelector("#quizStage"),
  quizSize: document.querySelector("#quizSize"),
  startQuizBtn: document.querySelector("#startQuizBtn"),
  reviewQuizWrongBtn: document.querySelector("#reviewQuizWrongBtn"),
  clearQuizWrongBtn: document.querySelector("#clearQuizWrongBtn"),
  quizStatusText: document.querySelector("#quizStatusText"),
  quizArea: document.querySelector("#quizArea"),
  quizProgressText: document.querySelector("#quizProgressText"),
  quizProgressBar: document.querySelector("#quizProgressBar"),
  quizBankTotal: document.querySelector("#quizBankTotal"),
  quizDoneCount: document.querySelector("#quizDoneCount"),
  quizAccuracy: document.querySelector("#quizAccuracy"),
  quizFastRate: document.querySelector("#quizFastRate"),
  quizWrongCount: document.querySelector("#quizWrongCount"),
  // Streaks
  trainStreakCard: document.querySelector("#trainStreakCard"),
  trainTodayProgress: document.querySelector("#trainTodayProgress"),
  quizStreakCard: document.querySelector("#quizStreakCard"),
  quizTodayProgress: document.querySelector("#quizTodayProgress"),
  // Quiz game
  quizTag: document.querySelector("#quizTag"),
  quizSentence: document.querySelector("#quizSentence"),
  quizHint: document.querySelector("#quizHint"),
  quizTimer: document.querySelector("#quizTimer"),
  quizChoices: document.querySelector("#quizChoices"),
  quizFeedback: document.querySelector("#quizFeedback"),
  quizContinueBtn: document.querySelector("#quizContinueBtn"),
  quizReport: document.querySelector("#quizReport"),
  quizWrongList: document.querySelector("#quizWrongList")
};

const pronunciationPlayer = new window.WordSnapPronunciationAudio.PronunciationAudioPlayer(
  els.pronunciationAudio
);
const guidedReader = window.WordSnapReader.create({
  player: pronunciationPlayer, storageKey: DB_NAME + ":reader:v1",
  stageSelect: els.stageSelect, sectionSelect: els.sectionSelect, filter: els.deckFilter,
  populateSections, readStudyOptions, stageLabel, isWrongWord, bookEntry, loadReaderWords
});

// Thin storage wrappers preserving clean signatures for sibling modules and tests.
function tx(storeName, mode = "readonly") { return storage.storeTx(state.db, storeName, mode); }
function getAll(storeName) { return storage.getAll(state.db, storeName); }
function getWordsByStage(stage) { return storage.getWordsByStage(state.db, stage); }
function put(storeName, value) { return storage.put(state.db, storeName, value); }
function putBatch(storeName, values) { return storage.putBatch(state.db, storeName, values); }
function remove(storeName, key) { return storage.remove(state.db, storeName, key); }
function clearStore(storeName) { return storage.clearStore(state.db, storeName); }

function setTrainingSessionState(sessionState) {
  guidedReader.setTrainingActive(sessionState === "playing" || sessionState === "answered");
  if (els.views.train) els.views.train.dataset.sessionState = sessionState;
  if (els.trainerPanel) els.trainerPanel.dataset.sessionState = sessionState;
}

function setTrainingFeedback(text) {
  if (!els.feedback) return;
  els.feedback.textContent = text;
  els.feedback.hidden = !text;
}

function setStageRetry(stage = "") {
  state.failedStage = stage;
  if (!els.stageRetryBtn) return;
  els.stageRetryBtn.hidden = !stage;
  els.stageRetryBtn.disabled = false;
}

function setTrainingHint(text) {
  if (!els.hint) return;
  els.hint.textContent = text;
  els.hint.hidden = !text;
}

function setTrainingTag(text) {
  if (!els.tag) return;
  els.tag.textContent = text;
  els.tag.hidden = !text;
}

function trainingResumeValue(session) {
  if (!session) return null;
  const sourceWords = (session.sourceWords || []).map((word) => word.id).filter(Boolean);
  return {
    grade: session.grade,
    section: session.section,
    selection: session.selection,
    reviewLabel: session.reviewLabel,
    practiceMode: session.practiceMode,
    kind: session.kind,
    studyKey: session.studyKey,
    dailyTaskKey: session.dailyTaskKey,
    wordIds: [session.answered ? null : session.current?.id, ...session.queue.map((word) => word.id)].filter(Boolean),
    sourceWordIds: sourceWords,
    currentId: session.current?.id || null,
    answered: Boolean(session.answered),
    stats: {
      total: session.total,
      done: session.done,
      correct: session.correct,
      fast: session.fast,
      skipped: session.skipped || 0,
      wrongWordIds: (session.wrongWords || []).map((word) => word.id).filter(Boolean),
      slowWordIds: (session.slowWords || []).map((word) => word.id).filter(Boolean)
    },
    savedAt: Date.now()
  };
}

function saveTrainingResume(session) {
  const value = trainingResumeValue(session);
  state.trainingResume = value;
  return put("meta", { key: TRAINING_RESUME_META_KEY, value, at: Date.now() });
}

function clearTrainingResume() {
  state.trainingResume = null;
  return put("meta", { key: TRAINING_RESUME_META_KEY, value: null, at: Date.now() });
}

function slugWord(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "word";
}

function normalizeBuiltinWord(word, index, list) {
  const grade = list.grade || "初三课本单元词汇";
  const source = list.source || "初三课本单元词汇";
  const idGrade = list.idGrade || grade;
  const stageKey = encodeURIComponent(idGrade).replace(/%/g, "").toLowerCase();
  const id = list.legacyIds
    ? `builtin-${word.en.toLowerCase()}`
    : `builtin-${stageKey}-${String(word.idOrder || index + 1).padStart(4, "0")}-${slugWord(word.idEn || word.en)}`;
  return {
    id,
    en: word.en.trim(),
    zh: word.zh.trim(),
    pos: word.pos || "",
    notes: word.notes || "",
    grade,
    goals: list.goals || [grade],
    source,
    sourceType: "builtin",
    frequency: Number(word.frequency || 0),
    createdAt: 0,
    order: index + 1,
    book: word.book || 0,
    unit: word.unit || 0,
    unitSenses: word.unitSenses || null,
    fixedMode: word.fixedMode || "",
    choiceCount: Number(word.choiceCount || 0),
    promptText: word.promptText || "",
    promptLabel: word.promptLabel || "",
    answerText: word.answerText || "",
    answerFeedback: word.answerFeedback || "",
    contextSentence: word.contextSentence || "",
    choiceOptions: Array.isArray(word.choiceOptions) ? word.choiceOptions : null
  };
}

function stageLoadMessage(stage, failed = false) {
  stage = stageLabel(stage);
  if (failed) return `${stage} 加载失败，点击重试或访问备用入口：${BACKUP_SITE_URL}`;
  return `正在加载 ${stage}...`;
}

function versionedAssetSrc(src, version) {
  const separator = src.includes("?") ? "&" : "?";
  return `${src}${separator}v=${encodeURIComponent(version)}`;
}

async function seedStageWords(stage, list, version) {
  const metaKey = `builtinStageVersion:${stage}`;
  const seedMeta = await storage.getMeta(state.db, metaKey);
  const existing = await getWordsByStage(stage);
  const hasBuiltinWords = existing.some((word) => word.sourceType === "builtin" && !word.archived);
  if (seedMeta?.value === version && hasBuiltinWords) return;
  // 先按原始位置生成 ID，再去重，避免清理重复数据时让已有学习记录串到别的单词。
  const rows = (list.words || [])
    .map((word, index) => normalizeBuiltinWord(word, index, list))
    .filter((word) => word.en && word.zh);
  const words = dedupeVocabularyEntries(rows);
  if (list.listCounts) {
    // 同词同义只保留一份记录，但在原表的每个 List 都有自己的位置。
    const byKey = new Map(words.map((word) => [vocabularyEntryKey(word), word]));
    let offset = 0;
    list.listCounts.forEach((count, index) => {
      for (const row of rows.slice(offset, offset + count)) {
        const word = byKey.get(vocabularyEntryKey(row));
        word.listOrders ??= {};
        word.listOrders[index + 1] = row.order;
      }
      offset += count;
    });
  }
  await storage.replaceBuiltinStageWords(state.db, stage, words);
  await put("meta", { key: metaKey, value: version, at: Date.now() });
}

async function isStageSeeded(stage, version) {
  const metaKey = `builtinStageVersion:${stage}`;
  const seedMeta = await storage.getMeta(state.db, metaKey);
  if (seedMeta?.value !== version) return false;
  return (await getWordsByStage(stage)).some((word) => word.sourceType === "builtin" && !word.archived);
}

async function ensureStageLoaded(stage) {
  if (state.stageLoads.has(stage)) return state.stageLoads.get(stage);
  const entry = window.WORD_SNAP_BUILTIN_MANIFEST?.stages?.[stage];
  if (!entry) return false;
  const promise = (async () => {
    if (await isStageSeeded(stage, entry.version)) {
      if (state.failedStage === stage) setStageRetry();
      return true;
    }
    setStageRetry();
    setTrainingFeedback(stageLoadMessage(stage));
    try {
      await loadScriptWithRetry(versionedAssetSrc(entry.src, entry.version));
      const list = window.WORD_SNAP_STAGE_LISTS?.[stage];
      if (!list?.words?.length) throw new Error(`${stage}词库数据为空`);
      await seedStageWords(stage, list, entry.version);
      setStageRetry();
      if (!state.session && els.feedback.textContent === stageLoadMessage(stage)) {
        setTrainingFeedback("");
      }
      return true;
    } catch (error) {
      setStageRetry(stage);
      setTrainingFeedback(stageLoadMessage(stage, true));
      throw error;
    }
  })();
  state.stageLoads.set(stage, promise);
  try {
    return await promise;
  } catch (error) {
    state.stageLoads.delete(stage);
    throw error;
  }
}

async function retryStageLoad() {
  const stage = state.failedStage || els.stageSelect.value;
  if (!stage) return;
  state.stageLoads.delete(stage);
  if (els.stageRetryBtn) els.stageRetryBtn.disabled = true;
  setTrainingFeedback(stageLoadMessage(stage));
  try {
    await ensureStageLoaded(stage);
    await loadState();
  } catch {
    return;
  } finally {
    if (els.stageRetryBtn) els.stageRetryBtn.disabled = false;
  }
  renderAll();
}

function archiveWord(word) {
  const grade = RENAMED_STAGE_LEGACY_NAMES.has(word.grade)
    ? word.grade.replace("暑期必背词汇", "课本单元词汇") : word.grade;
  return { ...word, grade, archived: true };
}

async function seedBuiltinWords() {
  const allWords = await getAll("words");
  // 历史版本可能仍以旧阶段名保存错词。保留原 ID，不将退役词混入当前训练。
  const retired = allWords.filter((word) => word.sourceType === "builtin" && !word.archived
    && !STAGES.includes(word.grade) && !PAUSED_STAGES.has(word.grade));
  if (retired.length) {
    await putBatch("words", retired.map(archiveWord));
  }
  await put("meta", { key: "builtinSeedVersion", value: BUILTIN_SEED_VERSION, at: Date.now() });
  await put("meta", { key: "builtinSeeded", value: true, at: Date.now() });
}

// ============ 打卡系统 ============

async function loadStreaks() {
  const streaks = await getAll("streaks");
  state.streaks = new Map(streaks.map((streak) => [streak.key, streak]));
  for (const streak of streaks) {
    const updated = reconcileTrainingStreak(streak, getTodayStr(), getYesterdayStr());
    if (updated !== streak) await saveStreak(updated);
  }
}

async function saveStreak(streak) {
  await put("streaks", streak);
  state.streaks.set(streak.key, streak);
}

async function resetStreak(kind, grade) {
  const key = makeProgressKey(kind, grade);
  await new Promise((resolve, reject) => {
    const request = tx("streaks", "readwrite").delete(key);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  state.streaks.delete(key);
  renderDailyProgress();
}

function getTodayStr() {
  return getDailyDateKey();
}

function getYesterdayStr() {
  return getDailyDateKey(Date.now() - 86400000);
}

function getStreak(kind, grade) {
  return state.streaks.get(makeProgressKey(kind, grade)) || null;
}

function finalReviewTrackForStage(stage = els.stageSelect.value) {
  return finalReview.trackForStage(stage) || state.finalReview?.activeTrack || "junior";
}

async function saveFinalReview() {
  if (!state.finalReview) return;
  await put("meta", { key: FINAL_REVIEW_META_KEY, value: state.finalReview, at: Date.now() });
}

function finalReviewToday(trackKey = state.finalReview?.activeTrack) {
  if (!state.finalReview || !trackKey) return { words: 0, correct: 0, activated: false, points: 0 };
  return finalReview.getDay(state.finalReview, trackKey, getTodayStr());
}

function renderFinalReview() {
  if (!state.finalReview || !els.finalReviewEntry) return;
  const trackKey = state.finalReview.activeTrack;
  const track = finalReview.getTrack(trackKey);
  const day = finalReviewToday(trackKey);
  const points = finalReview.totalPoints(state.finalReview, trackKey);
  const completedDays = finalReview.activatedDays(state.finalReview, trackKey);
  const countdown = finalReview.countdown(state.finalReview.examDate);
  const accuracy = finalReview.accuracyFor(day);
  const qualified = finalReview.qualifies(day, trackKey);
  const progress = Math.min(100, Math.round((day.words / track.dailyWords) * 100));
  const scoreText = `${points}/${track.totalScore}`;
  const examText = finalReview.formatDate(state.finalReview.examDate);

  els.finalReviewEntryMeta.textContent = `${scoreText} · 今日 ${day.words}/${track.dailyWords}`;
  els.finalReviewEntryDays.textContent = countdown > 0 ? `剩 ${countdown} 天` : "冲刺中";
  els.finalReviewEntry.classList.toggle("is-ready", qualified && !day.activated);
  els.finalReviewEntry.classList.toggle("is-complete", day.activated);
  els.finalReviewEntry.setAttribute("aria-label", `${track.label}期末冲刺，${scoreText}，距离期末${countdown}天`);

  if (!els.finalReviewDialog.open) return;
  els.finalReviewTrack.value = trackKey;
  els.finalReviewExamDate.value = state.finalReview.examDate;
  els.finalReviewCountdown.textContent = countdown > 0 ? `${countdown}天` : "今天";
  els.finalReviewExamLabel.textContent = `考试日 ${examText}`;
  els.finalReviewTrackLabel.textContent = track.label;
  els.finalReviewScore.textContent = points;
  els.finalReviewTotalScore.textContent = `/${track.totalScore} 分`;
  els.finalReviewDayLabel.textContent = `第 ${completedDays}/${track.days} 天`;
  els.finalReviewTodayProgress.style.width = `${progress}%`;
  els.finalReviewWords.textContent = `${day.words} / ${track.dailyWords} 词`;
  els.finalReviewAccuracy.textContent = `正确率 ${accuracy}% / ${track.accuracy}%`;
  els.finalReviewToday.classList.toggle("is-ready", qualified && !day.activated);
  els.finalReviewToday.classList.toggle("is-complete", day.activated);
  els.finalReviewTodayPoints.textContent = day.activated ? "已得 +10" : "+10";
  if (day.activated) {
    els.finalReviewTodayStatus.textContent = "今日已完成，继续保持";
    els.finalReviewHint.textContent = "今天的 10 分已经加入期末冲刺总分，明天继续点亮下一格。";
  } else if (qualified) {
    els.finalReviewTodayStatus.textContent = "条件已达成，可以打卡";
    els.finalReviewHint.textContent = `太棒了，${day.words} 词、${accuracy}% 正确率已达到今日标准。点击下方按钮领取 +10 分。`;
  } else {
    els.finalReviewTodayStatus.textContent = day.words ? "继续完成今日目标" : "准备开始今天的 200 词";
    els.finalReviewHint.textContent = `需要至少 ${track.dailyWords} 词，且正确率不低于 ${track.accuracy}%。当前还差 ${Math.max(0, track.dailyWords - day.words)} 词。`;
  }
  els.finalReviewActivate.disabled = !qualified || day.activated || completedDays >= track.days;
  els.finalReviewActivate.textContent = day.activated ? "今日已打卡" : completedDays >= track.days ? "冲刺已完成" : "激活今日 +10 分";
  els.finalReviewDays.innerHTML = Array.from({ length: track.days }, (_, index) => {
    const active = index < completedDays;
    return `<span class="final-review-day${active ? " is-active" : ""}"><b>${active ? "✓" : index + 1}</b><small>第 ${index + 1} 天</small></span>`;
  }).join("");
}

async function recordFinalReviewActivity(word, isCorrect) {
  const trackKey = finalReviewTrackForStage(word?.grade);
  if (!state.finalReview || !trackKey || !word) return;
  state.finalReview = finalReview.addActivity(state.finalReview, trackKey, 1, isCorrect, {
    stage: word.grade,
    now: Date.now()
  });
  await saveFinalReview();
  renderFinalReview();
}

function openFinalReview() {
  if (!state.finalReview) return;
  renderFinalReview();
  if (typeof els.finalReviewDialog.showModal === "function") els.finalReviewDialog.showModal();
  else els.finalReviewDialog.setAttribute("open", "");
  renderFinalReview();
}

function closeFinalReview() {
  if (typeof els.finalReviewDialog.close === "function") els.finalReviewDialog.close();
  else els.finalReviewDialog.removeAttribute("open");
}

async function saveFinalReviewSettings() {
  if (!state.finalReview) return;
  const trackKey = els.finalReviewTrack.value;
  const examDate = els.finalReviewExamDate.value;
  if (!finalReview.TRACKS[trackKey] || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) {
    showToast("请先选择有效的考试日期");
    return;
  }
  state.finalReview = finalReview.normalizeState({ ...state.finalReview, activeTrack: trackKey, examDate });
  await saveFinalReview();
  renderFinalReview();
  showToast("期末冲刺设置已保存");
}

async function activateFinalReviewDay() {
  if (!state.finalReview) return;
  const trackKey = state.finalReview.activeTrack;
  const result = finalReview.activateDay(state.finalReview, trackKey, getTodayStr(), Date.now());
  if (!result.changed) {
    showToast(result.reason === "already" ? "今天已经打卡过了" : "完成 200 词并达到正确率后才能打卡");
    return;
  }
  state.finalReview = result.state;
  await saveFinalReview();
  renderFinalReview();
  showToast("🎯 今日 +10 分已点亮，继续保持！", { variant: "achievement", duration: 3200 });
}

async function recordDailyActivity(kind, grade) {
  const threshold = getCheckinThreshold(kind, grade);
  if (!threshold) return;
  const key = makeProgressKey(kind, grade);
  const next = advanceDailyProgress(getStreak(kind, grade), 1, threshold, getTodayStr(), getYesterdayStr());
  next.key = key;
  await saveStreak(next);
  if (next.justCheckedIn) showToast(`🔥 ${kind === "train" ? "刷词" : "刷题"}达标，今日火花已点亮`);
  renderDailyProgress();
}

function showToast(message, options = {}) {
  const toast = document.createElement("div");
  const variant = String(options.variant || "").trim();
  const duration = Math.max(800, Number(options.duration || 2500));
  toast.className = `toast-notification${variant ? ` ${variant}` : ""}`;
  toast.textContent = message;
  toast.setAttribute("role", variant === "achievement" ? "alert" : "status");
  toast.setAttribute("aria-live", "polite");
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("show"));
  setTimeout(() => {
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

function renderStreakCard(card, progressEl, kind, grade) {
  const threshold = getCheckinThreshold(kind, grade);
  card.hidden = !threshold;
  card.parentElement?.classList.toggle("without-streak", !threshold);
  if (!threshold) return;
  const streak = getStreak(kind, grade) || {};
  const todayCount = streak.progressDate === getTodayStr() ? Number(streak.todayCount || 0) : 0;
  const checked = streak.lastCheckIn === getTodayStr();
  progressEl.textContent = `今日 ${todayCount}/${threshold}`;
  card.classList.toggle("checked-in", checked);
  card.title = checked ? "今日火花已点亮" : `每日 ${threshold} ${kind === "train" ? "词" : "题"}点亮火花`;
  card.setAttribute("aria-label", `${card.title}，${progressEl.textContent}`);
}

function renderDailyProgress() {
  renderStreakCard(els.trainStreakCard, els.trainTodayProgress, "train", els.stageSelect.value);
  renderStreakCard(els.quizStreakCard, els.quizTodayProgress, "quiz", els.quizStage.value);
}

async function loadState() {
  // 暂停的教材只从当前学习范围移除，保留本地原词、答题记录和备份。
  const stores = await storage.readStores(state.db, ["words", "records", "meta", "quizWrongAnswers"]);
  state.words = stores.words.filter((word) => !PAUSED_STAGES.has(word.grade));
  rebuildWordIndex();
  const records = stores.records;
  const meta = stores.meta;
  const quizWrong = stores.quizWrongAnswers;
  state.studyPreferences = new Map(meta.filter((entry) => entry.key?.startsWith("studyOptions:"))
    .map((entry) => [entry.key.slice("studyOptions:".length), entry.value]));
  state.records = new Map(records.map((record) => [record.wordId, record]));
  state.quizWrongRecords = new Map(quizWrong
    .filter((r) => !PAUSED_STAGES.has(r.grade) && !String(r.questionId).startsWith("g11-"))
    .map((r) => [r.questionId, r]));
  state.quizStats = new Map(meta
    .filter((entry) => entry.key?.startsWith("quizStats:"))
    .map((entry) => [entry.key.replace("quizStats:", ""), entry.value || { attempted: 0, correct: 0, fast: 0 }]));
  state.rotationQueues = new Map(meta
    .filter((entry) => entry.key?.startsWith(ROTATION_META_PREFIX))
    .map((entry) => [entry.key, entry.value]));
  state.dailyTasks = new Map(meta
    .filter((entry) => entry.key?.startsWith(DAILY_TASK_META_PREFIX))
    .map((entry) => [entry.key, entry.value]));
  const resizedTasks = [];
  for (const [key, task] of state.dailyTasks) {
    if (!key.startsWith(`${DAILY_TASK_META_PREFIX}${getDailyDateKey()}:`)) continue;
    const resized = resizeDailyTask(task);
    if (!resized.changed) continue;
    state.dailyTasks.set(key, resized.task);
    resizedTasks.push({ key, value: resized.task, at: Date.now() });
  }
  if (resizedTasks.length) await putBatch("meta", resizedTasks);
  state.fullStageCelebrations = new Set(meta
    .filter((entry) => entry.key?.startsWith(FULL_STAGE_CELEBRATION_META_PREFIX))
    .map((entry) => entry.key));
  state.wordbookSaved = new Map(meta.filter((entry) => entry.key?.startsWith("wordbook:v1:") && entry.value)
    .map((entry) => [entry.key.slice("wordbook:v1:".length), entry.value]));
  state.wordbookIndexVersion += 1;
  state.learningDays = new Set(meta.filter((entry) => entry.key?.startsWith("learningDay:v1:"))
    .map((entry) => entry.key.slice("learningDay:v1:".length)));
  state.learningCompletions = new Map(meta.filter((entry) => entry.key?.startsWith("learningCompletion:v1:") && entry.value)
    .map((entry) => [entry.key.slice("learningCompletion:v1:".length), entry.value]));
  state.learningFlow = meta.find((entry) => entry.key === "learningFlow:v1")?.value || null;
  state.trainingResume = meta.find((entry) => entry.key === TRAINING_RESUME_META_KEY)?.value || null;
  state.finalReview = finalReview.normalizeState(meta.find((entry) => entry.key === FINAL_REVIEW_META_KEY)?.value);
  window.WordSnapBuddy?.init(state.db, meta, getDailyDateKey, switchView);
  if (PAUSED_STAGES.has(state.learningFlow?.report?.grade)) state.learningFlow = null;
  if (state.learningFlow && state.learningFlow.version !== 2 && state.learningFlow.phase !== "done") {
    const flow = state.learningFlow;
    const ids = new Set(flow.report?.wrongWordIds || []);
    flow.spelling = makeSpellingItems(state.words.filter((word) => ids.has(word.id)));
    flow.version = 2;
    flow.index = 0;
    flow.response = null;
    flow.scores = {spelling: 0};
    flow.phase = flow.spelling.length ? "spelling" : "done";
    if (flow.phase === "done") {
      await recordLearningDay();
      await recordLearningCompletion(flow);
    }
    await saveLearningFlow();
  }
  els.resumeFlowBtn.hidden = !(state.learningFlow && state.learningFlow.phase !== "done") && !state.trainingResume;
  await loadStreaks();

  renderAll();
  renderFinalReview();
}

function rebuildWordIndex() {
  state.stageIndex = new Map();
  state.wordByKey = new Map();
  state.choicePools = new Map();
  state.choicePoolAll = [];
  state.selectionCache.clear();
  const allChoiceWords = [];
  const allChoiceIds = new Set();
  for (const word of state.words) {
    if (word.archived) continue;
    const normalizedKey = String(word.en || "").trim().toLowerCase();
    if (normalizedKey && !state.wordByKey.has(normalizedKey)) state.wordByKey.set(normalizedKey, word);
    const stages = new Set([word.grade, ...(word.goals || [])].filter(Boolean));
    for (const stage of stages) {
      if (!state.stageIndex.has(stage)) state.stageIndex.set(stage, []);
      state.stageIndex.get(stage).push(word);
    }
    if (word.en && word.zh && !allChoiceIds.has(word.id)) {
      allChoiceIds.add(word.id);
      allChoiceWords.push(word);
    }
  }
  state.choicePoolAll = allChoiceWords;
  for (const [stage, words] of state.stageIndex) {
    state.choicePools.set(stage, uniqueById(words.filter((word) => word.en && word.zh)));
  }
}

function switchView(view) {
  if (view !== "buddy" && location.hash === "#buddy") history.replaceState(null, "", location.pathname + location.search);
  document.body.dataset.activeView = view;
  els.tabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.view === view));
  els.mobileViewButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.mobileView === view);
  });
  els.mobileMoreButton?.classList.toggle("active", ["battle", "decks", "quiz"].includes(view));
  Object.entries(els.views).forEach(([name, el]) => el.classList.toggle("active", name === view));
  window.WordSnapBuddy?.visit(view === "buddy");
  if (els.mobileMoreMenu?.matches(":popover-open")) els.mobileMoreMenu.hidePopover();
  renderAll();
  if (view === "quiz") quizModule.updateQuizSizeOptions(moduleContext());
  if (view === "decks") prepareWordbookStages();
  window.scrollTo({ top: 0, behavior: "auto" });
}

function stageMatches(word, stage) {
  return !word.archived && (word.grade === stage || (word.goals || []).includes(stage));
}

function stageLabel(stage) {
  return String(stage || "").replace(/^(初[一二三])课本单元词汇$/, "$1期末课内复习词汇");
}

function reportLabel(report) {
  return [report.reviewLabel || stageLabel(report.grade), report.selection].filter(Boolean).join(" · ");
}

const UNITS_PER_BOOK = 4;

function textbookUnitLabel(entry, unit) {
  const book = entry.books[Math.floor((unit - 1) / UNITS_PER_BOOK)];
  return `${book} · Unit ${(unit - 1) % UNITS_PER_BOOK + 1}`;
}

function addBookSections(entry, select) {
  entry.books.forEach((book, index) => {
    const start = index * UNITS_PER_BOOK;
    const counts = entry.unitCounts.slice(start, start + UNITS_PER_BOOK);
    const total = counts.reduce((sum, count) => sum + count, 0);
    const group = document.createElement("optgroup");
    group.label = book;
    // 正数是全套教材的单元序号，负数表示某一整册，空值为全部。
    group.append(new Option(`${book} · 全册 · ${total} 词`, -(index + 1)));
    counts.forEach((count, i) => {
      const unit = start + i + 1;
      group.append(new Option(`${textbookUnitLabel(entry, unit)} · ${count} 词`, unit));
    });
    select.append(group);
  });
}

function populateSections(select, grade, custom) {
  const entry = window.WORD_SNAP_BUILTIN_MANIFEST.stages[grade];
  const { topics, unitCounts, books } = entry || {};
  const sections = !custom && (topics || unitCounts);
  const allLabel = books ? `两册全部 · ${entry.count} 词` : topics ? "全部 List" : "全部单元";
  select.replaceChildren(new Option(allLabel, ""));
  if (sections && books) addBookSections(entry, select);
  else if (sections) sections.forEach((item, index) => {
    const label = topics ? `List ${index + 1} · ${item}` : `Unit ${index + 1} · ${item} 词`;
    select.add(new Option(label, index + 1));
  });
  return Boolean(sections);
}

function renderStudyOptions() {
  const grade = els.stageSelect.value;
  const key = grade + ":" + els.deckFilter.value;
  if (els.sectionSelect.dataset.key === key) return;
  els.sectionSelect.dataset.key = key;
  const entry = window.WORD_SNAP_BUILTIN_MANIFEST.stages[grade];
  const { topics, books } = entry || {};
  const custom = els.deckFilter.value === "custom";
  const sections = populateSections(els.sectionSelect, grade, custom);
  const sortable = !custom && (topics || books || grade === "初中688高频词");
  document.querySelector("#studyOptions").hidden = !sections && !sortable;
  document.querySelector("#sectionField").hidden = !sections;
  document.querySelector("#sectionCaption").textContent = books ? "教材与单元" : topics ? "主题列表" : "复习单元";
  els.orderField.hidden = !sortable;
  const saved = readStudyOptions(grade);
  if (sections && saved?.section && [...els.sectionSelect.options].some((o) => o.value === saved.section)) {
    els.sectionSelect.value = saved.section;
  }
  setStudyOrder(sortable && saved?.ordered ? "ordered" : "random");
}

function setStudyOrder(order) {
  els.orderButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.order === order);
    button.setAttribute("aria-pressed", String(button.dataset.order === order));
  });
  els.orderField.dataset.order = order;
}

function isOrdered() {
  return !els.orderField.hidden && els.orderField.dataset.order === "ordered";
}

function studySuffix() {
  const section = els.sectionSelect.value;
  return (section ? ":section:" + section : "") + (isOrdered() ? ":ordered" : "");
}

function studyLabel() {
  const option = els.sectionSelect.selectedOptions[0];
  const allBooks = !els.orderField.hidden && window.WORD_SNAP_BUILTIN_MANIFEST.stages[els.stageSelect.value]?.books;
  return [option?.value || allBooks ? option.text.replace(/ · \d+ 词$/, "") : "",
    els.orderField.hidden ? "" : isOrdered() ? "正序" : "乱序"].filter(Boolean).join(" · ");
}

function readStudyOptions(grade) {
  // 切换后立刻刷新时，IndexedDB 中尚未提交的设置可能丢失。
  try {
    const saved = JSON.parse(localStorage.getItem(DB_NAME + ":studyOptions:" + grade));
    if (typeof saved?.section === "string" && typeof saved.ordered === "boolean") return saved;
  } catch { /* 受限浏览器仍可读取原来的数据库设置。 */ }
  return state.studyPreferences.get(grade);
}

function saveStudyOptions() {
  const grade = els.stageSelect.value;
  const value = { section: els.sectionSelect.value, ordered: isOrdered() };
  state.studyPreferences.set(grade, value);
  try {
    localStorage.setItem(DB_NAME + ":studyOptions:" + grade, JSON.stringify(value));
  } catch {
    put("meta", { key: "studyOptions:" + grade, value });
  }
  renderAll();
}

function wordInSection(word, section) {
  if (!section) return word;
  if (section < 0) return word.book === -section ? word : null;
  if (word.listOrders?.[section]) {
    return { ...word, order: word.listOrders[section], notes: word.notes.replace(/^List \d+/, "List " + section) };
  }
  if (word.unitSenses?.[section]) return { ...word, ...word.unitSenses[section], unit: section };
  return word.unit === section ? word : null;
}

function selectWords(words, stage, filter, section) {
  const source = words === state.words && state.stageIndex.has(stage)
    ? state.stageIndex.get(stage)
    : words;
  const eligible = source.filter((word) => {
    const sourceOk = filter === "all" || (filter === "builtin" && word.sourceType === "builtin") || (filter === "custom" && word.sourceType === "custom");
    return sourceOk && stageMatches(word, stage);
  });
  return section ? eligible.map((word) => wordInSection(word, section)).filter(Boolean) : eligible;
}

async function loadReaderWords(stage, filter, section) {
  await ensureStageLoaded(stage);
  const rows = await getWordsByStage(stage);
  const selected = selectWords(rows, stage, filter, section);
  if (!selected.some((word) => word.sourceType === "custom")) return { words: selected, skipped: 0 };

  // Imported terms borrow an existing recording only when the pronunciation key matches.
  await prepareWordbookStages();
  await Promise.all(STAGES.map((availableStage) => ensureStageLoaded(availableStage)));
  await loadState();
  const { normalizeAudioTerm } = window.WordSnapPronunciationAudio;
  const terms = new Set(state.words.filter((word) => word.sourceType === "builtin")
    .map((word) => normalizeAudioTerm(word.en)));
  const words = selected.flatMap((word) => {
    if (word.sourceType === "builtin") return [word];
    return terms.has(normalizeAudioTerm(word.en)) ? [{ ...word, sourceType: "builtin" }] : [];
  });
  return { words, skipped: selected.length - words.length };
}

function getEligibleWords() {
  const stage = els.stageSelect.value;
  const filter = els.deckFilter.value;
  const section = Number(els.sectionSelect.value) || 0;
  const ordered = isOrdered();
  const cacheKey = `${stage}|${filter}|${section}|${ordered ? "ordered" : "random"}`;
  const cached = state.selectionCache.get(cacheKey);
  if (cached) return cached;
  const selected = selectWords(state.words, stage, filter, section);
  const result = ordered
    ? [...selected].sort((a, b) => (a.order || Infinity) - (b.order || Infinity))
    : selected;
  state.selectionCache.set(cacheKey, result);
  return result;
}

function getRecord(wordId) {
  return state.records.get(wordId) || {
    wordId,
    seen: 0,
    correct: 0,
    wrong: 0,
    fast: 0,
    slow: 0,
    mastery: 0,
    reviewCount: 0,
    lastReviewedAt: 0,
    lastWrongAt: 0,
    lastSlowAt: 0,
    history: [],
    retrievability: 0,
    forgettingRisk: 1,
    memoryState: "new",
    lastSeenAt: 0,
    nextReviewAt: 0,
    firstLearnedAt: 0,
    reviewStep: -1,
    fsrsCard: null,
    sevenDayTestedAt: 0,
    sevenDayCorrect: false,
    sevenDayTestMode: ""
  };
}

function buildDailyTaskKey(
  stage = els.stageSelect.value,
  filter = els.deckFilter.value,
  today = getDailyDateKey()
) {
  return `${DAILY_TASK_META_PREFIX}${today}:${encodeURIComponent(stage)}:${filter}${studySuffix()}`;
}

function getDailyTaskPreview() {
  return planDailyTask(getEligibleWords(), state.records, {
    limit: DAILY_TASK_LIMIT, ordered: isOrdered()
  });
}

function getPendingDailyTaskIds(task) {
  const existingIds = new Set(state.words.filter((word) => !word.archived).map((word) => word.id));
  const completedIds = new Set(task?.completedIds || []);
  return (task?.wordIds || []).filter((id) => existingIds.has(id) && !completedIds.has(id));
}

function getBuiltinStageWords(stage = els.stageSelect.value) {
  return state.words.filter((word) => {
    return word.sourceType === "builtin" && stageMatches(word, stage) && word.en && word.zh;
  });
}

function getFullStageCompletion(stage = els.stageSelect.value) {
  return getTodayStageCompletion(getBuiltinStageWords(stage), state.records);
}

function buildFullStageCelebrationKey(stage, today = getDailyDateKey()) {
  return `${FULL_STAGE_CELEBRATION_META_PREFIX}${today}:${encodeURIComponent(stage)}`;
}

function showFullStageCelebration() {
  els.dailyTaskPanel?.classList.add("achievement-unlocked");
  setTimeout(() => els.dailyTaskPanel?.classList.remove("achievement-unlocked"), 900);
  showToast("太棒了，一天完成所有单词！", {
    variant: "achievement",
    duration: 1800
  });
}

async function maybeCelebrateFullStage(stage) {
  const completion = getFullStageCompletion(stage);
  if (!completion.isComplete) return false;
  const key = buildFullStageCelebrationKey(stage);
  if (state.fullStageCelebrations.has(key)) return false;
  state.fullStageCelebrations.add(key);
  await put("meta", {
    key,
    value: {
      stage,
      date: getDailyDateKey(),
      total: completion.total,
      completedAt: Date.now()
    },
    at: Date.now()
  });
  renderDailyTask();
  showFullStageCelebration();
  return true;
}

async function ensureDailyTask() {
  const key = buildDailyTaskKey();
  const existing = state.dailyTasks.get(key);
  if (existing) return { key, task: existing };

  const preview = getDailyTaskPreview();
  const task = {
    date: getDailyDateKey(),
    stage: els.stageSelect.value,
    filter: els.deckFilter.value,
    wordIds: preview.wordIds,
    dueWordIds: preview.dueWordIds,
    newWordIds: preview.newWordIds,
    dueCount: preview.dueCount,
    newCount: preview.newCount,
    completedIds: [],
    createdAt: Date.now(),
    completedAt: 0
  };
  state.dailyTasks.set(key, task);
  await put("meta", { key, value: task, at: Date.now() });
  return { key, task };
}

async function completeDailyTaskItem(key, wordId, options = {}) {
  if (!key) return;
  const task = state.dailyTasks.get(key);
  if (!task) return;
  const { task: updated, changed } = creditDailyTask(task, wordId, options);
  if (!changed) return;
  state.dailyTasks.set(key, updated);
  await put("meta", { key, value: updated, at: Date.now() });
}

async function syncDailyTaskFromTraining(word, isCorrect, session) {
  if (!isCorrect || !word || !session) return;
  if (session.dailyTaskKey) {
    await completeDailyTaskItem(session.dailyTaskKey, word.id);
    return;
  }
  if (session.kind === "weak") {
    // 复练只补记已经包含这个词的今日任务，不挤掉首页其他年级的新词。
    const prefix = DAILY_TASK_META_PREFIX + getDailyDateKey() + ":";
    for (const [key, task] of state.dailyTasks) {
      if (key.startsWith(prefix) && task.stage === word.grade && task.wordIds.includes(word.id)) {
        await completeDailyTaskItem(key, word.id);
      }
    }
    return;
  }
  if (session.studyKey !== buildDailyTaskKey() || word.archived) return;
  const { key } = await ensureDailyTask();
  await completeDailyTaskItem(key, word.id, { allowExternal: true });
}

function renderDailyTask() {
  if (!els.dailyTaskPanel) return;
  const preview = getDailyTaskPreview();
  const key = buildDailyTaskKey();
  const task = state.dailyTasks.get(key);
  const pendingIds = task ? getPendingDailyTaskIds(task) : preview.wordIds;
  const pendingSet = new Set(pendingIds);
  const dueIds = task?.dueWordIds || (task?.wordIds || []).slice(0, task?.dueCount || 0);
  const newIds = task?.newWordIds || (task?.wordIds || []).slice(task?.dueCount || 0);
  const pendingDue = task ? dueIds.filter((id) => pendingSet.has(id)).length : preview.dueCount;
  const pendingNew = task ? newIds.filter((id) => pendingSet.has(id)).length : preview.newCount;
  const retention = getSevenDayRetentionStats(getEligibleWords(), state.records);
  const dueReviewIds = getDueReviewWordIds(getEligibleWords(), state.records, {
    limit: DUE_REVIEW_LIMIT
  });
  const fullStageCompletion = getFullStageCompletion();
  const wrongIds = getEligibleWords().filter(isWrongWord).map((word) => word.id);
  const homeNewWordIds = getTrainingCandidates(getEligibleWords(), "new").map((word) => word.id);
  const resumeCount = (state.learningFlow && state.learningFlow.phase !== "done") || state.trainingResume ? 1 : 0;

  els.dailyDueCount.textContent = pendingDue;
  els.dailyNewCount.textContent = pendingNew;
  els.sevenDayRetention.textContent = retention.rate === null ? "—" : `${retention.rate}%`;
  els.sevenDayPending.textContent = retention.pending;
  if (els.homeDueCount) els.homeDueCount.textContent = pendingDue;
  if (els.homeNewCount) els.homeNewCount.textContent = homeNewWordIds.length;
  if (els.homeWrongCount) els.homeWrongCount.textContent = wrongIds.length;
  if (els.homeResumeCount) els.homeResumeCount.textContent = resumeCount;
  if (els.homeDueBtn) els.homeDueBtn.disabled = !dueReviewIds.length;
  if (els.homeNewBtn) els.homeNewBtn.disabled = !homeNewWordIds.length;
  if (els.homeWrongBtn) els.homeWrongBtn.disabled = !wrongIds.length;
  if (els.homeResumeBtn) els.homeResumeBtn.disabled = !resumeCount;

  const completed = Boolean(task && pendingIds.length === 0);
  els.dailyTaskSummary.textContent = fullStageCompletion.isComplete
    ? `今日已完成本阶段全部 ${fullStageCompletion.total} 词`
    : studyLabel();
  els.dailyTaskSummary.hidden = !els.dailyTaskSummary.textContent;

  els.dailyTaskPanel.dataset.taskState = fullStageCompletion.isComplete
    ? "all-complete"
    : completed
      ? "completed"
      : "pending";
  els.dailyTaskPanel.classList.toggle("completed", completed && !fullStageCompletion.isComplete);
  els.dailyTaskPanel.classList.toggle("all-words-complete", fullStageCompletion.isComplete);
  els.startDailyTaskBtn.disabled = fullStageCompletion.isComplete || pendingIds.length === 0;
  els.startDailyTaskBtn.textContent = fullStageCompletion.isComplete
    ? "本阶段已完成"
    : completed
      ? "今日任务已完成"
      : task
        ? `继续今日任务 (${pendingIds.length})`
        : `开始今日任务 (${preview.total})`;
  els.startDueReviewBtn.disabled = dueReviewIds.length === 0;
  els.startDueReviewBtn.textContent = `复习到期词 (${dueReviewIds.length})`;
}

async function startDailyTask() {
  primePronunciationAudio();
  const { key, task } = await ensureDailyTask();
  const wordIds = getPendingDailyTaskIds(task);
  if (!wordIds.length) {
    renderDailyTask();
    return;
  }
  await startSession({
    wordIds,
    grade: task.stage,
    notice: "今日任务",
    preserveOrder: true,
    sessionKind: "daily",
    dailyTaskKey: key
  });
}

async function startDueReview() {
  primePronunciationAudio();
  const wordIds = getDueReviewWordIds(getEligibleWords(), state.records, {
    limit: DUE_REVIEW_LIMIT
  });
  if (!wordIds.length) {
    renderDailyTask();
    return;
  }
  await startSession({
    wordIds,
    grade: els.stageSelect.value,
    notice: "到期复习",
    preserveOrder: true,
    sessionKind: "due"
  });
}

async function startNewWords() {
  primePronunciationAudio();
  const words = getTrainingCandidates(getEligibleWords(), "new");
  const wordIds = (isOrdered() ? [...words].sort((a, b) => (a.order || Infinity) - (b.order || Infinity)) : words)
    .slice(0, DAILY_TASK_LIMIT).map((word) => word.id);
  if (!wordIds.length) return renderDailyTask();
  await startSession({ wordIds, grade: els.stageSelect.value, notice: "今日新词", preserveOrder: true, sessionKind: "new" });
}

async function startWrongReview() {
  primePronunciationAudio();
  const wordIds = getEligibleWords().filter(isWrongWord).sort((a, b) => priorityScore(b) - priorityScore(a))
    .slice(0, DUE_REVIEW_LIMIT).map((word) => word.id);
  if (!wordIds.length) return renderDailyTask();
  await startSession({ wordIds, grade: els.stageSelect.value, notice: "错词复习", preserveOrder: true, sessionKind: "weak" });
}

async function resumeLastTraining() {
  if (state.learningFlow && state.learningFlow.phase !== "done") return renderLearningFlow(true);
  const resume = state.trainingResume;
  if (!resume) return renderDailyTask();
  const wordsById = new Map(state.words.map((word) => [word.id, word]));
  const restoreWords = (ids) => (ids || []).map((id) => wordsById.get(id)).filter(Boolean);
  if (resume.answered && !resume.wordIds?.length && resume.currentId) {
    const current = wordsById.get(resume.currentId);
    if (!current) return clearTrainingResume();
    state.session = restoreSessionSnapshot(resume, current);
    await finishSession();
    return;
  }
  if (!resume.wordIds?.length) return renderDailyTask();
  await startSession({
    ...resume,
    wordIds: resume.wordIds,
    resume: true,
    resumeState: resume,
    sourceWords: restoreWords(resume.sourceWordIds),
    preserveOrder: true,
    notice: "继续上次训练"
  });
}

function restoreSessionSnapshot(snapshot, current = null) {
  const stats = snapshot.stats || {};
  const wordsById = new Map(state.words.map((word) => [word.id, word]));
  const sourceWords = (snapshot.sourceWordIds || []).map((id) => wordsById.get(id)).filter(Boolean);
  return {
    queue: [],
    sourceWords: sourceWords.length ? sourceWords : (current ? [current] : []),
    total: Number(stats.total || sourceWords.length || 1),
    grade: snapshot.grade,
    section: Number(snapshot.section || 0),
    selection: snapshot.selection || "",
    studyKey: snapshot.studyKey,
    reviewLabel: snapshot.reviewLabel,
    practiceMode: snapshot.practiceMode || "enToZhChoice",
    current,
    mode: "enToZhChoice",
    sessionStartedAt: Date.now() - Math.max(0, Number(snapshot.savedAt || Date.now()) - Number(snapshot.savedAt || Date.now())),
    startedAt: 0,
    timerId: 0,
    advanceTimerId: 0,
    timingReady: false,
    promptToken: 0,
    rotationKey: null,
    kind: snapshot.kind || "free",
    dailyTaskKey: snapshot.dailyTaskKey || null,
    answered: true,
    done: Number(stats.done || 0),
    correct: Number(stats.correct || 0),
    fast: Number(stats.fast || 0),
    skipped: Number(stats.skipped || 0),
    wrongWords: (stats.wrongWordIds || []).map((id) => wordsById.get(id)).filter(Boolean),
    slowWords: (stats.slowWordIds || []).map((id) => wordsById.get(id)).filter(Boolean),
    notice: "继续上次训练"
  };
}

function isWrongWord(word) {
  return getRecord(word.id).wrong > 0;
}

function isSlowWord(word) {
  return getRecord(word.id).slow > 0;
}

function priorityScore(word) {
  const record = getRecord(word.id);
  const due = record.nextReviewAt && record.nextReviewAt <= Date.now() ? 20 : 0;
  const risk = getForgettingRisk(record);
  return (word.frequency || 0) + record.wrong * 10 + record.slow * 5 - record.mastery + due + risk * 30;
}

function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function getTrainingCandidates(words, scope) {
  if (scope === "wrong" || scope === "weak") return words.filter(isWrongWord);
  if (scope === "slow") return words.filter(isSlowWord);
  if (scope === "new") return words.filter((word) => getRecord(word.id).seen === 0);
  return words;
}

function usesPersistentTrainingRotation(scope) {
  return scope !== "wrong" && scope !== "weak" && scope !== "slow";
}

function buildTrainingRotationKey(scope = els.trainingScope.value) {
  const poolType = scope === "new" ? "new" : "regular";
  return `${ROTATION_META_PREFIX}train:${encodeURIComponent(els.stageSelect.value)}:${els.deckFilter.value}:${poolType}${studySuffix()}`;
}

function buildQuizRotationKey(grade) {
  return `${ROTATION_META_PREFIX}quiz:${encodeURIComponent(grade)}`;
}

async function persistRotationState(key, rotationState) {
  if (!key || !rotationState) return;
  state.rotationQueues.set(key, rotationState);
  await put("meta", { key, value: rotationState, at: Date.now() });
}

async function completePersistentRotationItem(key, itemId) {
  if (!key) return;
  const rotationState = completeRotationItem(state.rotationQueues.get(key), itemId);
  await persistRotationState(key, rotationState);
}

function buildQueue() {
  state.queueNotice = "";
  const words = getEligibleWords();
  const sizeValue = els.sessionSize.value;
  const scope = els.trainingScope.value;
  const candidates = getTrainingCandidates(words, scope);

  if (!words.length) {
    state.queueNotice = "当前阶段没有可训练词。请切换阶段，或先在词库页上传词表。";
    return { queue: [], rotationKey: null, rotationState: null };
  }

  if (!candidates.length) {
    if (scope === "wrong" || scope === "weak") state.queueNotice = "还没有错词。请先完成一轮训练，或把训练范围切回智能混合。";
    if (scope === "slow") state.queueNotice = "还没有慢词。请先完成一轮训练，或把训练范围切回智能混合。";
    if (scope === "new") state.queueNotice = "当前阶段没有新词了。可以改练错词、慢词或全部单词。";
    return { queue: [], rotationKey: null, rotationState: null };
  }

  if (!isOrdered() && !els.sectionSelect.value && sizeValue !== "all" && candidates.length < Number(sizeValue)) {
    state.queueNotice = `当前筛选只有 ${candidates.length} 个词，本轮会练完这些词。`;
  }

  if (!usesPersistentTrainingRotation(scope)) {
    const size = sizeValue === "all" ? candidates.length : Math.min(Number(sizeValue), candidates.length);
    return { queue: (isOrdered() ? candidates : shuffle(candidates)).slice(0, size), rotationKey: null, rotationState: null };
  }

  const rotationKey = buildTrainingRotationKey();
  const candidateIds = candidates.map((word) => word.id);
  const prepared = prepareRotationBatch(
    state.rotationQueues.get(rotationKey),
    candidateIds,
    sizeValue,
    { ordered: isOrdered() }
  );
  const candidatesById = new Map(candidates.map((word) => [word.id, word]));
  const queue = prepared.batch.map((id) => candidatesById.get(id)).filter(Boolean);

  return {
    queue,
    rotationKey,
    rotationState: prepared.state
  };
}

function buildExactTrainingQueue(wordIds, notice, preserveOrder = false, section = 0) {
  const wordsById = new Map(state.words.map((word) => [word.id, word]));
  const seenIds = new Set();
  const queue = (Array.isArray(wordIds) ? wordIds : [])
    .map((id) => wordsById.get(id))
    .map((word) => word && section ? wordInSection(word, section) || word : word)
    .filter((word) => {
      if (!word || seenIds.has(word.id)) return false;
      seenIds.add(word.id);
      return true;
    });
  state.queueNotice = notice || "仅练本轮新增错词。";
  return { queue: preserveOrder ? queue : shuffle(queue), rotationKey: null, rotationState: null };
}

function updateTrainingEstimate() {
  if (state.session) return;
  setTrainingSessionState("idle");
  state.queueNotice = "";
  const words = getEligibleWords();
  const candidates = getTrainingCandidates(words, els.trainingScope.value);
  if (!words.length) {
    state.queueNotice = "当前阶段没有可训练词。请切换阶段，或先在词库页上传词表。";
    els.progressText.textContent = state.queueNotice;
    return;
  }
  if (!candidates.length) {
    const scope = els.trainingScope.value;
    state.queueNotice = scope === "new"
      ? "当前阶段没有新词了。可以改练错词、慢词或全部单词。"
      : scope === "slow"
        ? "还没有慢词。请先完成一轮训练，或把训练范围切回智能混合。"
        : "还没有错词。请先完成一轮训练，或把训练范围切回智能混合。";
    els.progressText.textContent = state.queueNotice;
    return;
  }
  const requested = els.sessionSize.value === "all"
    ? candidates.length
    : Math.min(Math.max(1, Number(els.sessionSize.value) || 1), candidates.length);
  if (!isOrdered() && !els.sectionSelect.value && els.sessionSize.value !== "all"
    && candidates.length < Number(els.sessionSize.value)) {
    state.queueNotice = `当前筛选只有 ${candidates.length} 个词，本轮会练完这些词。`;
  }
  const suffix = els.sessionSize.value === "all"
    ? `全部词 · ${candidates.length} 词`
    : `${requested} 词 · 词库共 ${candidates.length} 词`;
  els.progressText.textContent = state.queueNotice || `${stageLabel(els.stageSelect.value)} · ${suffix}`;
}

function updateSessionSizeOptions() {
  const previous = els.sessionSize.value || "200";
  const options = [
    ["50", "50 词"],
    ["100", "100 词"],
    ["200", "200 词"],
    ["300", "300 词"],
    ["400", "400 词"],
    ["all", "全部词"]
  ];
  els.sessionSize.innerHTML = options
    .map(([value, label], index) => `<option value="${value}"${index === 0 ? " selected" : ""}>${label}</option>`)
    .join("");
  els.sessionSize.value = options.some(([value]) => value === previous) ? previous : "200";
}

function resolvePracticeMode(word, selectedMode = state.session?.practiceMode || els.practiceMode.value) {
  if (word?.fixedMode === "customChoice") return "customChoice";
  if (selectedMode === "audioToZhChoice" && word?.sourceType !== "builtin") return "enToZhChoice";
  if (["zhToEnChoice", "enToZhChoice", "audioToZhChoice"].includes(selectedMode)) return selectedMode;
  return Math.random() < 0.5 ? "zhToEnChoice" : "enToZhChoice";
}

function practiceModeLabel(mode) {
  const labels = {
    audioToZhChoice: "听英文选中文",
    enToZhChoice: "看英文选中文",
    zhToEnChoice: "看中文选英文",
    auto: "智能双选",
    customChoice: "专项选择题"
  };
  return labels[mode] || "看英文选中文";
}

function selectedTrainingVoice() {
  const wallet = window.WordSnapBuddy?.voiceState?.();
  return wallet?.owned && wallet.selected === "bai" ? "bai" : "official";
}

function syncTrainingVoiceControl() {
  if (!els.trainingVoiceField || !els.trainingVoice) return;
  const visible = els.practiceMode.value === "audioToZhChoice";
  els.trainingVoiceField.hidden = !visible;
  if (!visible) {
    els.trainingVoiceHint.hidden = true;
    return;
  }
  const wallet = window.WordSnapBuddy?.voiceState?.();
  const owned = Boolean(wallet?.owned);
  const voice = owned && wallet.selected === "bai" ? "bai" : "official";
  els.trainingVoice.value = voice;
  const baiOption = els.trainingVoice.querySelector('option[value="bai"]');
  if (baiOption) baiOption.disabled = !owned;
  els.trainingVoiceHint.hidden = false;
  els.trainingVoiceHint.textContent = owned
    ? voice === "bai" ? "已解锁，听英文选中文将使用柏老师英文录音。" : "当前使用官方英式发音。"
    : "解锁柏老师语音包后，可在听英文选中文中使用柏老师声音。";
}

async function ensureTrainingVoiceCatalog() {
  if (selectedTrainingVoice() !== "bai" || !window.WordSnapBai?.refresh) return false;
  await window.WordSnapBai.refresh();
  return true;
}

function trainingAudioSource(word) {
  if (selectedTrainingVoice() === "bai" && window.WordSnapBai?.readyEnglish?.([word])) {
    return window.WordSnapBai.english(word);
  }
  return window.WordSnapPronunciationAudio.sourceForWord(word);
}

function trainingAudioFallback(word) {
  return selectedTrainingVoice() === "bai"
    && !window.WordSnapBai?.readyEnglish?.([word]);
}

async function selectTrainingVoice(value) {
  const wallet = window.WordSnapBuddy;
  if (!wallet?.voiceState || !wallet.selectVoice) return syncTrainingVoiceControl();
  if (value === "bai" && !wallet.voiceState().owned) {
    els.trainingVoice.value = "official";
    setTrainingFeedback("柏老师语音包尚未解锁，正在打开兑换入口…");
    await guidedReader.openVoiceOffer?.();
    syncTrainingVoiceControl();
    return;
  }
  try {
    if (value === "bai") await window.WordSnapBai?.refresh?.();
    await wallet.selectVoice(value === "bai" ? "bai" : "official");
    syncTrainingVoiceControl();
  } catch {
    els.trainingVoice.value = selectedTrainingVoice();
    setTrainingFeedback("语音包选择未保存，请稍后重试");
  }
}

function primePronunciationAudio(practiceMode = els.practiceMode.value) {
  if (practiceMode === "audioToZhChoice") pronunciationPlayer.prime();
}

async function startSession(options = {}) {
  if (state.learningFlow && state.learningFlow.phase !== "done") {
    if (!confirm("还有未完成的巩固练习。开始新一轮训练会替换它，确定继续吗？")) {
      renderLearningFlow(true);
      return;
    }
    clearTimeout(flowAdvanceTimer);
    document.querySelector("#learningFlow").hidden = true;
    state.learningFlow = null;
    await saveLearningFlow();
  }
  const practiceMode = els.practiceMode.value;
  const selectedPracticeMode = options.practiceMode || practiceMode;
  // Capture the selected mode before any lazy stage load can trigger a rerender.
  const sessionMode = ["audioToZhChoice", "enToZhChoice", "zhToEnChoice"].includes(selectedPracticeMode)
    ? selectedPracticeMode : "enToZhChoice";
  if (options.practiceMode && ["audioToZhChoice", "enToZhChoice", "zhToEnChoice"].includes(options.practiceMode)) {
    els.practiceMode.value = options.practiceMode;
  }
  primePronunciationAudio(sessionMode);
  if (state.session) {
    clearInterval(state.session.timerId);
    clearTimeout(state.session.advanceTimerId);
    pronunciationPlayer.stop();
  }
  hideTrainContinueButton();
  const stage = Array.isArray(options?.wordIds) && options.grade ? options.grade : els.stageSelect.value;
  if (els.stageSelect.value !== stage) els.stageSelect.value = stage;
  try {
    await ensureStageLoaded(stage);
    await loadState();
  } catch (error) {
    els.progressText.textContent = stageLoadMessage(stage, true);
    return;
  }
  const review = options.sessionKind === "weak";
  const section = review ? 0 : (options.section ?? Number(els.sectionSelect.value));
  const queueResult = Array.isArray(options?.wordIds)
    ? buildExactTrainingQueue(options.wordIds, options.notice, options.preserveOrder, section)
    : buildQueue();
  const { queue, rotationKey, rotationState } = queueResult;
  if (!queue.length) {
    setTrainingFeedback(state.queueNotice || "暂无可练单词");
    els.progressText.textContent = els.feedback.textContent;
    return;
  }
  await persistRotationState(rotationKey, rotationState);
  state.session = {
    queue,
    sourceWords: options.resumeState?.sourceWordIds?.length
      ? options.sourceWords?.length ? options.sourceWords : [...queue]
      : [...queue],
    total: Number(options.resumeState?.stats?.total || queue.length),
    grade: els.stageSelect.value,
    section,
    selection: review ? "" : (options.selection ?? studyLabel()),
    studyKey: buildDailyTaskKey(),
    reviewLabel: options.reviewLabel,
    practiceMode: sessionMode,
    current: null,
    mode: "enToZhChoice",
    sessionStartedAt: performance.now(),
    startedAt: 0,
    timerId: 0,
    advanceTimerId: 0,
    timingReady: false,
    promptToken: 0,
    rotationKey,
    kind: options.sessionKind || "free",
    dailyTaskKey: options.dailyTaskKey || null,
    answered: false,
    done: Number(options.resumeState?.stats?.done || 0),
    correct: Number(options.resumeState?.stats?.correct || 0),
    fast: Number(options.resumeState?.stats?.fast || 0),
    wrongWords: (options.resumeState?.stats?.wrongWordIds || []).map((id) => state.words.find((word) => word.id === id)).filter(Boolean),
    slowWords: (options.resumeState?.stats?.slowWordIds || []).map((id) => state.words.find((word) => word.id === id)).filter(Boolean),
    skipped: Number(options.resumeState?.stats?.skipped || 0),
    notice: state.queueNotice
  };
  await saveTrainingResume(state.session);
  setTrainingSessionState("playing");
  els.skipBtn.disabled = false;
  els.skipBtn.hidden = false;
  els.sessionReport.hidden = true;
  els.sessionReport.innerHTML = "";
  nextWord();
}

function nextWord() {
  const session = state.session;
  clearInterval(session.timerId);
  clearTimeout(session.advanceTimerId);
  pronunciationPlayer.stop();
  hideTrainContinueButton();
  els.wordbookExplanation.hidden = true;
  els.wordbookExplanation.textContent = "";
  session.answered = false;
  session.timingReady = false;
  session.lastAnswerCorrect = null;
  session.lastAnswerFeedback = "";
  session.promptToken += 1;
  session.current = session.queue.shift();
  if (!session.current) return finishSession();
  void saveTrainingResume(session);

  setTrainingSessionState("playing");
  els.unknownBtn.hidden = false;
  els.unknownBtn.disabled = true;
  els.skipBtn.hidden = false;
  els.skipBtn.disabled = false;
  const isSevenDayCheck = session.current.fixedMode !== "customChoice"
    && isSevenDayEligible(getRecord(session.current.id));
  session.mode = resolvePracticeMode(session.current, session.practiceMode);
  const word = session.current;
  const isPromptChinese = session.mode === "zhToEnChoice";
  const isAudioPrompt = session.mode === "audioToZhChoice";
  els.word.textContent = isAudioPrompt ? "听发音" : (word.promptText || (isPromptChinese ? word.zh : word.en));
  els.word.hidden = false;
  const taskLabel = isSevenDayCheck ? "七日检测" : word.promptLabel;
  const textbook = window.WORD_SNAP_BUILTIN_MANIFEST.stages[word.grade];
  setTrainingTag(taskLabel || (word.book && textbook?.books ? textbookUnitLabel(textbook, word.unit) : session.selection || ""));
  setTrainingHint(hintForMode(session.mode, word));
  els.audioPromptBtn.hidden = !isAudioPrompt;
  els.audioPromptBtn.disabled = isAudioPrompt;
  els.audioPromptBtn.classList.remove("needs-gesture", "audio-error");
  els.audioPromptBtn.textContent = "播放发音";
  els.contextSentence.hidden = true;
  els.contextSentence.textContent = "";
  setTrainingFeedback("");
  els.choices.innerHTML = "";
  els.choices.hidden = false;
  makeChoices(word).forEach((choice, index) => {
    const button = document.createElement("button");
    button.className = "choice";
    button.type = "button";
    button.dataset.choiceId = choice.id;
    button.dataset.choiceEnglish = normalizeEnglishWord(choice.en);
    const key = document.createElement("span");
    key.className = "choice-key";
    key.textContent = CHOICE_KEYS[index];
    const text = document.createElement("span");
    text.className = "choice-text";
    text.textContent = choiceText(choice, session.mode);
    button.append(key, text);
    button.disabled = true;
    button.addEventListener("click", () => answer(choice, button));
    els.choices.append(button);
  });
  els.timer.hidden = false;
  els.timer.classList.remove("fast", "slow");
  els.timer.textContent = isAudioPrompt ? "准备发音..." : "用时 0.0 秒";
  updateProgress();
  pronunciationPlayer.prefetch([word, ...session.queue.slice(0, 4)], 4, trainingAudioSource);
  prepareTrainingPrompt(session.promptToken);
}

function hintForMode(mode, word) {
  if (mode === "customChoice") return word.notes || "";
  if (mode === "enToZhChoice") {
    const entry = typeof bookEntry === "function" ? bookEntry(word.en) : null;
    return [entry?.phonetic || "英式发音已内置", word.pos || entry?.pos, word.notes].filter(Boolean).join(" · ");
  }
  return "";
}

function waitForPaint() {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function setTrainingChoicesEnabled(enabled) {
  els.unknownBtn.disabled = !enabled;
  [...els.choices.children].forEach((button) => {
    button.disabled = !enabled;
  });
}

function startTrainingTimerAfterAudio(session) {
  if (session.timingReady) return;
  session.startedAt = performance.now();
  session.timingReady = true;
  setTrainingChoicesEnabled(true);
  startTimer();
}

function showAudioRecovery(result) {
  els.audioPromptBtn.disabled = false;
  els.audioPromptBtn.setAttribute("aria-busy", "false");
  if (result.status === "blocked") {
    els.audioPromptBtn.classList.add("needs-gesture");
    els.audioPromptBtn.textContent = "点一下听发音";
    setTrainingFeedback("微信或当前浏览器需点击一下播放发音");
    return;
  }
  if (result.status === "missing") {
    els.audioPromptBtn.classList.add("audio-error");
    els.audioPromptBtn.textContent = "暂无发音";
    els.audioPromptBtn.disabled = true;
    setTrainingFeedback("自定义词暂无发音，可点“不会”跳过");
    return;
  }
  els.audioPromptBtn.classList.add("audio-error");
  els.audioPromptBtn.textContent = "重试发音";
  setTrainingFeedback("音频加载失败，请点击重试");
}

async function prepareTrainingPrompt(promptToken) {
  const session = state.session;
  const card = els.word.closest(".word-card");
  card?.scrollIntoView({ block: "start", behavior: "auto" });
  await waitForPaint();
  if (!state.session || state.session !== session || session.promptToken !== promptToken || session.answered) return;

  if (session.mode === "audioToZhChoice") {
    els.audioPromptBtn.setAttribute("aria-busy", "true");
    await ensureTrainingVoiceCatalog();
    const fallback = trainingAudioFallback(session.current);
    const result = await pronunciationPlayer.playWord(session.current, 1, trainingAudioSource(session.current));
    if (!state.session || state.session !== session || session.promptToken !== promptToken || session.answered) return;
    if (result.status !== "played") {
      showAudioRecovery(result);
      return;
    }
    els.audioPromptBtn.disabled = false;
    els.audioPromptBtn.setAttribute("aria-busy", "false");
    els.audioPromptBtn.textContent = "再听一次";
    setTrainingFeedback(fallback ? "当前词暂无柏老师英文录音，已使用官方英式发音" : "");
    startTrainingTimerAfterAudio(session);
  } else {
    setTrainingFeedback("");
    startTrainingTimerAfterAudio(session);
  }
}

async function replayAudioPrompt() {
  const session = state.session;
  const isWrongReview = session?.answered && session.lastAnswerCorrect === false;
  if (!session?.current || session.mode !== "audioToZhChoice" || (session.answered && !isWrongReview)) return;
  const feedbackBeforeReplay = session.lastAnswerFeedback || els.feedback.textContent;
  els.audioPromptBtn.classList.remove("needs-gesture", "audio-error");
  els.audioPromptBtn.disabled = true;
  els.audioPromptBtn.setAttribute("aria-busy", "true");
  els.audioPromptBtn.textContent = "播放中...";
  await ensureTrainingVoiceCatalog();
  const fallback = trainingAudioFallback(session.current);
  const result = await pronunciationPlayer.playWord(session.current, 1, trainingAudioSource(session.current));
  if (!state.session || state.session !== session || (session.answered && !isWrongReview)) return;
  if (result.status !== "played") {
    showAudioRecovery(result);
    return;
  }
  els.audioPromptBtn.disabled = false;
  els.audioPromptBtn.setAttribute("aria-busy", "false");
  els.audioPromptBtn.textContent = "再听一次";
  if (isWrongReview) {
    setTrainingFeedback(fallback ? `${feedbackBeforeReplay} · 当前词暂无柏老师英文录音，已使用官方英式发音` : feedbackBeforeReplay);
  } else {
    setTrainingFeedback(fallback ? "当前词暂无柏老师英文录音，已使用官方英式发音" : "");
    startTrainingTimerAfterAudio(session);
  }
}

function startTimer() {
  clearInterval(state.session.timerId);
  els.timer.hidden = false;
  els.timer.classList.remove("fast", "slow");
  els.timer.textContent = "用时 0.0 秒";
  state.session.timerId = setInterval(() => {
    const elapsed = performance.now() - state.session.startedAt;
    els.timer.textContent = `用时 ${(elapsed / 1000).toFixed(1)} 秒`;
    els.timer.classList.toggle("fast", elapsed <= FAST_PICK_LIMIT);
    els.timer.classList.toggle("slow", elapsed > SLOW_PICK_LIMIT);
  }, 100);
}

function getTrainingChoiceCount(answer) {
  return 4;
}

function getGradeWordPool(grade) {
  return state.choicePools.get(grade) || state.choicePoolAll.filter((word) => stageMatches(word, grade));
}

function normalizeDisplayedChoiceText(value) {
  return normalizeChoiceDisplayText(value);
}

function choiceDisplayKey(choice, mode) {
  return normalizeDisplayedChoiceText(choiceText(choice, mode));
}

function isUsableDistractor(candidate, answer, mode, usedDisplayKeys, usedChoices = []) {
  if (!candidate || candidate.id === answer.id || !candidate.en || !candidate.zh) return false;
  if (isEquivalentVocabularyAnswer(candidate, answer)) return false;
  const candidateDisplayKey = choiceDisplayKey(candidate, mode);
  const answerDisplayKey = choiceDisplayKey(answer, mode);
  if (!candidateDisplayKey || candidateDisplayKey === answerDisplayKey || usedDisplayKeys.has(candidateDisplayKey)) return false;

  // 中文释义按义项去重，避免同义词同时成为可选答案。
  if (hasMeaningConflict(candidate, answer)) return false;
  if (usedChoices.some((choice) => choice?.id !== answer.id && hasMeaningConflict(candidate, choice))) return false;

  return true;
}

function buildChoiceSet(answer, distractors, mode) {
  const choices = [answer];
  const usedDisplayKeys = new Set([choiceDisplayKey(answer, mode)]);
  distractors.forEach((candidate) => {
    if (!isUsableDistractor(candidate, answer, mode, usedDisplayKeys, choices)) return;
    usedDisplayKeys.add(choiceDisplayKey(candidate, mode));
    choices.push(candidate);
  });
  return choices;
}

function selectRankedDistractors(answer, count, mode, pool, externalUsedKeys = null, externalUsedChoices = null) {
  const usedDisplayKeys = externalUsedKeys || new Set([choiceDisplayKey(answer, mode)]);
  const usedChoices = externalUsedChoices || [answer];
  if (!externalUsedKeys) {
    usedDisplayKeys.add(choiceDisplayKey(answer, mode));
  }
  const ranked = sampleDistractorPool(answer, pool)
    .filter((candidate) => {
      if (!candidate?.en || !candidate?.zh || candidate.id === answer.id) return false;
      if (isEquivalentVocabularyAnswer(candidate, answer) || hasMeaningConflict(candidate, answer)) return false;
      return choiceDisplayKey(candidate, mode) !== choiceDisplayKey(answer, mode);
    })
    .map((candidate) => ({ candidate, score: scoreDistractorChoice(candidate, answer, mode) }))
    .sort((a, b) => {
      return b.score - a.score || hashString(`${answer.id}:${a.candidate.id}`) - hashString(`${answer.id}:${b.candidate.id}`);
    });
  const bestScore = ranked[0]?.score || 0;
  const preferred = ranked
    .filter((item) => item.score >= Math.max(1, bestScore - 3))
    .map((item) => item.candidate);
  const fallback = ranked.map((item) => item.candidate);
  const distractors = [];

  uniqueById([...shuffle(preferred), ...fallback]).forEach((candidate) => {
    if (distractors.length >= count) return;
    if (!isUsableDistractor(candidate, answer, mode, usedDisplayKeys, usedChoices)) return;
    usedDisplayKeys.add(choiceDisplayKey(candidate, mode));
    usedChoices.push(candidate);
    distractors.push(candidate);
  });

  return distractors;
}

function sampleDistractorPool(answer, pool, limit = 96) {
  const source = Array.isArray(pool) ? pool : [];
  if (source.length <= limit) return source;
  const answerText = normalizeChoiceText(answer.en);
  const initials = new Set([answerText[0], answerText[1]].filter(Boolean));
  const answerLength = answerText.length;
  const preferred = source.filter((candidate) => {
    const text = normalizeChoiceText(candidate.en);
    return initials.has(text[0]) || Math.abs(text.length - answerLength) <= 1;
  });
  if (preferred.length >= limit) {
    return preferred
      .slice()
      .sort((left, right) => hashString(`${answer.id}:${left.id}`) - hashString(`${answer.id}:${right.id}`))
      .slice(0, limit);
  }
  const selected = uniqueById(preferred);
  const selectedIds = new Set(selected.map((word) => word.id));
  const offset = hashString(answer.id) % source.length;
  for (let step = 0; selected.length < limit && step < source.length; step += 1) {
    const candidate = source[(offset + step * 37) % source.length];
    if (!selectedIds.has(candidate.id)) {
      selectedIds.add(candidate.id);
      selected.push(candidate);
    }
  }
  return selected;
}

function getStructuredDistractors(answer, count, mode) {
  const gradePool = getGradeWordPool(answer.grade);
  const fallbackPool = state.choicePoolAll;
  const sharedUsedKeys = new Set([choiceDisplayKey(answer, mode)]);
  const sharedUsedChoices = [answer];
  const primary = selectRankedDistractors(answer, count, mode, gradePool.length ? gradePool : fallbackPool, sharedUsedKeys, sharedUsedChoices);
  if (primary.length >= count) return primary;
  const extra = selectRankedDistractors(answer, count - primary.length, mode, fallbackPool, sharedUsedKeys, sharedUsedChoices);
  return [...primary, ...extra].slice(0, count);
}

function getCustomChoices(answer, mode) {
  const choices = [];
  const usedDisplayKeys = new Set();
  let hasAnswer = false;
  const ordered = [...answer.choiceOptions].sort((left, right) => Number(Boolean(right.isAnswer)) - Number(Boolean(left.isAnswer)));
  ordered.forEach((choice) => {
    const key = choiceDisplayKey(choice, mode);
    if (!key || usedDisplayKeys.has(key)) return;
    if (choice.isAnswer && hasAnswer) return;
    if (choice.isAnswer) hasAnswer = true;
    usedDisplayKeys.add(key);
    choices.push(choice);
  });
  const choiceCount = getTrainingChoiceCount(answer);
  const correctChoice = choices.find((choice) => choice.isAnswer);
  if (!correctChoice) return shuffle(choices).slice(0, choiceCount);
  const distractors = choices.filter((choice) => !choice.isAnswer);
  return shuffle([correctChoice, ...shuffle(distractors).slice(0, choiceCount - 1)]);
}

function makeChoices(answer) {
  const mode = state.session?.mode || els.practiceMode?.value || "enToZhChoice";
  if (mode === "customChoice" && Array.isArray(answer.choiceOptions) && answer.choiceOptions.length) {
    return getCustomChoices(answer, mode);
  }
  const distractorCount = getTrainingChoiceCount(answer) - 1;
  return shuffle(buildChoiceSet(answer, getStructuredDistractors(answer, distractorCount, mode), mode));
}

function choiceText(choice, mode) {
  if (choice?.text !== undefined) return choice.text;
  return mode === "zhToEnChoice" ? choice.en : choice.zh;
}

function sameInitial(candidate, answer) {
  return normalizeChoiceText(candidate.en)[0] === normalizeChoiceText(answer.en)[0];
}

function similarWordShape(candidate, answer) {
  const candidateText = normalizeChoiceText(candidate.en);
  const answerText = normalizeChoiceText(answer.en);
  if (!candidateText || !answerText) return false;
  const lengthClose = Math.abs(candidateText.length - answerText.length) <= 2;
  const prefixClose = candidateText.slice(0, 3) === answerText.slice(0, 3) || candidateText.slice(0, 2) === answerText.slice(0, 2);
  const suffixClose = candidateText.slice(-4) === answerText.slice(-4) || candidateText.slice(-3) === answerText.slice(-3);
  const familyClose = ["ing", "ed", "er", "ly", "tion", "sion", "ment", "able", "ible", "ive", "al", "ous"].some((ending) => {
    return candidateText.endsWith(ending) && answerText.endsWith(ending);
  });
  return (lengthClose && (prefixClose || suffixClose)) || familyClose;
}

function englishEditDistance(leftValue, rightValue) {
  const left = normalizeChoiceText(leftValue);
  const right = normalizeChoiceText(rightValue);
  if (!left) return right.length;
  if (!right) return left.length;
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= right.length; j += 1) {
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1)
      );
    }
    previous.splice(0, previous.length, ...current);
  }
  return previous[right.length];
}

function scoreDistractorChoice(candidate, answer, mode) {
  if (!candidate?.en || !answer?.en) return 0;
  let score = 0;
  if (sameInitial(candidate, answer)) score += 6;
  if (similarWordShape(candidate, answer)) score += 5;
  const lengthGap = Math.abs(normalizeChoiceText(candidate.en).length - normalizeChoiceText(answer.en).length);
  if (lengthGap <= 1) score += 2;
  const editDistance = englishEditDistance(candidate.en, answer.en);
  if (editDistance === 1) score += 5;
  else if (editDistance === 2) score += 3;
  else if (editDistance === 3) score += 1;
  if (candidate.pos && answer.pos && candidate.pos === answer.pos) score += 3;
  const displayLengthGap = Math.abs(choiceDisplayKey(candidate, mode).length - choiceDisplayKey(answer, mode).length);
  if (displayLengthGap <= 2) score += 3;
  else if (displayLengthGap <= 5) score += 1;
  if (splitChineseSenses(candidate.zh).length === splitChineseSenses(answer.zh).length) score += 1;
  return score;
}

function normalizeChoiceText(value) {
  return normalizeEnglishWord(value);
}

function buildContextSentence(word) {
  const builtInContext = String(word.contextSentence || "").trim();
  if (builtInContext) return builtInContext;

  const english = String(word.en || "").trim();
  const normalized = normalizeEnglishWord(english);
  const notes = String(word.notes || "").trim();
  const noteSentences = notes.match(/[A-Z][^.!?]{5,90}[.!?]/g) || [];
  const fromNotes = noteSentences.find((sentence) => {
    const lowerSentence = sentence.toLowerCase();
    return lowerSentence.includes(normalized) && sentence.split(/\s+/).length <= 16;
  });
  if (fromNotes) return fromNotes;

  if (String(word.pos || "").includes("v.")) return `They decided to ${english} before the lesson ended.`;
  if (String(word.pos || "").includes("adj.")) return `The students found the idea ${english}.`;
  return `We noticed the ${english} during our class project.`;
}

function revealContextSentence(word) {
  els.contextSentence.textContent = buildContextSentence(word);
  els.contextSentence.hidden = false;
}

async function answer(value, button) {
  const session = state.session;
  if (!session || session.answered || !session.current || !session.timingReady) return;
  session.answered = true;
  session.timingReady = false;
  setTrainingSessionState("answered");
  els.unknownBtn.hidden = true;
  els.unknownBtn.disabled = true;
  els.skipBtn.hidden = true;
  els.skipBtn.disabled = true;
  pronunciationPlayer.stop();
  clearInterval(session.timerId);
  const elapsed = performance.now() - session.startedAt;
  const word = session.current;
  const isCorrect = isCorrectAnswer(value, word, session.mode);
  session.lastAnswerCorrect = isCorrect;
  const isFast = isCorrect && elapsed <= FAST_PICK_LIMIT;
  const isSlow = isCorrect && elapsed > SLOW_PICK_LIMIT;
  els.timer.textContent = `用时 ${(elapsed / 1000).toFixed(2)} 秒${isFast ? " · 秒选" : isSlow ? " · 慢词" : ""}`;
  els.timer.classList.toggle("fast", isFast);
  els.timer.classList.toggle("slow", isSlow);
  session.done += 1;
  session.correct += isCorrect ? 1 : 0;
  session.fast += isFast ? 1 : 0;
  if (!isCorrect) session.wrongWords.push(word);
  if (isSlow) session.slowWords.push(word);
  paintChoices(value, button);
  session.lastAnswerFeedback = feedbackText(word, isCorrect, isFast, isSlow, elapsed);
  setTrainingFeedback(session.lastAnswerFeedback);
  revealContextSentence(word);
  if (!isCorrect) showWordbookExplanation(word);
  await recordFinalReviewActivity(word, isCorrect);
  const cost = await recordAnswer(word, isCorrect, isFast, isSlow, value !== null, elapsed);
  if (cost && state.session === session) {
    session.lastAnswerFeedback += " · 扣 " + cost + " 金币";
    setTrainingFeedback(session.lastAnswerFeedback);
  }
  await syncDailyTaskFromTraining(word, isCorrect, session);
  await recordDailyActivity("train", session.kind === "weak" ? word.grade : session.grade);
  await completePersistentRotationItem(session.rotationKey, word.id);
  await saveTrainingResume(session);
  if (session.kind === "weak") await maybeCelebrateFullStage(word.grade);
  else await maybeCelebrateFullStage(session.grade);
  renderAllDebounced();
  updateProgress();
  if (isCorrect) {
    session.advanceTimerId = setTimeout(nextWord, CORRECT_ADVANCE_DELAY_MS);
  } else {
    showTrainContinueButton();
  }
}

function hideTrainContinueButton() {
  els.trainContinueBtn.hidden = true;
}

function showTrainContinueButton() {
  els.trainContinueBtn.textContent = state.session?.queue.length ? "继续刷词" : "查看结果";
  els.trainContinueBtn.hidden = false;
  els.trainContinueBtn.focus();
}

function isCorrectAnswer(value, word, mode) {
  if (mode === "customChoice") return Boolean(value?.isAnswer);
  return isEquivalentVocabularyAnswer(value, word);
}

function paintChoices(answerWord, clickedButton) {
  [...els.choices.children].forEach((button) => {
    const current = state.session.current;
    const isCorrectChoice = state.session.mode === "customChoice" && Array.isArray(current.choiceOptions) && current.choiceOptions.length
      ? current.choiceOptions.some((choice) => choice.isAnswer && choice.id === button.dataset.choiceId)
      : button.dataset.choiceId === current.id || button.dataset.choiceEnglish === normalizeEnglishWord(current.en);
    button.classList.toggle("correct", isCorrectChoice);
    button.disabled = true;
  });
  if (answerWord !== null && clickedButton && !isCorrectAnswer(answerWord, state.session.current, state.session.mode)) {
    clickedButton.classList.add("wrong");
  }
}

function feedbackText(word, isCorrect, isFast, isSlow, elapsed) {
  const seconds = (elapsed / 1000).toFixed(2);
  const entry = typeof bookEntry === "function" ? bookEntry(word.en) : null;
  const detail = [entry?.phonetic, word.pos || entry?.pos, word.notes].filter(Boolean).join(" · ");
  const answerText = word.answerFeedback || `${word.en} = ${word.zh}${detail ? ` · ${detail}` : ""}`;
  if (!isCorrect) return `错题：${answerText}`;
  if (isFast) return `秒选 ${seconds} 秒`;
  if (isSlow) return `正确 · ${seconds} 秒 · 慢词`;
  return `正确 · ${seconds} 秒`;
}

async function recordAnswer(word, isCorrect, isFast, isSlow, picked, elapsed = 0) {
  const record = getRecord(word.id);
  const now = Date.now();
  const learningResult = applyLearningResult(record, {
    isCorrect,
    isFast,
    isSlow,
    mode: state.session?.mode || ""
  }, now);
  record.seen += 1;
  record.correct += isCorrect ? 1 : 0;
  record.wrong += isCorrect ? 0 : 1;
  record.fast += isFast ? 1 : 0;
  record.slow += isSlow ? 1 : 0;
  record.reviewCount = Number(record.reviewCount || 0) + (record.seen > 1 ? 1 : 0);
  record.lastReviewedAt = now;
  record.history = [...(Array.isArray(record.history) ? record.history : []), {
    at: now,
    correct: Boolean(isCorrect),
    isFast: Boolean(isFast),
    isSlow: Boolean(isSlow),
    mode: state.session?.mode || "",
    elapsedMs: Math.max(0, Math.round(Number(elapsed) || 0))
  }].slice(-40);
  const day = getDailyDateKey(now);
  if (record.daily?.date !== day) record.daily = { date: day, seen: 0, correct: 0, wrong: 0 };
  record.daily.seen += 1;
  if (isCorrect) record.daily.correct += 1;
  else {
    record.lastWrongAt = now;
    record.daily.wrong += 1;
  }
  if (isSlow) record.lastSlowAt = now;
  record.lastSeenAt = now;
  const delta = isCorrect ? (isFast ? 18 : 8) : -24;
  record.mastery = Math.max(0, Math.min(100, Math.round((record.mastery || 0) + delta)));
  Object.assign(record, learningResult);
  record.retrievability = Number(record.retrievability || 0);
  record.forgettingRisk = Number(record.forgettingRisk ?? 1);
  record.memoryState = record.forgettingRisk >= 0.7 ? "at-risk" : record.forgettingRisk >= 0.4 ? "review" : "stable";
  state.records.set(word.id, record);
  await put("records", record);
  if (isCorrect || picked) return window.WordSnapBuddy?.reward(word.en, day, isCorrect);
}

async function skipWord() {
  const session = state.session;
  if (!session || session.answered || !session.current) return;
  session.answered = true;
  session.timingReady = false;
  setTrainingSessionState("answered");
  els.unknownBtn.hidden = true;
  els.unknownBtn.disabled = true;
  els.skipBtn.hidden = true;
  els.skipBtn.disabled = true;
  pronunciationPlayer.stop();
  session.skipped = (session.skipped || 0) + 1;
  clearInterval(session.timerId);
  const word = session.current;
  els.timer.textContent = "已跳过";
  els.timer.classList.remove("fast", "slow");
  paintChoices(null, null);
  setTrainingFeedback(`跳过：${word.en} = ${word.zh}`);
  revealContextSentence(word);
  await recordFinalReviewActivity(word, false);
  await completePersistentRotationItem(session.rotationKey, word.id);
  await saveTrainingResume(session);
  renderAll();
  updateProgress();
  showTrainContinueButton();
}

async function finishSession() {
  const session = state.session;
  clearInterval(session.timerId);
  const totalSeconds = Math.max(1, Math.round((performance.now() - session.sessionStartedAt) / 1000));
  const wrongWords = uniqueById(session.wrongWords);
  const tomorrow = uniqueById([...wrongWords, ...session.slowWords]).length || Math.ceil(session.total * 0.25);
  const dailyTask = session.dailyTaskKey ? state.dailyTasks.get(session.dailyTaskKey) : null;
  const dailyRemaining = dailyTask ? getPendingDailyTaskIds(dailyTask).length : 0;
  const dailyCompleted = session.kind === "daily" && dailyRemaining === 0;
  state.lastReport = {
    grade: session.grade,
    section: session.section,
    selection: session.selection,
    reviewLabel: session.reviewLabel,
    skipped: session.skipped || 0,
    total: session.total,
    correct: session.correct,
    fast: session.fast,
    wrong: wrongWords.length,
    wrongWordIds: wrongWords.map((word) => word.id),
    slow: session.slowWords.length,
    tomorrow,
    totalSeconds,
    kind: session.kind,
    dailyCompleted,
    dailyRemaining,
    practiceMode: session.practiceMode
  };
  setTrainingSessionState("completed");
  els.word.textContent = "本轮完成";
  els.word.hidden = false;
  setTrainingTag("");
  setTrainingHint(
    session.kind === "daily" && !dailyCompleted
      ? `今日任务还剩 ${dailyRemaining} 词`
      : ""
  );
  els.timer.hidden = true;
  els.contextSentence.hidden = true;
  els.contextSentence.textContent = "";
  els.choices.innerHTML = "";
  els.choices.hidden = true;
  els.skipBtn.disabled = true;
  els.skipBtn.hidden = true;
  setTrainingFeedback(
    `完成 ${session.total} 词 · 正确率 ${percent(session.correct, session.total)} · 秒选率 ${percent(session.fast, session.total)}`
  );
  els.progressText.textContent = session.kind === "daily" && !dailyCompleted ? `今日剩 ${dailyRemaining} 词` : "已完成";
  els.progressBar.style.width = "100%";
  hideTrainContinueButton();
  renderSessionReport();
  renderAll();

  await startLearningFlow(state.lastReport, session.sourceWords, wrongWords, uniqueById(session.slowWords));
  await clearTrainingResume();
  state.session = null;
}

function showSessionCompleteModal(report) {
  const modal = document.getElementById("sessionCompleteModal");
  const header = document.getElementById("modalHeader");
  const icon = document.getElementById("modalIcon");
  const title = document.getElementById("modalTitle");
  const datetimeEl = document.getElementById("modalDatetime");
  const practiceModeEl = document.getElementById("modalPracticeMode");
  const sessionGradeEl = document.getElementById("modalSessionGrade");
  const sessionDurationEl = document.getElementById("modalSessionDuration");
  const totalEl = document.getElementById("modalTotal");
  const accuracyEl = document.getElementById("modalAccuracy");
  const fastRateEl = document.getElementById("modalFastRate");
  const resultEl = document.getElementById("modalResult");
  const againBtn = document.getElementById("modalAgainBtn");
  const nextBtn = document.getElementById("modalNextBtn");
  const closeBtn = document.getElementById("modalCloseBtn");

  const accuracyNum = report.total ? Math.round((report.correct / report.total) * 100) : 0;
  const fastNum = report.total ? Math.round((report.fast / report.total) * 100) : 0;
  const passed = accuracyNum >= 80;

  const now = new Date();
  const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const dateStr = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${weekdays[now.getDay()]}`;
  const timeStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  datetimeEl.textContent = `${dateStr} ${timeStr}`;

  const grade = reportLabel(report) || els.stageSelect?.value || "未知阶段";
  const totalSeconds = report.totalSeconds || 0;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const timeText = minutes > 0 ? `${minutes}分${seconds}秒` : `${seconds}秒`;
  practiceModeEl.textContent = practiceModeLabel(report.practiceMode || els.practiceMode?.value);
  sessionGradeEl.textContent = grade;
  sessionDurationEl.textContent = `用时 ${timeText}`;

  totalEl.textContent = report.total;
  accuracyEl.textContent = `${accuracyNum}%`;
  fastRateEl.textContent = `${fastNum}%`;
  accuracyEl.className = `modal-stat-value ${passed ? "pass" : "encourage"}`;

  header.className = "modal-header " + (passed ? "pass" : "encourage");
  icon.textContent = passed ? "🎉" : "🌟";
  title.textContent = passed ? "太棒了，顺利过关！" : "继续加油呀！";

  if (passed) {
    resultEl.className = "modal-result pass";
    resultEl.textContent = "正确率已达 80%，可截图发给代老师或学长学姐";
  } else {
    resultEl.className = "modal-result encourage";
    resultEl.textContent = "再巩固一轮就能达到 80% 过关线";
  }

  const closeModal = () => { modal.hidden = true; };
  closeBtn.onclick = closeModal;
  againBtn.disabled = !report.wrongWordIds?.length;
  againBtn.textContent = report.wrongWordIds?.length ? "再练一遍" : "本轮无错词";
  againBtn.onclick = () => {
    if (!report.wrongWordIds?.length) return;
    closeModal();
    retrySession(report);
  };
  nextBtn.onclick = () => { closeModal(); els.trainingScope.value = "smart"; startSession(); };

  modal.hidden = false;
}

function updateProgress() {
  const session = state.session;
  if (!session) return;
  const processed = session.done + (session.skipped || 0);
  const currentNo = session.current && !session.answered ? Math.min(processed + 1, session.total) : processed;
  els.progressText.textContent = `题号 ${currentNo}/${session.total}`;
  els.progressBar.style.width = `${Math.round((processed / session.total) * 100)}%`;
}

let renderAllTimer = 0;
function renderAllDebounced() {
  clearTimeout(renderAllTimer);
  renderAllTimer = setTimeout(renderAll, 50);
}

function getActiveView() {
  for (const [name, el] of Object.entries(els.views)) {
    if (el.classList.contains("active")) return name;
  }
  return "train";
}

const WEAK_PAGE_SIZE = 30;
const WEAK_LABELS = { today: "今日错词", wrong: "累计错词", slow: "慢词" };

function filteredWeakWords() {
  const query = els.weakSearch.value.trim().toLowerCase();
  const grade = els.weakStage.value;
  const filter = state.weakFilter;
  const today = getDailyDateKey();
  const rows = [];
  for (const word of state.words) {
    const record = state.records.get(word.id);
    if (!record || (grade && word.grade !== grade)) continue;
    if (query && ![word.en, word.zh].some((text) => text.toLowerCase().includes(query))) continue;
    const todayWrong = record.daily?.date === today ? record.daily.wrong : 0;
    const count = filter === "slow" ? record.slow : filter === "today" ? todayWrong : record.wrong;
    if (!count) continue;
    const time = filter === "slow" ? record.lastSlowAt : record.lastWrongAt;
    rows.push({ word, record, count, time: time || 0 });
  }
  const sort = els.weakSort.value;
  return rows.sort((a, b) => {
    if (sort === "alphabet") return a.word.en.localeCompare(b.word.en, "en");
    const recent = b.time - a.time;
    const frequency = b.count - a.count;
    return sort === "count" ? frequency || recent : recent || frequency;
  });
}

function renderWeakList() {
  const filter = state.weakFilter;
  const rows = filteredWeakWords();
  const pages = Math.ceil(rows.length / WEAK_PAGE_SIZE);
  state.weakPage = Math.max(0, Math.min(state.weakPage, pages - 1));
  const start = state.weakPage * WEAK_PAGE_SIZE;
  els.weakFilterBtns.forEach((button) => {
    const active = button.dataset.weakFilter === filter;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  els.trainWeakBtn.disabled = !rows.length;
  els.trainWeakBtn.textContent = rows.length ? `练习这 ${rows.length} 个词` : "练习筛选结果";
  document.querySelector("#weakSummary").textContent = `${WEAK_LABELS[filter]} · ${rows.length} 词`;
  document.querySelector("#weakPages").hidden = pages < 2;
  document.querySelector("#weakPage").textContent = `${state.weakPage + 1} / ${pages}`;
  els.weakPrev.disabled = !start;
  els.weakNext.disabled = state.weakPage + 1 >= pages;
  if (!rows.length) {
    const empty = els.weakSearch.value || els.weakStage.value ? "没有符合筛选条件的单词。"
      : filter === "today" ? "今天还没有错词。以前的记录在「累计错词」里。" : `还没有${WEAK_LABELS[filter]}。`;
    els.weakList.innerHTML = `<p class="status-text">${empty}</p>`;
    return;
  }
  els.weakList.innerHTML = rows.slice(start, start + WEAK_PAGE_SIZE).map(({ word, record, count, time }) => {
    const stamp = time ? (getDailyDateKey(time) === getDailyDateKey() ? "今天" : getDailyDateKey(time)) + " " + formatClockTime(time) : "早期记录 · 日期未知";
    const countText = filter === "slow" ? `慢 ${count} 次` : filter === "today" ? `今日错 ${count} 次 · 累计 ${record.wrong} 次` : `累计错 ${count} 次`;
    const units = word.unitSenses ? Object.keys(word.unitSenses) : word.unit ? [word.unit] : [];
    const textbook = window.WORD_SNAP_BUILTIN_MANIFEST.stages[word.grade];
    const source = word.archived ? "旧版" : word.book && textbook?.books ? textbookUnitLabel(textbook, word.unit) :
      word.listOrders ? "List " + Object.keys(word.listOrders).join("/") :
      units.length ? "Unit " + units.join("/") : word.sourceType === "custom" ? "自定义" : "";
    const entry = typeof bookEntry === "function" ? bookEntry(word.en) : {};
    const phonetic = entry.phonetic || "英式音标待补充";
    const pos = word.pos || entry.pos || "词性待补充";
    const risk = Math.round(Number(record.forgettingRisk ?? getForgettingRisk(record)) * 100);
    return `<div class="word-chip">
      <span>${escapeHtml([stageLabel(word.grade), source].filter(Boolean).join(" · "))}</span>
      <strong>${escapeHtml(word.en)}</strong>
      <small class="word-chip-meta">${escapeHtml(phonetic)} · ${escapeHtml(pos)}</small>
      <p>${escapeHtml(word.zh)}</p>
      <div><b>${escapeHtml(countText)}</b><span>${escapeHtml(stamp)} · 遗忘风险 ${risk}% · 复习 ${Number(record.reviewCount || 0)} 次</span></div>
    </div>`;
  }).join("");
}

function resetWeakPage() {
  state.weakPage = 0;
  renderWeakList();
}

function changeWeakPage(by) {
  state.weakPage += by;
  renderWeakList();
  els.views.wrong.scrollIntoView({ block: "start" });
}

function mergeBackupRecord(local, incoming) {
  if (!local) return incoming;
  const merged = { ...(incoming.lastSeenAt > local.lastSeenAt ? incoming : local) };
  for (const field of ["wrong", "correct", "slow", "fast", "lastWrongAt", "lastSlowAt", "reviewCount", "lastReviewedAt"]) {
    merged[field] = Math.max(local[field] || 0, incoming[field] || 0);
  }
  merged.history = [...(local.history || []), ...(incoming.history || [])]
    .filter((item, index, all) => item?.at && all.findIndex((candidate) => candidate.at === item.at && candidate.correct === item.correct) === index)
    .sort((a, b) => a.at - b.at).slice(-40);
  merged.forgettingRisk = Number(incoming.lastReviewedAt || 0) >= Number(local.lastReviewedAt || 0)
    ? Number(incoming.forgettingRisk ?? 1) : Number(local.forgettingRisk ?? 1);
  merged.retrievability = 1 - merged.forgettingRisk;
  merged.memoryState = merged.forgettingRisk >= 0.7 ? "at-risk" : merged.forgettingRisk >= 0.4 ? "review" : "stable";
  merged.seen = Math.max(local.seen || 0, incoming.seen || 0, merged.correct + merged.wrong);
  const daily = [local.daily, incoming.daily].filter((day) => day?.date === getDailyDateKey());
  if (daily.length) {
    const wrong = Math.max(...daily.map((day) => day.wrong || 0));
    const correct = Math.max(...daily.map((day) => day.correct || 0));
    merged.daily = { date: getDailyDateKey(), wrong, correct, seen: wrong + correct };
  }
  return merged;
}

function moduleContext() {
  return {
    state,
    els,
    storage,
    STAGES,
    CHOICE_KEYS,
    BACKUP_SITE_URL,
    stageMatches,
    stageLoadMessage,
    ensureStageLoaded,
    loadState,
    renderAll,
    renderAllDebounced,
    switchView,
    startSession,
    resetStreak,
    put,
    putBatch,
    remove,
    clearStore,
    getRecord,
    isWrongWord,
    isSlowWord,
    priorityScore,
    selectRankedDistractors,
    buildChoiceSet,
    loadScriptWithRetry,
    recordDailyActivity,
    buildQuizRotationKey,
    prepareRotationBatch,
    persistRotationState,
    completePersistentRotationItem,
    percent,
    archiveWord,
    mergeBackupRecord,
    stageLabel,
    getDailyDateKey
  };
}

function renderAll() {
  const active = getActiveView();
  renderStudyOptions();
  syncTrainingVoiceControl();
  const ctx = moduleContext();
  renderStats();
  renderDailyProgress();
  if (active === "train") {
    renderTodayCompletion();
    renderDailyTask();
    updateSessionSizeOptions();
    updateTrainingEstimate();
  }
  renderFinalReview();
  if (active === "quiz") {
    quizModule.renderQuizStats(ctx);
    quizModule.renderQuizWrongList(state, els);
  }
  if (active === "decks") {
    decksModule.renderDecks(state, els, stageLabel);
    renderWordbook();
  }
  if (active === "wrong") {
    renderWeakList();
  }
  if (active === "report") {
    decksModule.renderReport(ctx);
  }
}

function renderStats() {
  const eligible = getEligibleWords();
  guidedReader.updateEntry();
  const realTotal = eligible.length;
  let seen = 0, correct = 0, fast = 0, weakCount = 0;
  for (const word of eligible) {
    const record = state.records.get(word.id);
    if (record) {
      seen += record.seen;
      correct += record.correct;
      fast += record.fast;
      if (record.wrong > 0 || record.slow > 0) weakCount += 1;
    }
  }
  els.totalWords.textContent = realTotal;
  els.doneCount.textContent = seen;
  els.accuracy.textContent = percent(correct, seen);
  els.fastRate.textContent = percent(fast, seen);
  els.weakCount.textContent = weakCount;
  const metrics = getLearningMetrics(eligible, state.records);
  if (els.masteryRate) els.masteryRate.textContent = `${metrics.masteryRate}%`;
  if (els.forgettingRate) els.forgettingRate.textContent = `${metrics.forgettingRate}%`;
  if (els.wrongTrend) els.wrongTrend.textContent = metrics.wrongTrend > 0 ? `上升 ${metrics.wrongTrend}%` : metrics.wrongTrend < 0 ? `下降 ${Math.abs(metrics.wrongTrend)}%` : "持平";
  if (els.reviewStreak) els.reviewStreak.textContent = `${getStreak("train", els.stageSelect.value)?.currentStreak || 0}天`;
}

function retrySession(report) {
  const { grade, reviewLabel, selection, section } = report;
  startSession({
    wordIds: report.wrongWordIds, grade, reviewLabel, selection, section,
    sessionKind: reviewLabel ? "weak" : "retry", notice: "仅练本轮新增错词。"
  });
}

function renderSessionReport() {
  const report = state.lastReport;
  if (!report) return;
  els.sessionReport.hidden = false;
  els.sessionReport.innerHTML = `
    <div class="session-report-card"><strong>${report.total}</strong><span>本轮词数</span></div>
    <div class="session-report-card"><strong>${percent(report.correct, report.total)}</strong><span>正确率</span></div>
    <div class="session-report-card"><strong>${percent(report.fast, report.total)}</strong><span>秒选率</span></div>
    <div class="session-report-card"><strong>${formatDuration(report.totalSeconds)}</strong><span>本轮用时</span></div>
    <div class="session-report-card"><strong>${report.wrong}</strong><span>错词</span></div>
    <div class="session-report-card"><strong>${report.slow}</strong><span>慢词</span></div>
    <div class="session-report-card"><strong>${report.tomorrow}</strong><span>明日复习</span></div>
    <div class="session-report-actions">
      <button id="againWeakBtn" type="button"${report.wrongWordIds?.length ? "" : " disabled"}>${report.wrongWordIds?.length ? "再练本轮错词" : "本轮无错词"}</button>
      <button id="nextSessionBtn" type="button" class="secondary">继续下一组</button>
    </div>
  `;
  document.querySelector("#againWeakBtn").addEventListener("click", () => {
    if (!report.wrongWordIds?.length) return;
    retrySession(report);
  });
  document.querySelector("#nextSessionBtn").addEventListener("click", () => {
    els.trainingScope.value = "smart";
    startSession();
  });
}

function bindEvents() {
  const ctx = moduleContext();
  els.resumeFlowBtn.addEventListener("click", () => renderLearningFlow(true));
  els.todayRecordBtn.addEventListener("click", openTodayCompletion);
  els.finalReviewEntry.addEventListener("click", openFinalReview);
  els.finalReviewClose.addEventListener("click", closeFinalReview);
  els.finalReviewSave.addEventListener("click", saveFinalReviewSettings);
  els.finalReviewActivate.addEventListener("click", activateFinalReviewDay);
  els.finalReviewTrack.addEventListener("change", () => {
    if (!state.finalReview) return;
    state.finalReview.activeTrack = els.finalReviewTrack.value;
    renderFinalReview();
  });
  els.finalReviewDialog.addEventListener("click", (event) => {
    if (event.target === els.finalReviewDialog) closeFinalReview();
  });
  els.stageRetryBtn?.addEventListener("click", retryStageLoad);
  els.practiceMode.addEventListener("change", () => {
    syncTrainingVoiceControl();
    renderAllDebounced();
  });
  els.trainingVoice?.addEventListener("change", () => selectTrainingVoice(els.trainingVoice.value));
  els.wordbookSearch.addEventListener("input", renderWordbook);
  els.wordbookResults.addEventListener("click", handleWordbookClick);
  document.querySelector("#flowClose").addEventListener("click", () => {
    clearTimeout(flowAdvanceTimer);
    document.querySelector("#flowAudio")?.pause();
    if (!state.viewedCompletion) pauseLearningFlow();
    document.querySelector("#learningFlow").hidden = true;
    state.viewedCompletion = null;
    els.resumeFlowBtn.hidden = !state.learningFlow || state.learningFlow.phase === "done";
  });
  els.tabs.forEach((tab) => tab.addEventListener("click", () => switchView(tab.dataset.view)));
  document.getElementById("buddyEntry").addEventListener("click", () => switchView("buddy"));
  els.mobileViewButtons.forEach((button) => {
    button.addEventListener("click", () => switchView(button.dataset.mobileView));
  });
  [els.deckFilter, els.sessionSize, els.trainingScope].forEach((el) => el.addEventListener("change", renderAll));
  els.stageSelect.addEventListener("change", async () => {
    const stage = els.stageSelect.value;
    const stageTrack = finalReview.trackForStage(stage);
    if (state.finalReview && stageTrack && state.finalReview.activeTrack !== stageTrack) {
      state.finalReview.activeTrack = stageTrack;
      await saveFinalReview();
    }
    els.startDailyTaskBtn.disabled = true;
    els.startDueReviewBtn.disabled = true;
    els.startBtn.disabled = true;
    try {
      await ensureStageLoaded(stage);
      await loadState();
    } catch (error) {
      els.progressText.textContent = stageLoadMessage(stage, true);
    } finally {
      if (els.stageSelect.value === stage) els.startBtn.disabled = false;
    }
  });
  els.sectionSelect.addEventListener("change", saveStudyOptions);
  els.orderButtons.forEach((button) => button.addEventListener("click", () => {
    setStudyOrder(button.dataset.order);
    saveStudyOptions();
  }));
  els.startBtn.addEventListener("click", startSession);
  els.startDailyTaskBtn.addEventListener("click", startDailyTask);
  els.startDueReviewBtn.addEventListener("click", startDueReview);
  els.homeDueBtn?.addEventListener("click", startDueReview);
  els.homeNewBtn?.addEventListener("click", startNewWords);
  els.homeWrongBtn?.addEventListener("click", startWrongReview);
  els.homeResumeBtn?.addEventListener("click", resumeLastTraining);
  els.unknownBtn.addEventListener("click", () => answer(null, null));
  els.skipBtn.addEventListener("click", skipWord);
  els.trainContinueBtn.addEventListener("click", nextWord);
  els.audioPromptBtn.addEventListener("click", replayAudioPrompt);

  STAGES.forEach((stage) => els.weakStage.add(new Option(stageLabel(stage), stage)));
  els.weakStage.addEventListener("change", resetWeakPage);
  els.weakSort.addEventListener("change", resetWeakPage);
  els.weakSearch.addEventListener("input", resetWeakPage);
  els.weakPrev.addEventListener("click", () => changeWeakPage(-1));
  els.weakNext.addEventListener("click", () => changeWeakPage(1));
  els.weakFilterBtns.forEach((button) => {
    button.addEventListener("click", () => {
      state.weakFilter = button.dataset.weakFilter;
      resetWeakPage();
    });
  });
  els.trainWeakBtn.addEventListener("click", () => {
    const rows = filteredWeakWords();
    if (!rows.length) return resetWeakPage();
    const grade = els.weakStage.value;
    const reviewLabel = [stageLabel(grade), WEAK_LABELS[state.weakFilter]].filter(Boolean).join(" · ");
    switchView("train");
    startSession({
      wordIds: rows.map(({ word }) => word.id), sessionKind: "weak",
      reviewLabel, notice: reviewLabel, preserveOrder: true
    });
  });

  decksModule.bindDecksEvents(ctx);
  battleModule.bindBattleEvents(ctx);
  quizModule.bindQuizEvents(ctx);

  document.addEventListener("keydown", (event) => {
    if (document.querySelector("#offlineDialog[open], #readerDialog[open]")) return;
    if (event.target.matches("input, textarea, select, [contenteditable]")) return;
    if (els.views.train.classList.contains("active") && state.session && !state.session.answered) {
      if (["enToZhChoice", "zhToEnChoice", "audioToZhChoice", "customChoice"].includes(state.session.mode)) {
        const key = event.key.toUpperCase();
        const choiceIndex = /^[1-5]$/.test(key) ? Number(key) - 1 : CHOICE_KEYS.indexOf(key);
        const button = choiceIndex >= 0 ? els.choices.children[choiceIndex] : null;
        if (button) {
          event.preventDefault();
          button.click();
        }
      }
    } else if (
      els.views.train.classList.contains("active")
      && state.session?.answered
      && !els.trainContinueBtn.hidden
      && (event.key === "Enter" || event.key === " ")
    ) {
      event.preventDefault();
      els.trainContinueBtn.click();
    }
    if (els.views.quiz.classList.contains("active") && state.quiz && !state.quiz.answered) {
      const key = event.key.toUpperCase();
      const choiceIndex = /^[1-5]$/.test(key) ? Number(key) - 1 : CHOICE_KEYS.indexOf(key);
      const button = choiceIndex >= 0 ? els.quizChoices.children[choiceIndex] : null;
      if (button) {
        event.preventDefault();
        button.click();
      }
    } else if (
      els.views.quiz.classList.contains("active")
      && state.quiz?.answered
      && !els.quizContinueBtn.hidden
      && (event.key === "Enter" || event.key === " ")
    ) {
      event.preventDefault();
      els.quizContinueBtn.click();
    }
  });
}

function clearAllTimers() {
  if (state.session?.timerId) { clearInterval(state.session.timerId); state.session.timerId = 0; }
  if (state.session?.advanceTimerId) { clearTimeout(state.session.advanceTimerId); state.session.advanceTimerId = 0; }
  if (state.quiz?.timerId) { clearInterval(state.quiz.timerId); state.quiz.timerId = 0; }
  if (state.quiz?.advanceTimerId) { clearTimeout(state.quiz.advanceTimerId); state.quiz.advanceTimerId = 0; }
  pronunciationPlayer.stop();
}

window.WordSnapInspector = {
  getSnapshot() {
    return {
      activeView: getActiveView(),
      stage: els.stageSelect.value,
      section: els.sectionSelect.value,
      ordered: isOrdered(),
      weakFilter: state.weakFilter,
      offline: document.getElementById("offlineBadge")?.dataset.state || "idle",
      update: document.getElementById("appUpdatePart")?.dataset.state ||
        document.getElementById("appUpdateBar")?.dataset.state || "idle",
      reading: guidedReader.snapshot(),
      buddy: window.WordSnapBuddy?.snapshot(),
      totalWords: Number(els.totalWords.textContent || 0),
      sessionState: els.views.train?.dataset.sessionState || "idle",
      battleState: els.views.battle?.dataset.battleState || "idle",
      quizState: els.views.quiz?.dataset.quizState || "idle",
      flowPhase: document.querySelector("#learningFlow")?.hidden ? "closed" : (state.learningFlow?.phase || "open")
    };
  }
};

async function init() {
  document.body.dataset.activeView = getActiveView();
  setTrainingSessionState("idle");
  bindEvents();
  window.addEventListener("pagehide", () => {
    guidedReader.pause();
    if (!document.querySelector("#learningFlow").hidden && !state.viewedCompletion) pauseLearningFlow();
  });
  document.addEventListener("WeixinJSBridgeReady", () => {
    if (!document.querySelector("#readerDialog").open && els.practiceMode.value === "audioToZhChoice") pronunciationPlayer.prime();
  }, { once: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (!guidedReader.backgroundActive()) guidedReader.pause();
      if (!document.querySelector("#learningFlow").hidden && !state.viewedCompletion) pauseLearningFlow();
      document.querySelector("#flowAudio")?.pause();
      if (!guidedReader.backgroundActive()) clearAllTimers();
      return;
    }
    if (getActiveView() === "wrong") renderWeakList();
    if (!document.querySelector("#learningFlow").hidden && !state.viewedCompletion) resumeLearningFlow();
    if (state.session?.mode === "audioToZhChoice" && !state.session.answered && !state.session.timingReady) {
      showAudioRecovery({ status: "blocked" });
    }
    renderFinalReview();
  });
  try {
    state.db = await storage.openDb();
    await seedBuiltinWords();
    await ensureStageLoaded(els.stageSelect.value);
    await loadState();
    if (state.learningFlow && state.learningFlow.phase !== "done") renderLearningFlow(true);
    else if (location.hash === "#buddy") switchView("buddy");
  } catch (error) {
    setTrainingFeedback(`初始化失败：${error.message || error}`);
  }
}

init();
