(function buddyModule(root) {
  const KEY = "companion:v1";
  const people = [
    ["时屿", "沙漏守护者", "一粒沙，一个词，慢慢积累。", "#d8e7fc"],
    ["米可", "棒球手", "击掌！这次一定能打出全垒打！", "#fce3da"],
    ["栗子", "森林向导", "沿着脚印出发，我来带路！", "#e0efcf"],
    ["赤枫", "林间弓手", "瞄准目标，我们再试一次！", "#ffe5c5"],
    ["路叔", "巴士司机", "坐稳啦，下一站是新单词！", "#cfebed"],
    ["小驰", "飞行英雄", "准备好了吗？一起起飞！", "#e4e4ff"],
    ["麦芽", "面包师", "今天也给你留了刚烤好的面包。", "#ffebcf"],
    ["小夜", "玩偶收藏家", "我的小猫也想和你击掌！", "#ecdef6"],
    ["阿力", "力量教练", "每天练一点，记忆力也能变强。", "#d7e9f5"]
  ];
  const price = 300;
  const voicePrice = 5000;
  const food = [
    ["apple", "脆甜苹果", 8, 12, "#ffebde"],
    ["rice", "海苔饭团", 15, 25, "#e7f2e8"],
    ["cake", "草莓蛋糕", 26, 48, "#ffe6ef"],
    ["tea", "青柠气泡水", 12, 19, "#def6f9"]
  ];
  const clothes = [
    ["base", "初见套装", 0, "#edf0f5"],
    ["jacket", "海风校队", 32, "#dcecff"],
    ["rain", "晴天雨衣", 68, "#fff0c2"],
    ["berry", "草莓物语", 92, "#ffe2e7"],
    ["night", "夜航星使", 145, "#e7e3ff"],
    ["camp", "森林邮差", 110, "#dcf0e2"]
  ];
  const steps = [[20, 5], [50, 10], [100, 25]];
  const titles = ["初次见面", "熟悉面孔", "同桌搭档", "默契好友", "灵魂拍档"];
  const motions = [["wave", "招手", "hand", 1], ["jump", "欢呼", "party-popper", 1],
    ["dance", "跳舞", "sparkles", 2], ["love", "比心", "heart", 3]];
  const initial = () => ({
    version: 3, who: null, aliases: people.map(()=>""), coins: 0, xp: 0, outfits: people.map(()=>"base"),
    penalties: 0, baiVoiceOwned: false, voiceId: "official",
    owned: ["base"], date: "", words: [], earned: 0, visits: 0, ledger: []
  });
  const level = xp => 1 + Math.floor(xp / 100);
  function valid(v) {
    const list = a => Array.isArray(a) && a.every(x => typeof x === "string");
    if (!v || !list(v.aliases)) return false;
    const count = v.aliases.length;
    if (v.version === undefined ? ![4,13].includes(count) : ![2,3].includes(v.version) || count !== people.length) return false;
    if (v.version === 3 && (!Number.isSafeInteger(v.penalties) || v.penalties < 0)) return false;
    // Older companion backups have neither voice field.
    if (v.baiVoiceOwned !== undefined || v.voiceId !== undefined) {
      if (typeof v.baiVoiceOwned !== "boolean" || !(v.voiceId === "official" || (v.voiceId === "bai" && v.baiVoiceOwned))) return false;
    }
    return (v.who === null || (Number.isInteger(v.who) && v.who >= 0 && v.who < count))
      && [v.coins, v.xp, v.earned, v.visits].every(x => Number.isSafeInteger(x) && x >= 0)
      && typeof v.date === "string" && list(v.words)
      && list(v.owned) && v.owned.includes("base") && v.owned.every(id => clothes.some(c => c[0] === id))
      && list(v.outfits) && v.outfits.length === v.aliases.length && v.outfits.every(id => v.owned.includes(id))
      && Array.isArray(v.ledger) && v.ledger.every(l => typeof l?.day === "string" && typeof l.what === "string" && Number.isSafeInteger(l.amount));
  }
  function expand(v, day) {
    if (!v) return initial();
    if (!valid(v)) throw Error("伙伴存档格式错误");
    if (v.version === undefined) {
      const clean = initial();
      return { ...v, version: 3, penalties: 0, who: null,
        aliases: v.aliases.length === 13 ? v.aliases.slice(4) : clean.aliases,
        outfits: v.outfits.length === 13 ? v.outfits.slice(4) : clean.outfits };
    }
    if (v.version === 3) return v;
    // In 1.4 every selected partner cost 300. Refund once, even if the ledger rolled over.
    const migrated = { ...v, ledger: v.ledger.slice(), version: 3, penalties: 0 };
    daily(migrated, day || v.date);
    if (v.who !== null) pay(migrated, price, "首次选择返还");
    return migrated;
  }
  function daily(s, day) {
    if (s.date < day) {
      s.date = day;
      s.words = [];
      s.earned = 0;
      s.penalties = 0;
    }
  }
  function pay(s, amount, what) {
    s.coins += amount;
    const last = s.ledger[0];
    if (last?.day === s.date && last.what === what && what === "刷词") last.amount += amount;
    else s.ledger.unshift({ day: s.date, what, amount });
    s.ledger.length = Math.min(20, s.ledger.length);
  }
  function update(s, action, day) {
    const { type, id } = action;
    daily(s, day);
    if (type === "learn") {
      const key = id.trim().toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ");
      if (!key || s.date !== day || s.words.includes(key)) return false;
      if (!s.words.length) s.visits++;
      s.words.push(key);
      const bonus = steps.find(([n]) => n === s.words.length)?.[1] || 0;
      s.earned += 1 + bonus;
      s.xp++;
      pay(s, 1, "刷词");
      if (bonus) pay(s, bonus, s.words.length + " 词奖励");
      return true;
    }
    if (type === "mistake") {
      if (!s.coins || s.date !== day) return false;
      const cost = Math.min(2, s.coins);
      s.penalties += cost;
      pay(s,-cost,"刷词选错");
      return true;
    }
    if (type === "voice") {
      if (id !== "official" && id !== "bai") return false;
      if (id === "bai" && !s.baiVoiceOwned) {
        if (action.redeem !== true || !action.available || s.coins < voicePrice) return false;
        pay(s, -voicePrice, "柏老师语音包");
        s.baiVoiceOwned = true;
      }
      if ((s.voiceId || "official") === id) return false;
      s.voiceId = id;
      return true;
    }
    if (type === "unlock") {
      if (action.who !== s.who || !Number.isInteger(id) || !people[id] || id === s.who) return false;
      if (s.who !== null) {
        if (s.coins < price) return false;
        pay(s, -price, "更换为" + people[id][0]);
      }
      s.who = id;
      return true;
    }
    if (s.who === null || action.who !== s.who) return false;
    if (type === "name") {
      s.aliases[s.who] = Array.from(id.trim()).slice(0, 10).join("");
      return true;
    }
    if (type === "feed") {
      const item = food.find(f => f[0] === id);
      if (!item || item[2] > s.coins) return false;
      pay(s, -item[2], item[1]);
      s.xp += item[3];
      return true;
    }
    if (type === "wear") {
      const item = clothes.find(c => c[0] === id);
      if (!item) return false;
      if (!s.owned.includes(id)) {
        if (!action.buy || s.coins < item[2]) return false;
        pay(s, -item[2], item[1]);
        s.owned.push(id);
      }
      s.outfits[s.who] = id;
      return true;
    }
    return false;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { initial, update, level, valid, expand };
    return;
  }

  const $ = id => document.getElementById(id);
  const view = $("view-buddy"), modal = $("buddyDialog");
  const esc = v => root.WordSnapUtils.escapeHtml(String(v));
  const icon = name => '<img src="./assets/icons/' + name + '.svg" width="19" alt="">';
  const money = n => '<span class="b-cash"><i aria-hidden="true"></i>' + n + '</span>';
  const button = (action, label, cls = "", attr = "") =>
    '<button type="button" data-b="' + action + '" class="' + cls + '" ' + attr + '>' + label + '</button>';
  const tool = (action, name, label) => button(action, icon(name), "b-icon", 'aria-label="' + label + '" title="' + label + '"');
  let db, today, go, s = initial(), active = false, saving = false, tab = "friends";
  let focus = 0, dress, scene, preparing, hideTimer, midnight;
  const alias = i => s.aliases[i] || people[i][0];

  // Read-modify-write in a single transaction, including when two tabs are open.
  function transact(action) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction("meta", "readwrite");
      const store = tx.objectStore("meta");
      const get = store.get(KEY);
      let value, changed, cost = 0;
      get.onsuccess = () => {
        const saved = get.result?.value;
        value = expand(saved, today());
        daily(value, today());
        const before = value.coins;
        changed = action && update(value, action, action.day || today());
        if (action?.type === "mistake") cost = before-value.coins;
        if (changed || (saved && saved.version !== 3)) store.put({ key: KEY, value });
      };
      tx.oncomplete = () => {
        s = value;
        balance();
        resolve(action?.type === "mistake" ? cost : changed);
      };
      tx.onabort = () => reject(tx.error);
    });
  }
  function balance() {
    view.dataset.baiVoiceOwned = String(!!s.baiVoiceOwned);
    $("buddyBalance").innerHTML = s.who === null && !s.coins ? "选择伙伴" : money(s.coins);
    $("buddyWallet").innerHTML = money(s.coins) + icon("info");
  }
  function voiceState() {
    return { owned: !!s.baiVoiceOwned, selected: s.voiceId || "official", price: voicePrice, balance: s.coins };
  }
  async function refreshVoice() {
    await transact();
    return voiceState();
  }
  async function selectVoice(id, redeem = false, words = []) {
    const available = id === "bai" && words.length > 0 && root.WordSnapBai?.ready(words);
    await transact({ type: "voice", id, redeem, available });
    return voiceState();
  }
  function init(database, meta, date, switchView) {
    if (db) return;
    db = database;
    today = date;
    go = switchView;
    const saved = meta.find(m => m.key === KEY)?.value;
    s = valid(saved) ? expand(saved, today()) : initial();
    if (valid(saved) && saved.version !== 3) transact().catch(() => { $("buddyBalance").textContent = "金币未保存"; });
    daily(s, today());
    balance();
    if (view.classList.contains("active")) visit(true);
  }
  function reward(word, day, correct = true) {
    if (!db) return;
    return transact({ type: correct ? "learn" : "mistake", id: word, day }).then(changed => {
      if (changed && active) render();
      return correct ? 0 : changed;
    }).catch(() => { $("buddyBalance").textContent = "金币未保存"; });
  }
  function message(text) {
    clearTimeout(hideTimer);
    $("buddyMessage").hidden = !text;
    $("buddyMessage").textContent = text;
    if (text) hideTimer = setTimeout(() => { $("buddyMessage").hidden = true; }, 2600);
  }
  async function load() {
    if (scene) return;
    if (!preparing) preparing = (async () => {
      const loader = root.WordSnapAssetLoader.loadScriptWithRetry;
      await loader("./vendor/three-0.160.1.min.js?v=160");
      await loader("./assets/islanders/outlines.js?v=1");
      await loader("./islanders.js?v=20261218-f1");
      await loader("./buddy-scene.js?v=20261218-f1");
      scene = await root.WordSnapIsland($("buddyScene"), act);
    })().finally(() => { preparing = null; });
    await preparing;
  }
  function scheduleDay() {
    clearTimeout(midnight);
    const d = new Date();
    d.setHours(24, 0, 0, 50);
    midnight = setTimeout(() => { if (active) refresh(); }, Math.max(500, d - Date.now()));
  }
  async function refresh() {
    await transact();
    if (!active) return;
    render();
    scheduleDay();
  }
  async function visit(open) {
    if (!open) {
      active = false;
      scene?.pause();
      clearTimeout(midnight);
      view.dataset.state = "closed";
      if (modal.open) modal.close();
      return;
    }
    if (!db || active) return;
    active = true;
    message("");
    view.dataset.state = "loading";
    try {
      await transact();
      if (!active) return;
      tab = s.who === null ? "friends" : "home";
      focus = s.who ?? 0;
      dress = null;
      render();
      scheduleDay();
      await load();
      if (!active) return;
      $("buddyLoad").hidden = true;
      scene.resume();
      render();
      scene.play("wave");
    } catch (error) {
      if (!active) return;
      view.dataset.state = "error";
      $("buddyLoad").hidden = false;
      $("buddyLoad").innerHTML = '未能打开 3D 场景 ' + button("retry", "重试", "b-main");
      console.warn("伙伴岛", error);
    }
  }
  function thumb(kind, id) {
    const src = scene?.thumb(kind, id);
    return src ? '<img class="b-photo" alt="" src="' + src + '">' : '<span class="b-photo"></span>';
  }
  function friends() {
    const first = s.who === null;
    const short = first ? 0 : Math.max(0,price-s.coins);
    return '<div class="b-row"><h3>' + (first ? '选择学习伙伴' : '更换学习伙伴') +
      '</h3><span class="b-price">' + (first ? '首次免费' : '每次 ' + money(price)) + '</span></div>' +
      '<div class="b-friends b-nine">' + people.map(([name, job, line, color], i) =>
        button("preview:" + i, thumb("person", i) + '<b>' + name + '</b><small>' + job + '</small>' +
          (focus === i ? '<i>' + icon("check") + '</i>' : ""), "b-friend",
        'style="--tint:' + color + '" aria-pressed="' + (i === focus) + '"')).join("") + '</div>' +
      '<div class="b-pick"><p class="b-note">每次更换需 300 金币，换回原伙伴也一样</p>' +
      (focus === s.who ? button("tab:home", "返回当前伙伴", "b-main")
        : short ? button("train", "还差 " + short + " 金币，去刷词" + icon("arrow-right"), "b-main")
        : button("choose", first ? "免费选择" + people[focus][0] : "换成" + people[focus][0] + " " + money(price), "b-main", scene ? "" : "disabled")) + "</div>";
  }
  function confirmPartner() {
    const first = s.who === null;
    const cost = first ? 0 : price;
    if (focus === s.who || s.coins < cost || !scene) return;
    const name = people[focus][0];
    dialog((first ? "选择" : "换成") + name + "？", '<div class="b-confirm">' + thumb("person",focus) +
      '<div>' + (first ? "首次免费" : money(cost)) + '<p>剩余 ' + (s.coins-cost) + ' 金币</p></div></div>' +
      '<p>之后每次更换伙伴，包括换回原伙伴，都需要 300 金币。默契值和已购衣服会保留。</p>',
      button("unlock:"+focus, first ? "确认免费选择" : "确认更换", "b-main") + button("close", "再想想", "b-cancel"));
    modal.dataset.from = String(s.who);
  }
  function home() {
    const n = s.words.length;
    return '<div class="b-row"><h3>今日收获</h3><span>获得 ' + money(s.earned) + ' · 扣除 ' + money(s.penalties) + '</span></div>' +
      '<div class="b-metrics"><div><strong>' + n + '</strong> 词</div><span>累计学习 ' + s.visits + ' 天</span></div>' +
      '<div class="b-tasks">' + steps.map(([goal, bonus]) => '<div class="b-task ' + (n >= goal ? "met" : "") + '">' +
        '<span>答对 ' + goal + ' 词</span><progress max="' + goal + '" value="' + Math.min(goal, n) + '"></progress>' +
        (n >= goal ? icon("check") + '已领' : '+' + money(bonus)) + '</div>').join("") + '</div>' +
      '<p class="b-note">每日每词首次答对 +1 金币、+1 默契，选错 −2 金币</p>' +
      button("train", '去刷词' + icon("arrow-right"), "b-main") +
      '<h4>互动</h4><div class="b-actions">' + motions.map(([id, label, glyph, min]) => {
        const locked = level(s.xp) < min;
        return button("play:" + id, icon(glyph) + label + (locked ? '<small>Lv.' + min + '</small>' : ""), "b-motion", locked ? 'disabled' : "");
      }).join("") + '</div>';
  }
  function snacks() {
    return '<h3>小食铺</h3><div class="b-grid">' + food.map(([id, name, price, xp, color]) =>
      button("food:" + id, thumb("food", id) + '<strong>' + name + '</strong><span>默契 +' + xp + '</span>' + money(price),
        "b-product", 'style="--tint:' + color + '"')).join("") + '</div>';
  }
  function wardrobe() {
    const item = clothes.find(c => c[0] === dress) || clothes[0];
    const equipped = s.outfits[s.who] === dress;
    const owned = s.owned.includes(dress);
    return '<div class="b-row"><h3>衣橱</h3><span>已拥有 ' + s.owned.length + ' / ' + clothes.length + '</span></div>' +
      '<div class="b-grid b-styles">' + clothes.map(([id, name, price, color]) =>
        button("try:" + id, thumb("look", id) + '<b>' + name + '</b>' +
        (id === s.outfits[s.who] ? '<span>穿着中</span>' : s.owned.includes(id) ? '<span>已拥有</span>' : money(price)),
        "b-product", 'aria-pressed="' + (id === dress) + '" style="--tint:' + color + '"')).join("") + '</div>' +
      button(owned ? "equip" : "buy", equipped ? "穿着中" : owned ? "换上" + item[1] : "兑换并穿上 " + money(item[2]),
        "b-main", equipped ? "disabled" : "");
  }
  function render() {
    if (!active) return;
    view.dataset.state = scene ? "ready" : "loading";
    if (s.who === null) tab = "friends";
    else if (tab !== "friends") focus = s.who;
    if (modal.open && modal.querySelector('[data-b^="unlock:"]') && modal.dataset.from !== String(s.who)) modal.close();
    view.dataset.tab = tab;
    view.dataset.selected = s.who ?? "";
    const i = tab === "friends" ? focus : s.who;
    const lv = level(s.xp);
    scene?.show(i, tab === "dress" ? dress : s.outfits[i]);
    $("islandDate").textContent = s.who === null ? "伙伴预览" : s.visits ? "一起学习 " + s.visits + " 天" : "初见 · 晴";
    balance();
    const preview = tab === "friends";
    $("buddyControls").innerHTML = (preview ? tool("prev", "chevron-left", "上一位伙伴") : "") +
      '<div class="b-id"><div><strong>' + esc(preview ? people[i][0] : alias(i)) + '</strong>' +
      (!preview ? tool("name", "pencil", "修改昵称") : "") + '</div>' +
      (preview ? '<span>' + people[i][1] + '</span>' : '<span>Lv.' + lv + ' · ' + titles[Math.min(lv - 1, titles.length - 1)] +
        '</span><div class="b-xp"><progress max="100" value="' + s.xp % 100 + '"></progress>' + s.xp % 100 + ' / 100</div>') +
      '</div>' + (preview ? tool("next", "chevron-right", "下一位伙伴") : "");
    $("buddyTabs").hidden = s.who === null;
    $("buddyTabs").innerHTML = [["home", "日常", "heart"], ["food", "小食铺", "cooking-pot"], ["dress", "衣橱", "shirt"], ["friends","换伙伴","users-round"]]
      .map(([id, name, glyph]) => button("tab:" + id, icon(glyph) + name, "", 'aria-pressed="' + (tab === id) + '"')).join("");
    $("buddyPanel").innerHTML = ({ home, friends, food: snacks, dress: wardrobe })[tab]();
  }
  function dialog(title, content, actions) {
    modal.innerHTML = '<div class="b-row"><h3 id="buddyDialogTitle">' + title + '</h3>' + tool("close", "x", "关闭") + '</div>' +
      content + actions;
    modal.showModal();
  }
  function wallet() {
    dialog("我的金币", '<div class="b-wallet">' + money(s.coins) + '</div><p>每个英文词当天首次答对得 1 金币。累计答对 20、50、100 个不同词，分别再得 5、10、25 金币。刷词每选错一次扣 2 金币，最低扣至 0。「不会」和跳过不扣。</p>' +
      '<h4>最近收支</h4><div class="b-log">' + (s.ledger.map(l => '<div><span>' + esc(l.day.slice(5)) + '</span>' + esc(l.what) +
      '<b>' + (l.amount > 0 ? "+" : "") + Number(l.amount) + '</b></div>').join("") || '暂无收支') + '</div>', '');
  }
  function confirmItem(item, eat) {
    const [id, name, price, xp] = item;
    const canSpend = s.coins >= price;
    dialog(name, '<div class="b-confirm">' + thumb(eat ? "food" : "look", id) +
      '<div>' + money(price) + '<p>' + (eat ? "喂给" + esc(alias(s.who)) + " · 默契 +" + xp : "兑换后永久拥有") +
      '</p></div></div>' + (!canSpend ? '<p>还差 ' + (price - s.coins) + ' 金币</p>' : ""),
      button(!canSpend ? "train" : (eat ? "feed:" : "purchase:") + id, canSpend ? (eat ? "兑换并喂食" : "确认兑换") : "去刷词赚金币", "b-main"));
  }
  function act(id) {
    if (!active || !scene || s.who === null || tab === "friends") return;
    scene.play(id);
    message(id === "wave" ? people[s.who][2] :
      id === "pat" ? "收到你的鼓励啦！" : id === "jump" ? "击掌！" : id === "love" ? "今天也有好好努力呢！" : "");
  }
  async function commit(type, id, done) {
    if (saving) return;
    saving = true;
    const before = level(s.xp);
    try {
      const changed = await transact({ type, id, who: s.who, buy: type === "wear" && modal.open });
      modal.close();
      if (!changed) {
        tab = s.who === null ? "friends" : "home";
        message("余额或伙伴已变化，请重新确认");
      } else done();
      render();
      if (level(s.xp) > before) message("默契升级 · Lv." + level(s.xp));
    } catch {
      modal.close();
      message("保存失败，请检查设备空间");
    } finally { saving = false; }
  }
  function changeTab(key) {
    tab = key;
    focus = s.who ?? 0;
    dress = s.outfits[focus];
    message("");
    render();
    $("buddyStudio").scrollTop = 0;
  }
  $("buddyWallet").addEventListener("click", wallet);
  view.addEventListener("click", e => {
    const b = e.target.closest("[data-b]");
    if (!b || saving) return;
    const [op, id] = b.dataset.b.split(":");
    switch (op) {
      case "retry": active = false; visit(true); break;
      case "train": modal.close(); go("train"); break;
      case "close": modal.close(); break;
      case "tab": changeTab(id); break;
      case "prev": case "next": case "preview": {
        if (tab !== "friends") break;
        focus = id ? Number(id) : (focus + (op === "next" ? 1 : -1) + people.length) % people.length;
        message(""); render(); scene?.play("wave"); break;
      }
      case "choose": confirmPartner(); break;
      case "unlock":
        if (modal.open && modal.dataset.from === String(s.who) && Number(id) === focus) commit("unlock", focus, () => {
          changeTab("home"); message("今天也一起加油吧！"); scene?.play("jump");
        });
        break;
      case "name":
        dialog("伙伴昵称", '<input id="bAlias" maxlength="10" placeholder="' + esc(people[s.who][0]) + '" value="' +
          root.WordSnapUtils.escapeAttr(s.aliases[s.who]) + '">', button("rename", "保存", "b-main"));
        break;
      case "rename": commit("name", $("bAlias").value, () => message("昵称已保存")); break;
      case "food": confirmItem(food.find(f => f[0] === id), true); break;
      case "feed": commit("feed", id, () => {
        scene?.play("eat", id); message("真好吃！默契 +" + food.find(f => f[0] === id)[3]);
      }); break;
      case "try": dress = id; render(); scene?.play("pose"); break;
      case "buy": confirmItem(clothes.find(c => c[0] === dress), false); break;
      case "equip": case "purchase": commit("wear", id || dress, () => { scene?.play("jump"); message("换装成功"); }); break;
      case "play": act(id); break;
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (!active) return;
    if (document.hidden) scene?.pause();
    else { scene?.resume(); refresh().catch(() => message("读取进度失败")); }
  });
  root.WordSnapBuddy = { init, visit, reward, valid, voiceState, refreshVoice, selectVoice, snapshot: () => ({
    ...view.dataset, name: s.who === null ? "" : alias(s.who), balance: s.coins, today: s.words.length,
    earned: s.earned, penalties: s.penalties, xp: s.xp, level: level(s.xp), outfit: s.outfits[s.who], owned: [...s.owned],
    preview: focus, price, motion: scene?.motion(), voice: voiceState()
  }) };
})(typeof window === "undefined" ? globalThis : window);
