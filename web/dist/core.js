/* TRACE · storage and evaluation core. Same portable format in web and Android. */
(function(host,make){const api=make(typeof module!=="undefined"&&module.exports?require("./checks.js"):host.TraceChecks);if(typeof module!=="undefined"&&module.exports)module.exports=api;host.TraceCore=api;})(typeof globalThis!=="undefined"?globalThis:this,function(Checks){
"use strict";
const FORMAT="rtl-journey.progress/1",KEY="rtl-journey-progress-v1",dict=()=>Object.create(null),maps=["tasks","skills","gates","sessions","reviews","custom","checks"],statuses=["todo","progress","done","review"],branches=["common","cpu","asic","reserve","extension"];
const clean=(v,n=1000)=>typeof v==="string"?v.trim().slice(0,n):"",obj=v=>v!==null&&typeof v==="object"&&!Array.isArray(v),safeKey=k=>typeof k==="string"&&k.trim()===k&&k.length>0&&k.length<=256&&!(/[\x00-\x1f]/.test(k))&&!["__proto__","prototype","constructor"].includes(k);
const iso=d=>new Date(d).toISOString(),now=()=>iso(Date.now()),day=d=>{const x=d instanceof Date?d:new Date(d??Date.now());return x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0")+"-"+String(x.getDate()).padStart(2,"0")},validDate=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+"T12:00:00Z"))&&new Date(x+"T12:00:00Z").toISOString().slice(0,10)===x,stamp=x=>typeof x==="string"&&/^\d{4}-\d\d-\d\dT/.test(x)&&Number.isFinite(Date.parse(x)),num=(v,max=1e5)=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=max,arr=x=>Array.isArray(x)?x:[],https=u=>{try{const a=new URL(typeof u==="string"?u:"");return (a.protocol==="https:"||a.protocol==="http:")&&!a.username&&!a.password?a.href:""}catch{return ""}};
function empty(){return {format:FORMAT,prefs:{branch:"cpu",updatedAt:"1970-01-01T00:00:00.000Z"},tasks:dict(),skills:dict(),gates:dict(),sessions:dict(),reviews:dict(),custom:dict(),checks:dict()}}
function normBranch(v){const x=String(v??"").toLowerCase();if(/extension|дополн/.test(x))return "extension";if(/reserve|резерв|запас|по желанию/.test(x))return "reserve";if(/asic|асик/.test(x)&&!/cpu/.test(x))return "asic";if(/cpu|цпу|процессор/.test(x)&&!/asic/.test(x))return "cpu";return "common"}
function matchesBranch(t,b){return !b||b==="all"||normBranch(t.branch)==="common"&&["cpu","asic"].includes(b)||normBranch(t.branch)===b}
function baseStatus(t){return t.review===true?"review":t.done===true?"done":"todo"}
function status(t,s){return s.tasks[t.id]?.status||baseStatus(t)}
function solved(t,s){const st=status(t,s);return st==="done"||st==="review"&&(t.done===true||!!s.tasks[t.id]?.completedAt)}
function allTasks(c,s){const ids=new Set(arr(c.tasks).map(t=>t.id));return [...arr(c.tasks),...Object.values(s.custom).filter(t=>!ids.has(t.id))]}
function knownSkills(t){return (Array.isArray(t.skill)?t.skill:[t.skill]).map(x=>String(x||"")).filter(Boolean)}
function evidence(t,s){const d=s.tasks[t.id];return !!(d&&https(d.evidenceUrl)&&clean(d.evidenceNotes,4000))}
function checked(t,s){return evidence(t,s)&&s.tasks[t.id]?.verified===true&&solved(t,s)}
function stat(c,s,b){const tasks=allTasks(c,s).filter(t=>matchesBranch(t,b)),ids=new Set(tasks.map(t=>t.id));return {total:tasks.length,done:tasks.filter(t=>solved(t,s)).length,review:tasks.filter(t=>status(t,s)==="review").length,progress:tasks.filter(t=>status(t,s)==="progress").length,verified:tasks.filter(t=>checked(t,s)).length,planned:tasks.reduce((a,t)=>a+(Number(t.minutes)||0),0),logged:Object.values(s.sessions).filter(x=>ids.has(x.taskId)).reduce((a,x)=>a+x.minutes,0)}}
function nextTasks(c,s,b,includeCore=false){const all=allTasks(c,s),by=new Map(all.map(t=>[t.id,t]));const deps=roadmapDeps(c);const pass=t=>!solved(t,s)&&prerequisites(t,deps).every(id=>by.has(id)&&solved(by.get(id),s));const extra=new Set(includeCore?coreTasks(c).map(t=>t.id):[]);const selected=all.filter(t=>(matchesBranch(t,b)||extra.has(t.id))&&pass(t));const priority=t=>status(t,s)==="progress"?0:1;return selected.map((t,i)=>({t,i})).sort((a,b)=>priority(a.t)-priority(b.t)||a.i-b.i).map(v=>v.t)}
function gateKey(l,g){return String(l.id)+"/"+String(g.id)}
function gateState(l,g,s,c){const direct=s.gates[gateKey(l,g)],proof=!!(direct&&https(direct.url)&&clean(direct.note)&&direct.attested===true);const ids=(Array.isArray(g.skill)?g.skill:[g.skill]).filter(Boolean);const min=Number(g.minimum)||0;const scoreOK=ids.length===0||min===0||ids.every(id=>typeof s.skills[id]?.score==="number"&&s.skills[id].score>=min||!s.skills[id]&&typeof arr(c.skills).find(x=>x.id===id)?.initialLevel==="number"&&arr(c.skills).find(x=>x.id===id).initialLevel>=min);const needed=arr(g.requiredTaskIds),all=needed.length?new Map(allTasks(c,s).map(t=>[t.id,t])):null;const tasksOK=needed.every(id=>all.has(id)&&solved(all.get(id),s));return {proof,scoreOK,tasksOK,met:proof&&scoreOK&&tasksOK}}
/* Educational XP is derived on every render from unique completed catalog tasks.
   Scores are recomputed from submitted answers. Self-ratings cannot satisfy a control. */
const XP_BANDS=["intern","junior","middle","senior","lead"];
const XP_WEIGHTS={easy:2,medium:3,hard:5,expert:8,"практика":4,"практикум":4};
const XP_RANKS=[
 {label:"Подготовка",req:[]},
 {label:"Стажёр",req:[["intern",70],["core",75]]},
 {label:"Junior",req:[["intern",90],["core",90],["junior",25]]},
 {label:"Junior+",req:[["junior",50]]},
 {label:"Middle",req:[["junior",85],["middle",35]]},
 {label:"Middle+",req:[["middle",75]]},
 {label:"Senior",req:[["middle",90],["senior",100]]},
 {label:"Senior+",req:[["middle",95],["lead",50]]},
 {label:"Tech Lead",req:[["lead",100]]}
];
function taskXP(t){return XP_WEIGHTS[String(t?.difficulty||"").trim().toLowerCase()]??3}
function xpBand(t){const b=t.recommendedLevel||t.level;return XP_BANDS.includes(b)?b:"intern"}
function rankLabel(i){return XP_RANKS[i]?.label||XP_RANKS[0].label}
function xpScope(t,route){const b=normBranch(t.branch),p=t.trackPriority;return ((b==="common"||b===route)&&p!=="optional")||(b==="reserve"&&p==="core")||(b==="extension"&&["core","next","deep"].includes(p))}
// A matching URL alone is insufficient. Pair only unambiguous cross-track copies
// of one exercise with the same deliverable. Notes and history stay per card.
function creditPeers(c){
 const groups=new Map(),peers=new Map();
 for(const t of arr(c.tasks)){
  if(!["cpu","asic"].includes(t.branch)||!t.title||!t.evidence||!https(t.url))continue;
  const key=JSON.stringify([t.title,t.skill,t.difficulty,t.url,t.evidence,xpBand(t)]);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(t);
 }
 for(const pair of groups.values()){
  if(pair.length!==2||pair[0].branch===pair[1].branch)continue;
  const [a,b]=pair;
  peers.set(a.id,b);peers.set(b.id,a);
 }
 return peers;
}
function roadmapDeps(c){
 const deps=new Map();
 for(const stage of arr(c.audit?.roadmap?.stages)){
  for(const step of arr(stage.steps))deps.set(step.taskId,arr(step.dependsOnTaskIds));
 }
 return deps;
}
function prerequisites(t,deps){return [...new Set([...arr(t.prerequisites),...(deps.get(t.id)||[])])]}
function coreTasks(c){
 const by=new Map(arr(c.tasks).map(t=>[t.id,t]));
 const ids=new Set(arr(c.audit?.criticalRoute).map(t=>typeof t==="string"?t:t?.id));
 return [...ids].map(id=>by.get(id)).filter(Boolean);
}
function tally(id,tasks,s,byCount=false){
 const result={id,xp:0,max:0,done:0,total:tasks.length,checked:0};
 for(const t of tasks){
  const w=byCount?1:taskXP(t);
  result.max+=w;
  if(solved(t,s)){result.done++;result.xp+=w;if(checked(t,s))result.checked++}
 }
 return result;
}
function learningRoute(s,route,unique,core,stages,peers,results){
 const scope=unique.filter(t=>xpScope(t,route)),bands=dict(),specialty=dict();
 for(const id of XP_BANDS){
  const tasks=scope.filter(t=>xpBand(t)===id);
  bands[id]=tally(id,tasks,s);
  if(id==="junior"||id==="middle"){
   specialty[id]=tally(id,tasks.filter(t=>normBranch(t.branch)===route&&!peers.has(t.id)),s);
  }
 }
 function requirement(bucket,percent,kind){
  const target=Math.ceil(bucket.max*percent/100);
  return {id:bucket.id,kind,percent,earned:bucket.xp,target,maximum:bucket.max,
   met:target>0&&bucket.xp>=target,progress:target?Math.min(1,bucket.xp/target):0};
 }
 // Subsets are independent floors. They never add a second XP award.
 const reqs=v=>v.req.flatMap(([id,n])=>{
  if(id==="core"){
   const parts=stages.map(b=>requirement(b,n,"stage"));
   return parts.length?parts:[requirement(core,n,"core")];
  }
  const result=[requirement(bands[id],n,"band")];
  if(specialty[id])result.push(requirement(specialty[id],n,"specialty"));
  return result;
 });
 const ladder=XP_RANKS.map((v,rank)=>({label:v.label,rank,requirements:reqs(v)}));
 let passed=true,rank=0,planRank=0,planPassed=true;
 const blocks=Object.values(results).filter(b=>!b.route||b.route===route);
 for(const step of ladder){
  step.controls=blocks.filter(b=>b.rank===step.rank);
  planPassed=planPassed&&step.requirements.every(q=>q.met);
  if(planPassed)planRank=step.rank;
  passed=passed&&planPassed&&step.controls.every(b=>b.passed);
  step.earned=passed;
  if(passed)rank=step.rank;
 }
 const next=ladder[rank+1],requirements=next?.requirements||[];
 // Treat stages as one count-based goal. No surplus from one stage
 // can compensate for another. Missing thresholds never count as a pass.
 const parts=requirements.filter(q=>q.kind==="stage");
 const ratios=requirements.filter(q=>q.kind!=="stage").map(q=>q.progress);
 if(parts.length){
  const needed=parts.reduce((sum,q)=>sum+q.target,0);
  const credited=parts.reduce((sum,q)=>sum+Math.min(q.earned,q.target),0);
  ratios.push(parts.every(q=>q.target>0)?credited/needed:0);
 }
 const controls=next?.controls||[];
 const practice=next?Math.min(...ratios):1;
 const progress=controls.length?Math.min(practice,...controls.map(b=>b.streak/2)):practice;
 return {route,bands,specialty,core,stages,rank,controls,practice,planRank,planLabel:rankLabel(planRank),label:rankLabel(rank),nextLabel:next?.label||null,requirements,progress,ladder};
}
function xpProfile(c,s){return buildProfile(c,s,Checks.results(s))}
// A separate comparison for workload alone, never used to award a grade.
function planProfile(c,s){return buildProfile(c,s,{})}
function buildProfile(c,s,results){
 const unique=[...new Map(arr(c.tasks).map(t=>[t.id,t])).values()],ids=new Set(unique.map(t=>t.id));
 const peers=creditPeers(c),skills=dict(),seen=new Set();
 for(const k of arr(c.skills))skills[k.id]={id:k.id,xp:0,max:0,done:0,total:0,checkedXP:0};
 let xp=0,totalXP=0,done=0,customXP=0,checkedXP=0;
 for(const t of unique){
  const w=taskXP(t),yes=solved(t,s),keys=[...new Set(knownSkills(t))].filter(k=>Object.hasOwn(skills,k));
  if(yes)done++;
  for(const k of keys){skills[k].total++;if(yes)skills[k].done++}
  const peer=peers.get(t.id);
  if(peer&&seen.has(peer.id))continue;
  seen.add(t.id);
  const earned=yes||!!(peer&&solved(peer,s)),verified=checked(t,s)||!!(peer&&checked(peer,s));
  totalXP+=w;
  if(earned)xp+=w;
  if(verified)checkedXP+=w;
  for(const k of keys){
   const a=skills[k],part=w/keys.length;
   a.max+=part;if(earned)a.xp+=part;if(verified)a.checkedXP+=part;
  }
 }
 for(const t of Object.values(s.custom)){
  if(!ids.has(t.id)&&solved(t,s)){const w=taskXP(t);xp+=w;customXP+=w;done++}
 }
 const short=coreTasks(c),core=tally("core",short,s,true);
 const plan=arr(c.audit?.roadmap?.stages);
 const stepIds=plan.flatMap(stage=>arr(stage.steps).map(z=>z.taskId));
 const covered=new Set(stepIds);
 const complete=short.length===stepIds.length&&short.every(t=>covered.has(t.id));
 const stages=(complete?plan:[]).map((stage,i)=>{
  const members=new Set(arr(stage.steps).map(z=>z.taskId));
  return {...tally(i+1,short.filter(t=>members.has(t.id)),s,true),title:stage.title};
 });
 const routes=["cpu","asic"].map(b=>learningRoute(s,b,unique,core,stages,peers,results));
 const best=routes.slice().sort((a,b)=>b.rank-a.rank||b.progress-a.progress||b.practice-a.practice||b.planRank-a.planRank||b.bands.intern.xp-a.bands.intern.xp)[0];
 return {xp,done,totalXP,customXP,checkedXP,skills,results,route:best,routes,grade:best.label,nextLabel:best.nextLabel,rank:best.rank};
}
function routeAudit(c,s){
 const tasks=arr(c.tasks),short=coreTasks(c),profile=xpProfile(c,s);
 const exact=tasks.filter(t=>t.linkStatus==="exact"&&https(t.url));
 const urls=new Map();
 for(const t of exact)urls.set(t.url,(urls.get(t.url)||0)+1);
 const by=new Map(tasks.map(t=>[t.id,t])),deps=roadmapDeps(c);
 const missing=t=>prerequisites(t,deps).filter(id=>!by.has(id)||!solved(by.get(id),s));
 const ready=short.filter(t=>!solved(t,s)&&!missing(t).length);
 return {profile,core:profile.route.core,stages:profile.route.stages,
  next:ready.find(t=>status(t,s)==="progress")||ready[0],
  outOfOrder:short.filter(t=>solved(t,s)&&missing(t).length),
  minutes:short.reduce((sum,t)=>sum+(Number(t.minutes)||0),0),
  sharedPairs:creditPeers(c).size/2,
  links:{exact:exact.length,distinct:urls.size,shared:[...urls.values()].filter(n=>n>1).length,
   page:exact.filter(t=>t.verification==="primary_page_title_verified").length,
   index:exact.filter(t=>t.verification==="publisher_index_and_task_brief_only").length,
   repo:exact.filter(t=>String(t.verification).startsWith("publisher_git_tree:")).length,
   unverified:tasks.filter(t=>t.linkStatus==="unverified").length,
   general:tasks.filter(t=>t.linkStatus==="general").length}};
}

function activityDays(s){const out=new Set();for(const x of Object.values(s.sessions))if(validDate(x.date)&&x.minutes>0)out.add(x.date);for(const x of Object.values(s.reviews))if(validDate(x.date))out.add(x.date);for(const x of Object.values(s.tasks))for(const t of [["done","review"].includes(x.status)&&x.completedAt,x.retestedAt])if(t&&stamp(t))out.add(day(new Date(t)));return out}
function streak(s,today=new Date()){const d=new Date(today.getFullYear(),today.getMonth(),today.getDate(),12),days=activityDays(s);if(!days.has(day(d)))d.setDate(d.getDate()-1);let n=0;while(days.has(day(d))){n++;d.setDate(d.getDate()-1)}return n}
function cleanState(v){if(typeof v==="string"){if(v.length>6e6||v.length>1500000&&typeof TextEncoder!=="undefined"&&new TextEncoder().encode(v).byteLength>6000000)throw Error("Файл больше 6 МБ.");try{v=JSON.parse(v)}catch{throw Error("Это не файл JSON.")}}if(!obj(v)||v.format!==FORMAT)throw Error("Нужен экспорт TRACE версии 1.");const out=empty(),bad=()=>{throw Error("Некорректные поля экспорта. Данные не изменены.")};if(!obj(v.prefs)||!["all",...branches].includes(v.prefs.branch)||!stamp(v.prefs.updatedAt))bad();out.prefs={branch:v.prefs.branch,updatedAt:iso(v.prefs.updatedAt)};let count=0;const str=(v,n,req=false)=>{if(v===undefined||v===null){if(req)bad();return ""}if(typeof v!=="string"||v.length>n||req&&!v.trim())bad();return v};const link=(v)=>{const u=str(v,2048);if(u&&!https(u))bad();return u};const id=(v)=>{if(!safeKey(v))bad();return v};const bool=(v)=>{if(v!==undefined&&typeof v!=="boolean")bad();return v===true};const date=(v)=>{if(!validDate(v))bad();return v};const dateTime=(v)=>{if(!stamp(v))bad();return iso(v)};for(const m of maps){if(m==="checks"&&v[m]===undefined)continue;if(!obj(v[m]))bad();for(const [k,r] of Object.entries(v[m])){if(++count>25000||!safeKey(k)||!obj(r))bad();const updatedAt=dateTime(r.updatedAt);let a={updatedAt};
if(m==="checks"){
 if(!Array.isArray(r.attempts)||r.attempts.length<1||r.attempts.length>3)bad();
 a.attempts=r.attempts.map(v=>{
  if(!obj(v)||!Checks.validate(k,v))bad();
  return {version:1,seed:v.seed,answers:[...v.answers]};
 });
}
if(m==="tasks"){if(!statuses.includes(r.status))bad();Object.assign(a,{status:r.status,evidenceUrl:link(r.evidenceUrl),evidenceNotes:str(r.evidenceNotes,4000),verified:bool(r.verified),notes:str(r.notes,4000),hints:str(r.hints,1000),retestDue:r.retestDue?date(r.retestDue):"",retestedAt:r.retestedAt?dateTime(r.retestedAt):"",completedAt:r.completedAt?dateTime(r.completedAt):""});if(["todo","progress"].includes(a.status))a.completedAt="";if(a.verified&&(!a.evidenceUrl||!a.evidenceNotes.trim()))bad()}if(m==="skills"){if(r.score!==null&&(!Number.isInteger(r.score)||r.score<0||r.score>4))bad();a.score=r.score}if(m==="gates"){Object.assign(a,{url:link(r.url),note:str(r.note,4000),attested:bool(r.attested)});if(a.attested&&(!a.url||!a.note.trim()))bad()}if(m==="sessions"){if(!Number.isInteger(r.minutes)||r.minutes<=0||r.minutes>1440)bad();Object.assign(a,{taskId:id(r.taskId),minutes:r.minutes,date:date(r.date)})}if(m==="reviews")Object.assign(a,{date:date(r.date),win:str(r.win,3000,true),next:str(r.next,3000,true),block:str(r.block,3000)});if(m==="custom"){if(k!==r.id||!k.startsWith("custom-")||!branches.includes(r.branch)||!num(r.minutes,1440)||!Number.isInteger(r.minutes))bad();Object.assign(a,{id:k,title:str(r.title,160,true),skill:str(r.skill,256),level:str(r.level,256),branch:r.branch,week:str(r.week,60),minutes:r.minutes,url:link(r.url),date:r.date?date(r.date):"",evidence:str(r.evidence,1000),notes:str(r.notes,4000),difficulty:"",linkStatus:r.url?"exact":"none",done:false,review:false,prerequisites:[]})}out[m][k]=a}}return out}
function merged(base,incoming){const cleanBase=cleanState(base),fresh=cleanState(incoming);let added=0,changed=0,same=0;for(const m of maps){for(const [k,v] of Object.entries(fresh[m])){const prev=cleanBase[m][k];if(!prev){cleanBase[m][k]=v;added++}else if(v.updatedAt>prev.updatedAt){cleanBase[m][k]=v;changed++}else same++}}if(fresh.prefs.updatedAt>cleanBase.prefs.updatedAt)cleanBase.prefs=fresh.prefs;return {state:cleanBase,added,changed,same}}
function pack(s){const result=JSON.stringify(cleanState(s));if(result.length>6e6||result.length>1500000&&typeof TextEncoder!=="undefined"&&new TextEncoder().encode(result).byteLength>6000000)throw Error("Экспорт больше 6 МБ.");return result}
return {FORMAT,KEY,empty,cleanState,merged,pack,clean,https,validDate,day,now,arr,normBranch,matchesBranch,allTasks,statuses,status,solved,baseStatus,checked,evidence,stat,nextTasks,knownSkills,gateKey,gateState,taskXP,xpBand,xpProfile,planProfile,creditPeers,coreTasks,routeAudit,roadmapDeps,prerequisites,activityDays,streak};
});
