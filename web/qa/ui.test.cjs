"use strict";
/* Deterministic DOM event/state integration without a third-party DOM emulator.
   A separate human-visible browser pass checks real layout, focus, and controls. */
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path"),D=path.join(__dirname,"../dist");
function app(initial){
 const nodes={},docs={},events={},store=new Map(initial?[["rtl-journey-progress-v1",initial]]:[]),exported=[];
 function el(id){return nodes[id]??=( {innerHTML:"",value:"",id:id.slice(1),dataset:{},open:false,addEventListener(k,f){(this.events??={})[k]=f},focus(){},scrollIntoView(){},querySelector(){return null},querySelectorAll(){return []},showModal(){this.open=true},close(){this.open=false;this.events?.close?.()},classList:{add(){},remove(){}},setAttribute(){},removeAttribute(){}})}
 const document={querySelector:el,activeElement:null,title:"",addEventListener(k,f){(docs[k]??=[]).push(f)}};
 const c={document,location:{hash:"",protocol:"https:"},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},Intl,Date,JSON,URL,Map,Set,Uint8Array,TextEncoder,Math,navigator:{},crypto:{randomUUID:()=>String(Math.random()).slice(2)},setTimeout:()=>1,clearTimeout(){},FormData:class{constructor(f){this.x=f._fields}get(k){return this.x[k]??null}has(k){return k in this.x}},AndroidTracker:{exportProgress:x=>exported.push(x),pickImport(){}},addEventListener(n,f){events[n]=f},scrollTo(){}};c.window=c;
 vm.createContext(c);for(const n of ["catalog.js","practice.js","checks.js","core.js","app.js"])vm.runInContext(fs.readFileSync(path.join(D,n),"utf8"),c,{filename:n});
 function click(action,data={}){for(const f of docs.click||[])f({target:{closest(sel){return sel==="[data-action]"?{dataset:{action,...data}}:null}},preventDefault(){}})}
 function submit(id,fields,data={}){for(const f of docs.submit||[])f({target:{id,dataset:data,_fields:fields},preventDefault(){}})}
 function nav(v){c.location.hash="#"+v;events.hashchange()}
 return {c,nodes,doc:document,click,submit,nav,store,exported,main:()=>el("#content").innerHTML,modal:()=>el("#modal-content").innerHTML,state:()=>JSON.parse(store.get("rtl-journey-progress-v1"))};
}
test("paper register and all views reflect task-only progress from real catalogue",()=>{const a=app();assert.match(a.main(),/0 \/ 316/);assert.match(a.nodes["#grade-badge"].innerHTML,/0 XP/);assert.match(a.nodes["#grade-badge"].innerHTML,/Подготовка/);assert.match(a.main(),/Профиль навыков/);assert.equal([...a.main().matchAll(/class="register-mark /g)].length,316);assert.equal([...a.main().matchAll(/class="register-mark ink"/g)].length,0);assert.doesNotMatch(a.main(),/0 из 8 критериев/);a.nav("plan");assert.match(a.main(),/Поиск по задачам/);assert.match(a.main(),/data-action="tasktoggle"/);assert.match(a.main(),/<summary><span>Фильтры/);a.nav("skills");assert.match(a.main(),/Профиль навыков/);assert.match(a.main(),/Архив ручных оценок/);assert.doesNotMatch(a.main(),/data-skill=/);a.nav("journal");assert.match(a.main(),/нет записанных сессий/);a.click("grade");assert.match(a.modal(),/Твой учебный грейд/);assert.match(a.modal(),/Junior\+/);a.click("audit");assert.match(a.modal(),/Полный текст аудита/);assert.match(a.modal(),/Первоисточники/);assert.match(a.modal(),/Для повышения грейда/)});
test("task editing and actual-minute accumulation persist after a cold launch and native export",()=>{const a=app(),t=a.c.RTL_CATALOG.tasks.find(t=>t.branch==="common"&&!t.done&&!t.review);a.click("task",{id:t.id});assert.match(a.modal(),/Статус задачи/);const dat="2026-01-03";a.submit("task-form",{status:"done",minutes:"13",date:dat,verified:"on",evidenceUrl:"https://example.test/commit",evidenceNotes:"Test passed",notes:"Triage"},{id:t.id});let s=a.state();assert.equal(s.tasks[t.id].verified,true);assert.equal(Object.values(s.sessions)[0].minutes,13);assert.match(a.main(),/1 \/ 316/);const b=app(a.store.get("rtl-journey-progress-v1"));assert.equal(Object.values(b.state().sessions)[0].minutes,13);b.click("export");assert.equal(b.exported.length,1);assert.equal(JSON.parse(b.exported[0]).tasks[t.id].notes,"Triage");const fresh=app();assert.equal(fresh.c.importTrackerProgress(b.exported[0]),true);assert.match(fresh.modal(),/Объединить прогресс/);assert.equal(fresh.store.size,0);fresh.click("close");assert.equal(fresh.store.size,0);fresh.c.importTrackerProgress(b.exported[0]);fresh.click("confirmimport");assert.equal(Object.values(fresh.state().sessions).length,1);fresh.c.importTrackerProgress(b.exported[0]);fresh.click("confirmimport");assert.equal(Object.values(fresh.state().sessions).length,1)});
test("typed content remains inert, proof is not saved without evidence, bad import leaves state untouched",()=>{const a=app();const t=a.c.RTL_CATALOG.tasks[0];a.click("task",{id:t.id});a.submit("task-form",{status:"done",verified:"on",date:"2026-01-03"},{id:t.id});assert.equal(a.store.size,0);assert.match(a.nodes["#form-error"].textContent,/ссылку/);a.submit("custom-form",{title:'<b>test</b>',evidence:'<b>probe</b>',minutes:"15",week:"01",branch:"common",skill:"logic",url:"https://example.test/task"});assert.match(a.modal(),/&lt;b&gt;test&lt;\/b&gt;/);assert.doesNotMatch(a.modal(),/<b>test<\/b>/);const before=a.store.get("rtl-journey-progress-v1");assert.equal(a.c.importTrackerProgress('{"no":"bad"}'),false);assert.equal(a.store.get("rtl-journey-progress-v1"),before)});

test("quick task toggle awards the correct XP per skill, undo subtracts it, grade survives every tab and reload",()=>{const a=app(),t=a.c.RTL_CATALOG.tasks.find(t=>t.branch==="common"&&!t.done&&!t.review),core=a.c.TraceCore,w=core.taskXP(t);a.nav("plan");a.click("tasktoggle",{id:t.id});assert.match(a.nodes["#grade-badge"].innerHTML,new RegExp((0+w)+" XP"));assert.equal(core.xpProfile(a.c.RTL_CATALOG,a.state()).skills[t.skill].xp,core.xpProfile(a.c.RTL_CATALOG,core.empty()).skills[t.skill].xp+w);assert.equal(a.state().tasks[t.id].status,"done");a.nav("journal");assert.match(a.nodes["#grade-badge"].innerHTML,new RegExp((0+w)+" XP"));const b=app(a.store.get(core.KEY));assert.match(b.nodes["#grade-badge"].innerHTML,new RegExp((0+w)+" XP"));b.click("tasktoggle",{id:t.id});assert.equal(b.state().tasks[t.id].status,"todo");assert.equal(b.state().tasks[t.id].completedAt,"");assert.match(b.nodes["#grade-badge"].innerHTML,/0 XP/);b.click("tasktoggle",{id:t.id});assert.match(b.nodes["#grade-badge"].innerHTML,new RegExp((0+w)+" XP"))});

test("live route audit separates checkmarks from evidence and exposes the next available task",()=>{
 const a=app(),id="task-0005";
 a.click("tasktoggle",{id});a.click("audit");
 assert.match(a.modal(),/1 \/ 36/);assert.match(a.modal(),/0 \/ 1</);
 assert.match(a.modal(),/data-id="task-0006"/);assert.match(a.modal(),/34 ч 35 мин/);
 assert.doesNotMatch(a.modal(),/Исторический аудит оценивал|\/10</);
 a.click("close");a.click("task",{id});
 a.submit("task-form",{status:"done",verified:"on",evidenceUrl:"https://example.test/1",evidenceNotes:"reset tested"},{id});
 a.click("audit");assert.match(a.modal(),/1 \/ 1</);
 a.click("grade");assert.match(a.modal(),/Этап 3 · 75%/);assert.match(a.modal(),/1 \/ 9/);
});
test("form reversal and a later unsolved review cannot restore stale XP or activity",()=>{
 for(const status of ["todo","progress"]){
  const a=app(),id="task-0005";
  for(const next of ["done","review",status,"review"]){
   a.click("task",{id});a.submit("task-form",{status:next},{id});
   if(next==="review"&&a.state().tasks[id].completedAt)assert.match(a.nodes["#grade-badge"].innerHTML,/2 XP/);
  }
  assert.equal(a.state().tasks[id].completedAt,"");
  assert.equal(a.c.TraceCore.activityDays(a.state()).size,0);
  assert.match(a.nodes["#grade-badge"].innerHTML,/0 XP/);
 }
});
test("re-mark after quick undo survives same-millisecond writes",()=>{
 const a=app(),id="task-0005";
 a.c.Date=class extends Date{static now(){return 1798372800000}};
 a.click("quickdone",{id});a.click("quickundo");a.click("tasktoggle",{id});
 assert.equal(a.state().tasks[id].status,"done");
});
test("global skill drill-down uses exact IDs without changing branch or including personal tasks",()=>{
 const a=app();a.click("skilltasks",{key:"leadership"});a.nav("plan");
 assert.match(a.main(),/2 задач </);assert.match(a.main(),/task-0425/);assert.match(a.main(),/task-0427/);
 a.click("resetfilter");assert.match(a.main(),/316 задач </);assert.equal(a.store.size,0);
});
test("radar switches to checked XP independently from grade, bonus and completion",()=>{
 const a=app();a.click("tasktoggle",{id:"task-0005"});
 const label=()=>a.main().match(/<svg class="radar-figure"|aria-label="(?:Решённые задачи|Самопроверка) по навыкам: [^"]+"/)?.[0];
 assert.match(label(),/ 2 из /);a.click("radarmode",{key:"proof"});
 assert.match(label(),/Самопроверка/);assert.doesNotMatch(label(),/ 2 из /);
 assert.match(a.nodes["#grade-badge"].innerHTML,/2 XP/);
 a.click("radarmode",{key:"solved"});assert.match(label(),/ 2 из /);
});
test("paired CPU/ASIC copies show the true marginal award and keep separate marks",()=>{
 const a=app();
 a.click("tasktoggle",{id:"task-0293"});a.click("task",{id:"task-0294"});
 assert.match(a.modal(),/Решено · \+0 XP/);
 a.click("tasktoggle",{id:"task-0294"});
 assert.match(a.nodes["#grade-badge"].innerHTML,/2 XP/);
 a.click("tasktoggle",{id:"task-0293"});assert.match(a.nodes["#grade-badge"].innerHTML,/2 XP/);
 a.click("tasktoggle",{id:"task-0294"});assert.match(a.nodes["#grade-badge"].innerHTML,/0 XP/);
});

test("assessment keeps the first result and last two attempts through reload and export",()=>{
 const a=app(),X=a.c.TraceChecks;
 function open(){
  a.click("case",{key:"rtl"});
  return Number(a.modal().match(/Вариант (\d+)/)[1]);
 }
 const first=open();a.click("close");assert.equal(open(),first);
 a.submit("case-form",{answer0:"1",answer1:"",answer2:"0"});
 assert.equal(a.store.size,0);
 assert.match(a.nodes["#form-error"].textContent,/целых/);
 for(let i=0;i<4;i++){
  const seed=i===0?first:open(),answers=X.questions("rtl",seed).map(q=>q.value);
  if(i<2)answers[1]++;
  a.submit("case-form",Object.fromEntries(answers.map((value,j)=>["answer"+j,String(value)])));
  assert.match(a.modal(),i<2?/2 из 3/:/3 из 3/);
 }
 assert.equal(a.state().checks.rtl.attempts.length,3);
 assert.equal(X.results(a.state()).rtl.first,2);
 assert.equal(X.results(a.state()).rtl.streak,2);
 assert.match(a.nodes["#grade-badge"].innerHTML,/0 XP/);
 const b=app(a.store.get(a.c.TraceCore.KEY));
 b.click("controls");assert.match(b.modal(),/Зачёт · 3\/3 · первая 2\/3/);
 b.click("export");const fresh=app();
 assert.equal(fresh.c.importTrackerProgress(b.exported[0]),true);
 assert.equal(fresh.store.size,0);
 fresh.click("confirmimport");assert.equal(X.results(fresh.state()).rtl.passed,true);
 const invalid=JSON.parse(b.exported[0]);invalid.checks.rtl.attempts[0].answers=["2",0,0];
 assert.equal(fresh.c.importTrackerProgress(JSON.stringify(invalid)),false);
 assert.equal(X.results(fresh.state()).rtl.passed,true);
});
test("custom briefs appear before original resources and are accessible from the control",()=>{
 const a=app();
 a.click("case",{key:"cpu1"});assert.match(a.modal(),/task-0327/);
 a.click("task",{id:"task-0327"});
 assert.match(a.modal(),/Критерий приёмки/);
 assert.match(a.modal(),/Вариант для самостоятельного решения/);
 assert.ok(a.modal().indexOf("Практика TRACE")<a.modal().indexOf("Исходное задание"));
 assert.match(a.modal(),/data-action="case" data-key="cpu1"/);
});
