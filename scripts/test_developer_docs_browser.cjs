// Browser checks for the developer docs pages. Serve the site first, e.g.
//   python -m http.server 8000
//   BASE_URL=http://localhost:8000 node scripts/test_developer_docs_browser.cjs
// Set SCREENSHOT_DIR to save desktop and mobile screenshots.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),path=require('node:path');
const base=(process.env.BASE_URL||'http://localhost:8000').replace(/\/$/,'');
const shots=process.env.SCREENSHOT_DIR;
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:base});
 const page=await context.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.on('response',r=>{if(r.status()>=400&&r.url().startsWith(base))errors.push(`${r.status()} ${r.url()}`);});

 for(const [file,md] of [['developers.html','quickstart.md'],['api-reference.html','api-reference.md'],['development-guide.html','development-guide.md']]){
  await page.goto(`${base}/${file}`,{waitUntil:'networkidle'});
  assert.equal(await page.getAttribute('link[rel=alternate][type="text/markdown"]','href'),`developers/${md}`);
  const raw=await (await page.request.get(`${base}/developers/${md}`)).text();
  assert.ok(raw.startsWith('# FPVGate'),`${md} is served as markdown`);
  assert.ok(await page.locator('.dev-side-doc[aria-current=page]').count()===1);
  assert.ok(await page.locator('.code-copy').count()>0,'code blocks get copy buttons');
  if(shots)await page.screenshot({path:path.join(shots,file.replace('.html','-desktop.png'))});
 }

 // Route anchors and method badges
 await page.goto(`${base}/api-reference.html#get-api-v1-info`,{waitUntil:'networkidle'});
 assert.ok(await page.locator('.method-get').count()>20);
 assert.ok(await page.locator('#post-api-v1-race-start').count()===1);

 // Search: keyboard shortcut, query, navigate to the matching route row
 await page.keyboard.press('/');
 await page.waitForSelector('#dev-search:not([hidden])');
 await page.fill('#dev-search-input','race start');
 await page.waitForSelector('#dev-search-results a');
 assert.match(await page.locator('#dev-search-results a').first().innerText(),/race\/start/);
 if(shots)await page.screenshot({path:path.join(shots,'search.png')});
 await page.keyboard.press('Enter');
 await page.waitForURL(/#post-api-v1-race-start$/);

 // Copy markdown
 await page.click('[data-copy-md]');
 await page.waitForSelector('[data-copy-md].is-done');
 assert.ok((await page.evaluate(()=>navigator.clipboard.readText())).startsWith('# FPVGate API Reference'));

 // AI index files
 for(const f of ['llms.txt','llms-full.txt']){
  const r=await page.request.get(`${base}/${f}`);assert.equal(r.status(),200);
  assert.ok((await r.text()).includes('/developers/api-reference.md'));
 }

 // Mobile: sidebar is off-canvas and toggles
 await page.setViewportSize({width:390,height:844});
 await page.goto(`${base}/developers.html`,{waitUntil:'networkidle'});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'no horizontal overflow');
 if(shots)await page.screenshot({path:path.join(shots,'quickstart-mobile.png')});
 await page.click('[data-dev-menu]');
 await page.waitForSelector('.dev-side.is-open');
 if(shots)await page.screenshot({path:path.join(shots,'menu-mobile.png')});

 // Light theme renders
 await page.setViewportSize({width:1440,height:900});
 await page.goto(`${base}/api-reference.html#21-commands`,{waitUntil:'networkidle'});
 await page.evaluate(()=>document.documentElement.setAttribute('data-theme','light'));
 if(shots)await page.screenshot({path:path.join(shots,'api-light.png')});

 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('Developer docs browser checks passed.');
})().catch(e=>{console.error(e);process.exit(1);});
