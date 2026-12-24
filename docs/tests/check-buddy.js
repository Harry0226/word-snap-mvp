const assert = require("node:assert/strict");
const { initial, update, level, valid, expand } = require("../buddy.js");

const day = "2026-12-18";
const s = initial();
const play = (type, id, buy=false) => update(s, {type,id,who:s.who,buy}, day);
assert(valid(s));
assert(!play("feed","apple"));
assert(!play("choose",0));
assert(play("learn","  Make "));
assert(!play("learn","make"));
for (let i=2;i<=259;i++) {
  assert(play("learn","word"+i));
  assert(!play("learn","word"+i));
  if(i===20) assert.equal(s.earned,25);
  if(i===50) assert.equal(s.earned,65);
  if(i===100) assert.equal(s.earned,140);
}
assert.equal(s.coins,299);
assert(play("unlock",1));
assert(!play("unlock",0));
assert.equal(s.who,1);
assert(play("learn","word260"));
assert.equal(s.coins,300);
for(const id of [-1,9,0.5,"0"]) assert(!play("unlock",id));
for(let id=0;id<9;id++) {
  const exact = initial();
  assert(update(exact,{type:"unlock",id,who:null},day));
  assert.equal(exact.coins,0);
  assert.equal(exact.who,id);
  assert(valid(exact));
  exact.coins=600;
  const other=(id+1)%9;
  assert(!update(exact,{type:"unlock",id:other,who:null},day));
  assert(!update(exact,{type:"unlock",id,who:id},day));
  assert(update(exact,{type:"unlock",id:other,who:id},day));
  assert.equal(exact.coins,300);
  assert(update(exact,{type:"unlock",id,who:other},day));
  assert.equal(exact.coins,0);
  assert.equal(exact.ledger[0].amount,-300);
}
const wallet={...initial(),coins:5};
for (const balance of [3,1,0]) {
  assert(update(wallet,{type:"mistake"},day));
  assert.equal(wallet.coins,balance);
}
assert(!update(wallet,{type:"mistake"},day));
assert.equal(wallet.penalties,5);
assert(update(wallet,{type:"learn",id:"make"},"2026-12-19"));
assert.equal(wallet.penalties,0);
assert.equal(wallet.coins,1);
// A voice belongs to the wallet, independently of the chosen companion.
const voice = { ...initial(), coins: 4999 };
delete voice.baiVoiceOwned;
delete voice.voiceId;
assert(valid(voice));
const redeem = { type: "voice", id: "bai", available: true, redeem: true };
assert(!update(voice, redeem, day));
assert.equal(voice.coins, 4999);
voice.coins++;
for (const change of [{ id: "unknown" }, { redeem: false }, { available: false }]) {
  assert(!update(voice, { ...redeem, ...change }, day));
  assert.equal(voice.coins, 5000);
}
assert(update(voice, redeem, day));
assert.equal(voice.coins, 0);
assert.equal(voice.voiceId, "bai");
assert(voice.baiVoiceOwned);
assert(!valid({ ...voice, baiVoiceOwned: false }));
assert(!valid({ ...voice, baiVoiceOwned: "false" }));
assert(!valid({ ...voice, voiceId: "unknown" }));
const restored = expand(JSON.parse(JSON.stringify(voice)));
restored.coins = 6000;
assert(!update(restored, redeem, day));
assert(update(restored, { type: "voice", id: "official" }, day));
assert(update(restored, { type: "voice", id: "bai" }, day));
assert.equal(restored.coins, 6000);
assert.deepEqual(restored.ledger, [{ day, what: "柏老师语音包", amount: -5000 }]);
const old={...s,version:2,who:0,coins:9};
delete old.penalties;
const migrated=expand(old,day);
assert.equal(migrated.coins,309);
assert.equal(migrated.who,0);
assert.equal(expand(migrated,day).coins,309);
assert.equal(expand({...old,who:null},day).coins,9);
assert(!valid({...migrated,penalties:-1}));
assert(play("unlock",0));
assert.equal(s.earned,300);
assert(play("name","夏天"));
assert(!play("wear","night",true));
for(let i=261;i<=301;i++) assert(play("learn","word"+i));
assert(!play("wear","jacket"));
assert(play("wear","jacket",true));
assert.equal(s.coins,9);
assert(play("wear","base"));
assert(play("wear","jacket"));
assert.equal(s.coins,9);
assert(play("feed","apple"));
assert(!play("feed","apple"));
assert.equal(s.coins,1);
assert.equal(s.xp,313);
assert.equal(level(s.xp),4);
assert.equal(s.visits,1);
assert(update(s,{type:"learn",id:"make"},"2026-12-19"));
assert(!play("learn","old"));
assert.deepEqual([s.words.length,s.visits,s.earned,s.coins],[1,2,1,2]);
assert.deepEqual(expand(JSON.parse(JSON.stringify(s))),s);
for(const edit of [{who:9},{who:-1},{owned:[]},{coins:-2},{words:9},{outfits:null},{version:1}]) {
  assert(!valid({...s,...edit}));
}
for (const count of [4,13]) {
  const legacy={...s,coins:420,who:count-1,aliases:Array(count).fill(""),outfits:Array(count).fill("base")};
  delete legacy.version;
  legacy.aliases[count-1]="夏天";
  legacy.outfits[count-1]="jacket";
  assert(valid(legacy));
  assert(!valid({...legacy,who:count}));
  const current=expand(legacy);
  assert(valid(current));
  assert.equal(current.who,null);
  assert.equal(current.coins,420);
  assert.equal(current.xp,s.xp);
  assert.deepEqual(current.owned,s.owned);
  assert.equal(current.aliases.length,9);
  assert.equal(current.aliases[8],count===4?"":"夏天");
  assert.equal(current.outfits[8],count===4?"base":"jacket");
  assert(update(current,{type:"unlock",id:8,who:null},"2026-12-19"));
  assert.equal(current.coins,420);
}
console.log("Partner island: free first pick, paid switches, migration, wrong picks, rewards and purchases passed");
