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
assert(!play("unlock",0));
assert.equal(s.who,null);
assert(play("learn","word260"));
assert.equal(s.coins,300);
for(const id of [-1,9,0.5,"0"]) assert(!play("unlock",id));
for(let id=0;id<9;id++) {
  const exact = structuredClone(s);
  assert(update(exact,{type:"unlock",id},day));
  assert.equal(exact.coins,0);
  assert.equal(exact.who,id);
  assert.equal(exact.ledger[0].amount,-300);
  assert(valid(exact));
  exact.coins=900;
  for(let other=0;other<9;other++) assert(!update(exact,{type:"unlock",id:other},day));
  assert.equal(exact.coins,900);
  assert.equal(exact.who,id);
}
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
  assert(update(current,{type:"unlock",id:8},"2026-12-19"));
  assert.equal(current.coins,120);
}
console.log("Partner island: single paid unlock, two legacy formats, rewards, daily rollover and purchases passed");
