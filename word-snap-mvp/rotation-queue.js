(function exposeRotationQueue(root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.WordSnapRotation = api;
}(typeof globalThis !== "undefined" ? globalThis : this, () => {
  const ROTATION_STATE_VERSION = 2;

  function uniqueIds(items, validIds) {
    const seen = new Set();
    return (Array.isArray(items) ? items : []).filter((id) => {
      if (!validIds.has(id) || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }

  function shuffleIds(items, random = Math.random) {
    const copy = [...items];
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(random() * (index + 1));
      [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
    }
    return copy;
  }

  function createRotationState(poolIds, random) {
    const ids = [...new Set(poolIds)];
    return {
      version: ROTATION_STATE_VERSION,
      cycle: 1,
      knownIds: ids,
      remaining: shuffleIds(ids, random),
      deferred: [],
      active: []
    };
  }

  function reconcileRotationState(savedState, poolIds, random) {
    const ids = [...new Set(poolIds)];
    const validIds = new Set(ids);
    if (!savedState || savedState.version !== ROTATION_STATE_VERSION) {
      return createRotationState(ids, random);
    }

    const active = uniqueIds(savedState.active, validIds);
    const activeSet = new Set(active);
    const deferred = uniqueIds(savedState.deferred, validIds)
      .filter((id) => !activeSet.has(id));
    const reserved = new Set([...active, ...deferred]);
    const remaining = uniqueIds(savedState.remaining, validIds)
      .filter((id) => !reserved.has(id));
    remaining.forEach((id) => reserved.add(id));

    const knownIds = new Set(Array.isArray(savedState.knownIds) ? savedState.knownIds : []);
    const addedIds = ids.filter((id) => !knownIds.has(id) && !reserved.has(id));

    return {
      version: ROTATION_STATE_VERSION,
      cycle: Math.max(1, Number(savedState.cycle || 1)),
      knownIds: ids,
      remaining: [...remaining, ...shuffleIds(addedIds, random)],
      deferred,
      active
    };
  }

  function prepareRotationBatch(savedState, poolIds, sizeValue, options = {}) {
    const random = options.random || Math.random;
    const ids = [...new Set(poolIds)].filter(Boolean);
    const state = reconcileRotationState(savedState, ids, random);

    // 正序按原表继续未答的部分，尾批不跨轮补题。
    if (options.ordered) {
      if (sizeValue === "all") {
        // 正序下“全部”同样代表完整词池，而不是仅剩未完成的部分。
        state.active = [...ids];
        state.remaining = [];
        state.deferred = [];
        return { state, batch: [...state.active] };
      }
      const pending = new Set([...state.active, ...state.remaining, ...state.deferred]);
      if (!pending.size && ids.length) state.cycle += 1;
      const ordered = pending.size ? ids.filter((id) => pending.has(id)) : ids;
      const size = Math.max(1, Number(sizeValue) || 1);
      state.active = ordered.slice(0, size);
      state.remaining = ordered.slice(size);
      state.deferred = [];
      return { state, batch: [...state.active] };
    }

    // 将上一轮的 active 单词移到 deferred 队列
    if (state.active.length) {
      const deferredSet = new Set(state.deferred);
      state.active.forEach((id) => {
        if (!deferredSet.has(id)) {
          state.deferred.push(id);
          deferredSet.add(id);
        }
      });
      state.active = [];
    }

    // 如果 remaining 和 deferred 都为空，说明所有单词都刷完了，重新洗牌开始新一轮
    if (!state.remaining.length && !state.deferred.length && ids.length) {
      state.cycle += 1;
      state.remaining = shuffleIds(ids, random);
    }

    let batch;
    if (sizeValue === "all") {
      // “全部”是明确的全池快照，不能被此前已经刷过的批次缩短。
      // 这样用户先刷 100 词，再切换“全部词”时仍会看到完整词库。
      batch = shuffleIds(ids, random);
      state.remaining = [];
      state.deferred = [];
      state.active = [...batch];
      return { state, batch: [...state.active] };
    } else {
      const requestedSize = Math.max(1, Number(sizeValue) || 1);
      const targetSize = Math.min(requestedSize, ids.length);
      // 优先从 remaining 中取，不足时再从 deferred 中取
      const batchIds = [];
      while (batchIds.length < targetSize) {
        if (state.remaining.length) {
          batchIds.push(state.remaining.shift());
        } else if (state.deferred.length) {
          batchIds.push(state.deferred.shift());
        } else {
          // 一轮末尾不足所选题量时，立即开启下一轮补足；同一批内不重复。
          state.cycle += 1;
          const selected = new Set(batchIds);
          state.remaining = shuffleIds(ids, random).filter((id) => !selected.has(id));
          if (!state.remaining.length) break;
        }
      }
      batch = batchIds;
    }

    state.active = [...batch];
    return { state, batch };
  }

  function completeRotationItem(savedState, itemId) {
    if (!savedState || savedState.version !== ROTATION_STATE_VERSION) return savedState;
    return {
      ...savedState,
      active: savedState.active.filter((id) => id !== itemId)
    };
  }

  return {
    ROTATION_STATE_VERSION,
    prepareRotationBatch,
    completeRotationItem
  };
}));
