"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const C=require("../dist/core.js"),X=require("../dist/checks.js");
const box={window:{}},read=file=>fs.readFileSync(path.join(__dirname,"../dist",file),"utf8");
for(const file of ["catalog.js","practice.js"])vm.runInNewContext(read(file),box);
const c=JSON.parse(JSON.stringify(box.window.RTL_CATALOG)),tasks=c.tasks;
const ts="2026-12-27T12:00:00.000Z";
const attempt=(key,seed)=>({version:1,seed,answers:X.questions(key,seed).map(q=>q.value)});
const pair=key=>({updatedAt:ts,attempts:[attempt(key,13567),attempt(key,502841)]});
function full(){
 const s=C.empty();
 for(const t of tasks)s.tasks[t.id]={status:"done",updatedAt:ts};
 return s;
}
test("practice briefs cover every roadmap step, all numerical topics and reused exercise links",()=>{
 const by=new Map(tasks.map(t=>[t.id,t]));
 assert.equal(tasks.filter(t=>t.practice).length,79);
 assert.ok(tasks.every(t=>t.reviewGuide&&c.skills.some(x=>x.id===t.skill)));
 assert.equal(new Set(tasks.map(t=>t.reviewGuide)).size,21);
 for(const id of [...c.audit.criticalRoute,...X.blocks.map(b=>b.taskId)]){
  const t=by.get(id);
  for(const key of ["brief","accept","transfer"])assert.ok(t.practice[key].length>=35,id+" "+key);
 }
 const peers=C.creditPeers(c);
 for(const t of tasks.filter(x=>x.linkStatus==="exact")){
  for(const other of tasks.filter(x=>x.id!==t.id&&x.url===t.url&&x.linkStatus==="exact")){
   assert.ok(t.practice&&other.practice,t.id);
   assert.equal(t.practice.accept===other.practice.accept,peers.get(t.id)===other,t.id);
  }
 }
 assert.equal(by.get("task-0045").skill,"cdc");
 assert.equal(by.get("task-0129").skill,"sequential");
 assert.equal(by.get("task-0372").skill,"pipeline");
 assert.equal(by.get("task-0345").skill,"timing");
 assert.equal(C.xpProfile(c,full()).totalXP,1550);
 assert.ok(!tasks.some(t=>t.title.includes("\\")));
 for(const asset of ["practice.js","checks.js"])for(const f of ["index.html","sw.js"])assert.ok(read(f).includes(asset));
});
test("all 36 steps remain reachable through the shared-base recommendations",()=>{
 const s=C.empty();
 for(const t of C.coreTasks(c)){
  assert.ok(C.nextTasks(c,s,"common",true).some(v=>v.id===t.id),t.id);
  s.tasks[t.id]={status:"done",updatedAt:ts};
 }
});
test("fixed cases cover all 33 calculations including signed results, timing and FIFO",()=>{
 const vectors={rtl:[24,31,11],flow:[2,1,3],cpu1:[-1962,9,42],asic1:[61,51077,19],verify:[2,3,9],
  cpu2:[1024,2,572],asic2:[531,5,9],timing:[-60,40,-90],formal:[13,0,2],trade:[300,16,9],release:[6,8,18]};
 assert.equal(X.blocks.length,11);
 for(const {id} of X.blocks){
  const a={version:1,seed:13567,answers:vectors[id]};
  assert.equal(X.score(id,a),3,id);
  for(const i of [0,1,2]){
   const answers=a.answers.slice();answers[i]++;
   assert.equal(X.score(id,{...a,answers}),2,id+i);
  }
  for(const seed of [1,1000000,...Array.from({length:250},(_,i)=>3991*(i+1))]){
   const q=X.questions(id,seed);
   assert.equal(q.length,3);
   assert.ok(q.every(x=>Number.isSafeInteger(x.value)&&x.why&&x.text&&!/undefined|NaN/.test(x.text)));
   assert.deepEqual(X.questions(id,seed),q);
  }
 }
});
test("an independent FIFO model reproduces generated trace answers for non-power-of-two depths",()=>{
 for(let i=1;i<=500;i++){
  const q=X.questions("flow",i*1931)[1];
  const [depth,start,...ops]=q.text.match(/\d+/g).map(Number);
  const fifo=Array(start).fill(1);
  assert.equal(ops.length,6);
  for(const op of ops){
   const before=fifo.length;
   if(op>=10&&before<depth)fifo.push(1);
   if(op%10&&before>0)fifo.shift();
  }
  assert.equal(q.value,fifo.length);
 }
});
test("even all checkmarks, evidence and manual ratings cannot pass controls",()=>{
 const s=full();
 for(const r of Object.values(s.tasks))Object.assign(r,{verified:true,evidenceUrl:"https://example.org",evidenceNotes:"ok"});
 for(const skill of c.skills)s.skills[skill.id]={score:4,updatedAt:ts};
 const p=C.xpProfile(c,s);
 assert.equal(p.xp,1550);assert.equal(p.rank,0);assert.equal(p.route.planRank,8);
 assert.equal(p.results.rtl.current,null);
 for(const b of X.blocks)s.checks[b.id]=pair(b.id);
 assert.equal(C.xpProfile(c,{...C.empty(),checks:s.checks}).rank,0);
});
test("two distinct perfect variants per topic unlock every grade, isolated by route",()=>{
 for(const route of ["cpu","asic"]){
  const s=full();
  for(let rank=1;rank<=8;rank++){
   const blocks=X.blocks.filter(b=>b.rank===rank&&(!b.route||b.route===route));
   assert.ok(blocks.length);
   for(const b of blocks){
    const same=attempt(b.id,13567);
    s.checks[b.id]={updatedAt:ts,attempts:[same,same]};
    assert.equal(C.xpProfile(c,s).rank,rank-1,b.id);
    s.checks[b.id]=pair(b.id);
   }
   const p=C.xpProfile(c,s);
   assert.equal(p.rank,rank);assert.equal(p.xp,1550);
   if(rank>=2)assert.equal(p.routes.find(r=>r.route!==route).rank,1);
  }
  const bad=attempt("flow",3462);bad.answers[0]++;
  s.checks.flow.attempts.push(bad);
  const p=C.xpProfile(c,s);
  assert.equal(p.rank,0);assert.equal(p.xp,1550);assert.equal(p.results.flow.first,3);
  assert.equal(p.results.flow.current,2);assert.equal(p.results.flow.streak,0);
  assert.equal(C.xpProfile(c,C.cleanState(C.pack(s))).rank,0);
 }
});
test("legacy exports load, checks merge by topic, malformed or forged scores cannot advance",()=>{
 const old=full();delete old.checks;
 const local=C.cleanState(JSON.stringify(old)),incoming=C.empty();
 assert.equal(C.xpProfile(c,local).rank,0);
 local.checks.rtl=pair("rtl");incoming.checks.flow=pair("flow");
 const {state}=C.merged(local,incoming);
 assert.equal(C.xpProfile(c,state).rank,1);
 assert.equal(C.merged(state,incoming).same,1);
 const bad=pair("flow");bad.attempts[1].answers=[-1,-1,-1];bad.passed=true;
 bad.updatedAt="2026-12-28T12:00:00Z";incoming.checks.flow=bad;
 const merged=C.merged(state,incoming).state;
 assert.equal(C.xpProfile(c,merged).rank,0);assert.ok(!("passed" in merged.checks.flow));
 for(const v of [null,{},[],{...bad,attempts:[]},{...bad,attempts:[null]},{...bad,attempts:bad.attempts.concat(bad.attempts)}]){
  assert.throws(()=>C.cleanState({...state,checks:{flow:v}}));
 }
 for(const change of [{seed:0},{seed:1.5},{seed:1000001},{answers:[0,1]},{answers:[0,0,"1"]},{version:2}]){
  const r=pair("rtl");Object.assign(r.attempts[0],change);
  assert.throws(()=>C.cleanState({...state,checks:{rtl:r}}));
 }
 assert.throws(()=>C.cleanState({...state,checks:{unexpected:pair("rtl")}}));
});
