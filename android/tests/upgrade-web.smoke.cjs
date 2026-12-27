/** Browser-based APK data migration test: reuses the previous release's synthetic origin and localStorage with updated assets.
 * This verifies packaged data/JS contracts, not actual Android package-manager execution.
 * Must use the real previous APK, not a fixture. */
const {chromium,devices}=require('playwright'), {execFileSync}=require('node:child_process'), assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 const old=path.resolve(process.argv[2]),fresh=path.resolve(process.argv[3]),ui='https://appassets.androidplatform.net/assets/';
 const unpack=apk=>{let assets=new Map();for(const k of execFileSync('unzip',['-Z1',apk],{encoding:'utf8'}).split('\n').filter(x=>x.startsWith('assets/ui/')&&!x.endsWith('/')))assets.set(k.slice(10),execFileSync('unzip',['-p',apk,k],{maxBuffer:10e6}));return assets;};
 const before=unpack(old),after=unpack(fresh);let active=before;
 const mime={html:'text/html',css:'text/css',js:'text/javascript',mjs:'text/javascript',json:'application/json',svg:'image/svg+xml',png:'image/png',woff2:'font/woff2',woff:'font/woff',ttf:'font/ttf',jpg:'image/jpeg',webp:'image/webp',txt:'text/plain'};
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--disable-dev-shm-usage']});
 let external=0,errors=[];try{
 const ctx=await browser.newContext({...devices['Pixel 7'],locale:'ru-RU',serviceWorkers:'allow'}),pg=await ctx.newPage();
 pg.on('pageerror',e=>errors.push(String(e)));
 await ctx.route('**/*',async r=>{
    const u=r.request().url().split('?')[0];if(!u.startsWith(ui)){external++;return r.abort();}
    const k=decodeURIComponent(u.slice(ui.length));if(!active.has(k))return r.fulfill({status:403,body:''});
    const headers={'content-type':(mime[k.split('.').pop()]||'application/octet-stream')+(k.endsWith('.html')?'; charset=utf-8':'')};
    if(k==='index.html')headers['content-security-policy']="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'self'; form-action 'none'";
    return r.fulfill({status:200,headers,body:active.get(k)});
 });
 await pg.addInitScript(()=>{window.AndroidTracker={exportProgress(v){window.__qaExport=v;},pickImport(){window.__qaPicked=true;}}});
 const loaded=()=>pg.waitForFunction(()=>window.TraceCore && window.RTL_CATALOG.tasks.length>=400 && typeof window.importTrackerProgress==='function');
 await pg.goto(ui+'index.html'); await loaded();
 const oldState=await pg.evaluate(()=>{
   const c=window.RTL_CATALOG,core=window.TraceCore,s=core.empty(),updatedAt='2026-12-27T18:00:00.000Z',date='2026-12-27';
   const tid=c.tasks.find(t=>!t.done&&t.branch==='common').id, sid=c.skills[0].id, g=c.levels[0].id+'/'+c.levels[0].gates[0].id;
   s.prefs={branch:'asic',updatedAt};
   s.tasks[tid]={status:'done',notes:'До обновления: проверено',evidenceUrl:'https://example.org/proof',evidenceNotes:'Проверка FIFO ✅',verified:true,hints:'Нет',retestDue:'2027-01-03',retestedAt:updatedAt,completedAt:updatedAt,updatedAt};
   s.skills[sid]={score:3,updatedAt};s.gates[g]={url:'https://example.org/gate',note:'Доказательство',attested:true,updatedAt};
   s.sessions['migration-session']={taskId:tid,minutes:60,date,updatedAt};
   s.reviews['migration-review']={win:'Сделал задачу ✓',next:'Review',block:'Ничего',date,updatedAt};
   s.custom['custom-old-task']={id:'custom-old-task',title:'Моя задача до обновления',skill:sid,branch:'common',level:'junior',week:'1',minutes:60,url:'https://example.org/task',date,evidence:'Артефакт',notes:'Запуск',updatedAt};
   const packed=core.pack(s);localStorage.setItem(core.KEY,packed);return {packed,key:core.KEY,tid,sid,g,taskIds:c.tasks.map(t=>t.id),skillIds:c.skills.map(t=>t.id),gateIds:c.levels.flatMap(l=>l.gates.map(g=>l.id+'/'+g.id))};
 });
 active=after;await pg.reload();await loaded();
 const upgraded=await pg.evaluate(old=>{
   const c=window.RTL_CATALOG,core=window.TraceCore,raw=localStorage.getItem(core.KEY);
   const s=core.cleanState(raw),task=c.tasks.find(t=>t.id===old.tid),skill=c.skills.find(t=>t.id===old.sid);
   const ids=new Set(c.tasks.map(t=>t.id)),skills=new Set(c.skills.map(t=>t.id)),gates=new Set(c.levels.flatMap(l=>l.gates.map(g=>l.id+'/'+g.id)));
   return {packed:core.pack(s),key:core.KEY,taskStatus:task?core.status(task,s):'missing',skillExists:!!skill,gateExists:gates.has(old.g),
     taskIdsMissing:old.taskIds.filter(x=>!ids.has(x)),skillIdsMissing:old.skillIds.filter(x=>!skills.has(x)),gateIdsMissing:old.gateIds.filter(x=>!gates.has(x)),
     uiRendered:!document.querySelector('#content').textContent.includes('Загружаем маршрут'),count:c.tasks.length};
 },oldState);
 assert.equal(upgraded.key,oldState.key);assert.equal(upgraded.taskStatus,'done');assert.ok(upgraded.skillExists);assert.ok(upgraded.gateExists);assert.ok(upgraded.uiRendered);
 // New schema may add fields, but every prior stored field must survive canonicalization unchanged.
 const prev=JSON.parse(oldState.packed),next=JSON.parse(upgraded.packed);
 const match=(a,b,p='progress')=>{if(a!==null&&typeof a==='object'){assert.equal(typeof b,'object',p);for(const [k,v] of Object.entries(a))match(v,b?.[k],p+'.'+k);}else {assert.equal(b,a,p);}};
 match(prev,next);assert.equal(external,0);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({result:'PASS',test:'Same synthetic origin, previous stored record canonicalizes and remains active after updated APK reload',count:upgraded.count,oldTaskIds:oldState.taskIds.length,oldSkillIds:oldState.skillIds.length,oldGateIds:oldState.gateIds.length,missing:upgraded.taskIdsMissing.length+upgraded.skillIdsMissing.length+upgraded.gateIdsMissing.length,taskIdsMissing:upgraded.taskIdsMissing,skillIdsMissing:upgraded.skillIdsMissing,gateIdsMissing:upgraded.gateIdsMissing},null,2));
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exit(1)});
