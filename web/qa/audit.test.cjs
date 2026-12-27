"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const C=require("../dist/core.js");
const box={window:{}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../dist/catalog.js"),"utf8"),box);
const c=JSON.parse(JSON.stringify(box.window.RTL_CATALOG)),tasks=c.tasks;
const byId=new Map(tasks.map(t=>[t.id,t])),short=C.coreTasks(c);
const stages=c.audit.roadmap.stages.map(b=>b.steps.map(z=>byId.get(z.taskId)));
const record={status:"done",updatedAt:"2026-12-27T09:00:00Z"};
const mark=(s,ts)=>{for(const t of ts)s.tasks[t.id]={...record};return s};
// Isolate the workload rubric. checks.test.cjs exercises the combined grade.
const profile=s=>C.planProfile(c,s);
const common=()=>mark(C.empty(),tasks.filter(t=>!["asic","cpu"].includes(t.branch)));

test("short path partitions all 36 IDs and combined prerequisites are acyclic",()=>{
 assert.equal(short.length,36);
 assert.deepEqual(stages.flat().map(t=>t.id),c.audit.criticalRoute);
 const deps=C.roadmapDeps(c),stack=new Set(),visited=new Set();
 function visit(t){
  if(visited.has(t.id))return;
  assert.ok(!stack.has(t.id),t.id);stack.add(t.id);
  for(const key of C.prerequisites(t,deps)){assert.ok(byId.has(key),key);visit(byId.get(key))}
  visited.add(t.id);stack.delete(t.id);
 }
 tasks.forEach(visit);
 const d=C.routeAudit(c,C.empty());
 assert.equal(d.minutes,2075);
 assert.deepEqual(d.links,{exact:272,distinct:258,shared:12,page:224,index:41,repo:7,unverified:63,general:110});
 assert.equal(d.next.id,"task-0005");
 assert.equal(d.sharedPairs,4);
});
test("27 early tasks cannot bypass the closing stage even with all other intern XP",()=>{
 const s=mark(C.empty(),tasks.filter(t=>!stages[2].includes(t)));
 const p=profile(s);
 assert.equal(p.route.core.done,27);
 assert.ok(p.route.bands.intern.xp>=195);
 assert.equal(p.rank,0);
 assert.deepEqual(p.route.requirements.map(q=>q.target),[195,9,12,7]);
 assert.equal(p.route.progress,21/28);
 mark(s,stages[2].slice(0,7));
 assert.equal(profile(s).rank,1);
 assert.deepEqual(profile(s).route.requirements.filter(q=>q.kind==="stage").map(q=>q.target),[11,14,9]);
});
test("Junior requires branch-specific work even after completing all shared material",()=>{
 const s=common(),p=profile(s);
 assert.equal(p.grade,"Стажёр");
 assert.deepEqual(p.routes.map(r=>r.requirements.filter(q=>!q.met).map(q=>[q.kind,q.target])),[[["specialty",31]],[["specialty",26]]]);
 for(const [route,n] of [["cpu",31],["asic",26]]){
  const copy=common(),r=()=>profile(copy).routes.find(v=>v.route===route);
  const items=tasks.filter(t=>t.branch===route&&C.xpBand(t)==="junior"&&!C.creditPeers(c).has(t.id));
  const sums=new Map([[0,[]]]);
  for(const t of items)for(const [k,v] of [...sums])if(k+C.taskXP(t)<=n)sums.set(k+C.taskXP(t),[...v,t]);
  for(const amount of [n-1,n]){
   copy.tasks=common().tasks;mark(copy,sums.get(amount));
   assert.equal(r().rank,amount===n?2:1);
  }
  assert.equal(profile(copy).route.route,route);
  copy.prefs.branch=route==="cpu"?"asic":"cpu";
  assert.equal(profile(copy).route.route,route);
 }
});
test("Middle cannot be earned with only common Middle work, and the final thresholds are cumulative",()=>{
 for(const route of ["cpu","asic"]){
  const items=tasks.filter(t=>t.branch===route),s=mark(common(),items.filter(t=>C.xpBand(t)==="junior"));
  assert.equal(profile(s).rank,3);
  assert.deepEqual(profile(s).route.requirements.filter(q=>!q.met).map(q=>[q.id,q.kind]),[["middle","specialty"]]);
  mark(s,items);assert.equal(profile(s).grade,"Tech Lead");
  const lead=tasks.filter(t=>C.xpBand(t)==="lead");
  delete s.tasks[lead[0].id];assert.equal(profile(s).grade,"Senior+");
  delete s.tasks[lead[1].id];assert.equal(profile(s).grade,"Senior");
  delete s.tasks[tasks.find(t=>C.xpBand(t)==="senior"&&t.trackPriority==="deep").id];
  assert.equal(profile(s).grade,"Middle+");
 }
});
test("shared exercises contribute once to global and checked XP, not just by URL or title",()=>{
 const s=C.empty(),peers=C.creditPeers(c);
 assert.equal(peers.size,8);
 assert.equal(peers.get("task-0293").id,"task-0294");
 assert.ok(!peers.has("task-0301")); // Same title, different deliverable.
 mark(s,tasks.slice(292,300));
 assert.equal(profile(s).xp,10);
 assert.equal(profile(s).checkedXP,0);
 for(const d of Object.values(s.tasks))Object.assign(d,{verified:true,evidenceUrl:"https://example.org/demo",evidenceNotes:"Тест прошёл"});
 const p=profile(C.cleanState(C.pack(s)));
 assert.equal(p.checkedXP,10);assert.equal(p.skills.embedded.checkedXP,10);
 assert.equal(p.skills.embedded.done,8);
 delete s.tasks["task-0293"];assert.equal(profile(s).xp,10);
 delete s.tasks["task-0294"];assert.equal(profile(s).xp,8);
 mark(s,tasks.slice(300,302));assert.equal(profile(s).xp,14);
});
test("skill totals reconcile with the catalogue, never with custom bonuses or manual scores",()=>{
 const s=mark(C.empty(),tasks);
 s.custom["custom-x"]={id:"custom-x",skill:"logic",branch:"common"};
 s.tasks["custom-x"]=record;s.skills.logic={score:0};
 const p=profile(s);
 assert.equal(p.totalXP,1550);assert.equal(p.xp,1553);assert.equal(p.customXP,3);
 assert.equal(p.done,446);assert.equal(p.checkedXP,0);
 assert.equal(Object.values(p.skills).reduce((n,x)=>n+x.xp,0),1550);
 assert.equal(p.rank,8);assert.equal(p.nextLabel,null);assert.equal(p.route.progress,1);
 assert.equal(C.routeAudit(c,s).next,undefined);
});
test("out of order marks stay visible and reserve prerequisites remain reachable",()=>{
 const s=C.empty(),second=short[1],reserve=byId.get("task-0401");
 assert.ok(!C.nextTasks(c,s,"cpu",true).includes(second));
 assert.ok(!C.nextTasks(c,s,"cpu").includes(reserve));
 assert.ok(C.nextTasks(c,s,"cpu",true).includes(reserve));
 mark(s,[second]);
 assert.deepEqual(C.routeAudit(c,s).outOfOrder,[second]);
 assert.equal(profile(s).xp,C.taskXP(second));
 mark(s,[short[0]]);assert.deepEqual(C.routeAudit(c,s).outOfOrder,[]);
 s.tasks[short[0].id]={...record,status:"review"};
 assert.ok(C.nextTasks(c,s,"cpu").includes(short[0]));
});
test("multi-skill credit is split, and malformed duplicate route references cannot inflate totals",()=>{
 const a={...tasks[0],skill:["sv","sv","logic"]};
 const data={tasks:[a,a],skills:c.skills,audit:{criticalRoute:[a.id,a.id,"absent"]}};
 const p=C.planProfile(data,mark(C.empty(),[a]));
 assert.equal(p.route.core.total,1);assert.equal(p.xp,3);
 assert.equal(p.skills.sv.xp,1.5);assert.equal(p.skills.logic.xp,1.5);
 assert.equal(p.rank,1);
});

test("each of the nine ranks is reachable on both paths and additional work never demotes",()=>{
 for(const route of ["cpu","asic"]){
  const s=C.empty(),seen=new Set([0]);
  const candidates=tasks.filter(t=>!["cpu","asic"].includes(t.branch)||t.branch===route);
  const levels=["intern","junior","middle","senior","lead"];
  const order=t=>levels.indexOf(C.xpBand(t))*10+(t.branch===route?1:0);
  candidates.sort((a,b)=>order(a)-order(b));
  let prev=profile(s);
  // A small stride keeps the test fast while checking each advanced task separately.
  for(let i=0;i<candidates.length;){
   const count=order(candidates[i])<30?Math.min(5,candidates.length-i):1;
   mark(s,candidates.slice(i,i+count));i+=count;
   const p=profile(s);
   assert.ok(p.xp>=prev.xp&&p.rank>=prev.rank);
   if(p.rank===prev.rank)assert.ok(p.route.progress>=prev.route.progress);
   seen.add(p.rank);prev=p;
  }
  assert.deepEqual([...seen],[0,1,2,3,4,5,6,7,8]);
 }
});
test("old reopened records cannot create a false completion day after import",()=>{
 const s=C.empty();
 s.tasks[short[0].id]={...record,status:"progress",completedAt:record.updatedAt,notes:"Keep me"};
 const clean=C.cleanState(JSON.stringify(s)),d=clean.tasks[short[0].id];
 assert.equal(d.completedAt,"");assert.equal(d.notes,"Keep me");
 assert.equal(C.activityDays(clean).size,0);
 d.status="review";assert.equal(profile(clean).xp,0);
});
