/** Companion QA only: load the APK's actual exact dashboard files on Android-sized desktop Chromium.
 * No external network; native system picker is mocked here. The Android instrumentation test is separate.
 * Requires Node + Playwright/Chromium + unzip, not required to build or run the tracker. */
const {chromium,devices}=require('playwright'), {execFileSync}=require('node:child_process'), assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 const apk=path.resolve(process.argv[2]||'android/release/TRACE-RTL-Android.apk'), ui='https://appassets.androidplatform.net/assets/';
 const bytes=n=>execFileSync('unzip',['-p',apk,'assets/ui/'+n],{maxBuffer:10e6}), assets=new Set(execFileSync('unzip',['-Z1',apk],{encoding:'utf8'}).split('\n').filter(x=>x.startsWith('assets/ui/')).map(x=>x.slice(10)));
 const mime={html:'text/html',css:'text/css',js:'text/javascript',json:'application/json',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',webp:'image/webp',woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',otf:'font/otf',txt:'text/plain'};
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--disable-dev-shm-usage']});
 let external=0,errors=[],fontRequests=new Set();try{
 const ctx=await browser.newContext({...devices['Pixel 7'],locale:'ru-RU',serviceWorkers:'allow'}),pg=await ctx.newPage();
 pg.on('pageerror',e=>errors.push(String(e)));
 await ctx.route('**/*',async r=>{const u=r.request().url().split('?')[0];if(!u.startsWith(ui)){external++;return r.abort();}
 const k=u.slice(ui.length);if(!assets.has(k))return r.fulfill({status:403,body:''});if(/\.woff2?$/.test(k))fontRequests.add(k);
 const headers={'content-type':(mime[k.split('.').pop()]||'application/octet-stream')+(k.endsWith('.html')?'; charset=utf-8':'')};
 if(k==='index.html')headers['content-security-policy']="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'self'; form-action 'none'";
 await r.fulfill({status:200,headers,body:bytes(k)});});
 await pg.addInitScript(()=>{window.AndroidTracker={exportProgress(v){window.__qaExport=v;},pickImport(){window.__qaPicked=true;}}});
 await pg.goto(ui+'index.html'); await pg.waitForFunction(()=>window.TraceCore && window.RTL_CATALOG.tasks.length>=400 && document.querySelectorAll('#nav a').length>0);
 const rendered=await pg.locator('#content').innerText();assert.ok(!rendered.includes('Загружаем маршрут'));

 if(process.env.TRACE_REQUIRE_FONTS==='1'){
   const fonts=[...assets].filter(n=>/\.woff2?$/.test(n));
   assert.ok(fonts.length>=3,'font assets absent');
   const actual=await pg.evaluate(async()=>{
      await document.fonts.ready;
      const declarations=[...document.fonts];
      // Request each declared face with a Russian sample, so even display faces
      // not visible on the first screen must decode from this local origin.
      for(const f of declarations){await f.load();await document.fonts.load(f.style+' '+f.weight.split(' ')[0]+' 24px '+f.family,'Проверка — 103 XP');}
      await document.fonts.ready;
      return [...document.fonts].map(f=>({family:f.family,weight:f.weight,status:f.status}));
   });
   assert.ok(actual.some(f=>/manrope|trace sans/i.test(f.family)&&f.status==='loaded'),'local Manrope did not decode');
   assert.ok(actual.some(f=>/cormorant|trace serif/i.test(f.family)&&f.status==='loaded'),'local Cormorant did not decode');
   assert.ok(actual.every(f=>f.status!=='error'),'local font decode error '+JSON.stringify(actual));
   assert.ok(fonts.every(name=>fontRequests.has(name)),'at least one declared WOFF is never fetched: '+fonts.filter(name=>!fontRequests.has(name)).join(', '));
   console.log('Offline WOFF faces: '+JSON.stringify(actual));
 }
 if(process.env.TRACE_REQUIRE_GRADE==='1'){
   const badge=pg.locator('#grade-badge > button');await badge.waitFor({state:'visible'});
   const expected=(await badge.innerText()).replace(/\s+/g,' ').trim();assert.ok(expected.length>0,'empty grade badge');
   const xp=await pg.evaluate(()=>window.TraceCore.xpProfile(window.RTL_CATALOG,window.TraceCore.empty()));
   assert.ok(expected.includes(xp.grade)&&expected.includes(String(xp.xp)),'initial grade/XP not shown: '+expected);

   const destinations=await pg.locator('#mobilenav a').evaluateAll(a=>a.map(x=>x.getAttribute('href')).filter(x=>x&&x.startsWith('#')));
   assert.ok(destinations.length>=4,'mobile navigation missing');
   for(const href of destinations){
      await pg.locator('#mobilenav a[href="'+href+'"]').click();await pg.waitForFunction(h=>location.hash===h,href);
      // Rendering replaces the button on hashchange. Read its layout and text atomically
      // after the new active item is mounted, to avoid a detached element race.
      await pg.waitForFunction(h=>document.querySelector('#mobilenav a[href="'+h+'"][aria-current="page"]')&&document.querySelector('#grade-badge > button'),href);
      const b=await pg.evaluate(()=>{const el=document.querySelector('#grade-badge > button'),r=el.getBoundingClientRect();return {x:r.x,w:r.width,h:r.height,vw:innerWidth,text:el.innerText.replace(/\s+/g,' ').trim()}});
      assert.ok(b.w>0&&b.h>0&&b.x>=0&&b.x+b.w<=b.vw+1,'grade outside the screen: '+href);
      assert.equal(b.text,expected,'grade changes by view '+href);
   }
   await pg.locator('#mobilenav a[href="#overview"]').click();
   await pg.waitForFunction(()=>location.hash==='#overview');
   console.log('Grade/XP badge remains visible, in bounds and consistent in all '+destinations.length+' mobile navigation views.');
   if(process.env.TRACE_REQUIRE_FONTS==='1'){
      // Exact APK assets, not merely the working web directory: check the smallest
      // phone widths after each font finishes loading and after actual navigation.
      const orig=pg.viewportSize();
      for(const width of [320,360,390]){
         await pg.setViewportSize({width,height:780});
         for(const href of destinations){
            await pg.locator('#mobilenav a[href="'+href+'"]').click();
            await pg.waitForFunction(h=>document.querySelector('#mobilenav a[href="'+h+'"][aria-current="page"]')&&document.querySelector('#grade-badge > button'),href);
            const result=await pg.evaluate(async()=>{await document.fonts.ready;const el=document.querySelector('#grade-badge > button'),r=el.getBoundingClientRect();return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,badgeRight:r.right,badgeLeft:r.left,badgeWidth:r.width,navWidth:document.getElementById('mobilenav').getBoundingClientRect().width}});
            assert.ok(result.width<=width+2&&result.scrollWidth<=width+2,'horizontal overflow '+width+'px '+href+': '+JSON.stringify(result));
            assert.ok(result.badgeWidth>0&&result.badgeLeft>=-1&&result.badgeRight<=width+2,'grade clipped '+width+'px '+href);
            assert.ok(result.navWidth>0,'mobile navigation hidden '+width+'px '+href);
            if(href==='#overview'&&width>=360){
               // This is the redesign's primary interaction, not merely an overflow test.
               await pg.evaluate(()=>scrollTo({top:0,left:0,behavior:'instant'}));
               const actions=await pg.evaluate(()=>{const a=document.querySelector('.work-actions'),nav=document.getElementById('mobilenav');return a?{top:a.getBoundingClientRect().top,bottom:a.getBoundingClientRect().bottom,navTop:nav.getBoundingClientRect().top}:null});
               assert.ok(actions&&actions.top>=0&&actions.bottom<=actions.navTop+1,'primary task action below the first screen at '+width+'px: '+JSON.stringify(actions));
            }
         }
      }
      await pg.setViewportSize(orig);
      await pg.locator('#mobilenav a[href="#overview"]').click();
      await pg.waitForFunction(()=>document.querySelector('#mobilenav a[href="#overview"][aria-current="page"]'));
      console.log('Exact APK dashboard: all four mobile views fit 320px, 360px and 390px.');
   }
 }
 if(process.argv[3]) await pg.screenshot({path:process.argv[3]});
 await pg.locator('button[data-action=data]').first().click();await pg.locator('[data-action=export]').click();
 const parsed=await pg.evaluate(()=>JSON.parse(window.__qaExport));assert.equal(parsed.format,'rtl-journey.progress/1');
 await pg.locator('[data-action=import]').click();assert.equal(await pg.evaluate(()=>window.__qaPicked),true);
 const marker='Проверка — "пусто" ✦\nвторая строка';
 parsed.reviews['apk-smoke']={win:marker,next:'Следующий тест',block:'',date:'2026-12-27',updatedAt:'2026-12-27T18:00:00.000Z'};
 await pg.evaluate(t=>window.importTrackerProgress(t),JSON.stringify(parsed));
 const getSaved=()=>pg.evaluate(()=>JSON.parse(localStorage.getItem(window.TraceCore.KEY)||'{}').reviews?.['apk-smoke']?.win||null);
 assert.equal(await getSaved(),null);
 await pg.locator('[data-action=confirmimport]').click(); assert.equal(await getSaved(),marker);
 await pg.reload();await pg.waitForFunction(()=>!!window.TraceCore);assert.equal(await getSaved(),marker);
 await pg.locator('button[data-action=data]').first().click();assert.equal(await pg.evaluate(()=>window.handleTrackerBack()),true);
 assert.equal(await pg.locator('dialog').evaluate(e=>e.open),false);
 const registrations=await pg.evaluate(async()=>navigator.serviceWorker?(await navigator.serviceWorker.getRegistrations()).length:0);assert.equal(registrations,0);
 assert.equal(external,0);assert.deepEqual(errors,[]);
 console.log('OK: APK assets on Android-sized Chromium under actual synthetic origin/CSP; 400+ tasks, render, bridge contracts, import preview, merge, reload, Back, zero external requests, no SW override, no JS errors.');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exit(1)});
