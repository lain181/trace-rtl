"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const C=require("../dist/core.js");
const box={window:{}},read=file=>fs.readFileSync(path.join(__dirname,"../dist",file),"utf8");
for(const file of ["catalog.js","practice.js"])vm.runInNewContext(read(file),box);
const c=JSON.parse(JSON.stringify(box.window.RTL_CATALOG)),tasks=c.tasks;
const ts="2026-12-27T12:00:00.000Z";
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
 for(const id of [...c.audit.criticalRoute]){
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
 for(const asset of ["practice.js"])for(const f of ["index.html","sw.js"])assert.ok(read(f).includes(asset));
});
test("all 36 steps remain reachable through the shared-base recommendations",()=>{
 const s=C.empty();
 for(const t of C.coreTasks(c)){
  assert.ok(C.nextTasks(c,s,"common",true).some(v=>v.id===t.id),t.id);
  s.tasks[t.id]={status:"done",updatedAt:ts};
 }
});

test("all catalogue tasks can earn Tech Lead purely by solving tasks; old assessment data is ignored",()=>{
 const s=full(),p=C.xpProfile(c,s);
 assert.equal(p.xp,1550);assert.equal(p.rank,8);
 s.checks={rtl:{attempts:[{version:1,seed:1,answers:[0,0,0]}]}};
 const clean=C.cleanState(JSON.stringify(s));
 assert.equal(Object.keys(clean.tasks).length,445);
 assert.equal(C.xpProfile(c,clean).rank,8);
 assert.equal(C.xpProfile(c,clean).xp,p.xp);
 assert.equal(C.xpProfile(c,C.empty()).rank,0);
});
