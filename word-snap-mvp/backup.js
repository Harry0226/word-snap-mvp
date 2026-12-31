// Full-device snapshots are separate from the wordbook's additive JSON import.
(() => {
  const keys = { words: "id", records: "wordId", meta: "key", quizWrongAnswers: "questionId", streaks: "key" };
  const stores = Object.keys(keys);
  const el = id => document.getElementById(id);
  const notice = (message, error = false) => {
    el("backupStatus").textContent = message;
    el("backupStatus").dataset.error = error;
  };
  const lock = busy => {
    el("backupOpen").disabled = busy;
    el("backupSave").disabled = busy;
  };

  async function checksum(data) {
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
  }

  function snapshot() {
    return new Promise((resolve, reject) => {
      const tx = state.db.transaction(stores);
      const data = { app: "word-snap", version: 3, exportedAt: Date.now() };
      for (const store of stores) {
        const request = tx.objectStore(store).getAll();
        request.onsuccess = () => { data[store] = request.result; };
      }
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => {
        // Stage seed versions belong to this installation, not to the student's history.
        data.meta = data.meta.filter(r => !r.key.startsWith("builtin") && !r.key.startsWith("studyOptions:"));
        for (const grade of STAGES) {
          const value = readStudyOptions(grade);
          if (value) data.meta.push({ key: "studyOptions:" + grade, value });
        }
        resolve(data);
      };
    });
  }

  async function save() {
    lock(true);
    try {
      const data = await snapshot();
      const json = JSON.stringify({ data, checksum: await checksum(data) });
      if (window.WordSnapAndroid) {
        window.WordSnapAndroid.saveJson(json, true);
        return;
      }
      const file = new Blob([json], { type: "application/json" });
      const anchor = document.createElement("a");
      anchor.download = "秒懂词-学习备份-" + getTodayStr() + ".json";
      anchor.href = URL.createObjectURL(file);
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(anchor.href), 60000);
      notice("已生成备份，请保存到文件中。共 " + data.records.length + " 条单词学习记录。");
    } catch {
      notice("备份失败，请确认浏览器允许本地存储和下载。", true);
    } finally {
      lock(false);
    }
  }

  function validate(data) {
    if (data?.app !== "word-snap" || data.version !== 3 || !Number.isFinite(data.exportedAt)) return false;
    for (const name of stores) {
      if (!Array.isArray(data[name])) return false;
      const ids = data[name].map(r => r?.[keys[name]]);
      if (ids.some(id => typeof id !== "string" || !id) || new Set(ids).size !== ids.length) return false;
    }
    if (data.words.some(w => typeof w.en !== "string" || typeof w.zh !== "string" || typeof w.grade !== "string")) return false;
    if (data.streaks.some(s => s.checkInDates && !Array.isArray(s.checkInDates))) return false;
    if (data.quizWrongAnswers.some(q => !Number.isFinite(q.wrongCount))) return false;
    for (const { key, value } of data.meta) {
      if (key === "companion:v1" && !window.WordSnapBuddy?.valid(value)) return false;
      if (key.startsWith("builtin")) return false;
      if (key.startsWith("dailyTask:") && !Array.isArray(value?.wordIds)) return false;
      if (key.startsWith("studyOptions:") && typeof value?.section !== "string") return false;
      if (key.startsWith("learningCompletion:") || (key === FLOW_KEY && value)) {
        if (!Number.isFinite(value?.report?.total) || !Number.isFinite(value?.scores?.spelling)) return false;
        if (value.spellingTotal != null && !Number.isFinite(value.spellingTotal)) return false;
        if (key === FLOW_KEY && value.phase !== "done" && !value.spelling?.[value.index]) return false;
      }
    }
    return true;
  }

  function replace(data) {
    return new Promise((resolve, reject) => {
      // A quota error or a bad key aborts every clear/write, including the clears.
      const tx = state.db.transaction(stores, "readwrite");
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = resolve;
      try {
        for (const name of stores) {
          const store = tx.objectStore(name);
          store.clear();
          for (const row of data[name]) store.add(row);
        }
      } catch (err) {
        tx.abort();
        reject(err);
      }
    });
  }

  async function restore(file) {
    if (!file) return;
    lock(true);
    try {
      const { data, checksum: expected } = JSON.parse(await file.text());
      if (!validate(data) || await checksum(data) !== expected) throw new Error("invalid");
      const date = new Date(data.exportedAt).toLocaleString("zh-CN");
      if (!confirm("恢复 " + date + " 的备份（" + data.records.length + " 条单词记录）？\n本机现有学习数据将被替换，不能撤销。请先导出本机备份。")) return;
      await replace(data);
      try {
        // The restored settings in IndexedDB become authoritative after reload.
        for (const grade of STAGES) localStorage.removeItem(DB_NAME + ":studyOptions:" + grade);
      } catch { /* Storage may be disabled. */ }
      state.learningFlow = null;
      location.reload();
    } catch (err) {
      notice(err.name === "QuotaExceededError" ? "空间不足，未恢复备份。" : "恢复失败，原数据未替换。请选择完整的学习备份文件。", true);
    } finally {
      lock(false);
      el("backupFile").value = "";
    }
  }

  el("backupSave").addEventListener("click", save);
  el("backupOpen").addEventListener("click", () => {
    if (state.session || state.quiz || state.battle) return notice("请结束当前练习或重新打开应用后再恢复备份。", true);
    el("backupFile").click();
  });
  el("backupFile").addEventListener("change", event => restore(event.target.files[0]));
})();
