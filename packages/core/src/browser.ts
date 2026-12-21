import { chromium, type BrowserContext,type Page } from 'playwright';
import { createInterface } from 'node:readline/promises';
import {DEFAULT_VIEWPORT,validateApp,loginHint,type Application,type Step,type Target} from './model.ts';
import {loadSession,saveSession} from './auth-store.ts';

const RISKY=/\b(delete|destroy|remove|archive|revoke|refund|publish|unpublish|send|submit|save|purchase|checkout|pay|cancel|confirm|invite|upload|import|export|logout|log out|sign out|disable|enable|reset|approve|reject|deactivate|create|add|update|edit)\b/i;
const clean=(s:string)=>s.replace(/\s+/g,' ').trim();
export const safeLabel=(s:string)=>!RISKY.test(clean(s).replace(/[-_]/g,' '));
export function safeURL(app:Application,input:string,base=app.baseUrl):string|null{
 try{
   const u=new URL(input,base), a=new URL(app.baseUrl), prefix=(app.scopePath||'/').replace(/\/$/,'');
   if(u.origin!==a.origin|| (prefix&&u.pathname!==prefix&&!u.pathname.startsWith(prefix+'/'))||u.username||u.password)return null;
   if(!safeLabel(decodeURIComponent(u.pathname+' '+u.search+' '+u.hash).replace(/[/=?&]+/g,' ')))return null;
   if(app.excludePaths?.some(p=>u.pathname.startsWith(p)))return null;
   if([...u.searchParams.keys()].some(k=>/token|password|secret|session|code/i.test(k)))return null;
   return u.href;
 }catch{return null;}
}
export function normalizeRoute(url:string, sample=true){
 const u=new URL(url);return u.origin+(sample?u.pathname.replace(/\/(?:\d+|[a-f0-9]{24}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(?=\/|$)/gi,'/:id'):u.pathname)+u.search+u.hash;
}
export async function settle(page:Page,app:Application){await page.waitForLoadState('domcontentloaded').catch(()=>{});await page.waitForTimeout(app.settleMs??600);}
// Pages often fetch a screen's data after the route changes, so a fixed pause can catch the old content.
// Wait for the network to go quiet (briefly: some apps never do), then for the page itself to stop changing.
const PAGE_SIGNATURE=`(()=>{const b=document.body;return location.href+'|'+document.title+'|'+(b?b.innerText.length+'|'+b.scrollHeight+'|'+document.images.length+'|'+Array.from(document.images).filter(i=>!i.complete).length:'')})()`;
export async function waitForStable(page:Page,app:Application){
 const limit=Math.min(app.timeoutMs??12000,8000),start=Date.now();
 await page.waitForLoadState('networkidle',{timeout:Math.min(limit,2500)}).catch(()=>{});
 let last='',same=0;
 while(Date.now()-start<limit){
  const now=String(await page.evaluate(PAGE_SIGNATURE).catch(()=>''));
  same=now===last?same+1:0;last=now;
  if(same>=3)return;
  await page.waitForTimeout(200);
 }
}
export async function assertPage(page:Page,app:Application){if(!safeURL(app,page.url()))throw Error('Page outside allowed navigation scope');if(app.login.mode==='session'&&app.login.url){const login=new URL(app.login.url,app.baseUrl),current=new URL(page.url());if(login.origin===current.origin&&login.pathname===current.pathname)throw Error('Authentication required; log in to '+app.id+' again')}if(await page.locator('input[type=password]:visible').count())throw Error('Authentication required');}
// Persistent sessions require a positive authenticated-page assertion.
async function verifySessionPage(page:Page,app:Application,root:string){
 try{
  await assertPage(page,app);
  if(!app.login.readySelector)throw Error('Missing authenticated selector');
  await page.locator(app.login.readySelector).waitFor({state:'visible'});
 }catch{throw Error('Authentication is missing or expired; '+loginHint(root,app.id))}
}
// Some sign-in systems use short-lived tokens. Let through only the renewal URLs the application lists.
export function sessionRefresh(app:Application,verb:string,u:URL,navigation:boolean){
 if(verb!==(navigation?'GET':'POST')||u.searchParams.has('_method'))return false;
 const actual=u.pathname.split('/');
 return (app.login.sessionRefreshUrls||[]).some(value=>{
  const allowed=new URL(value),parts=allowed.pathname.split('/');
  return u.origin===allowed.origin&&parts.length===actual.length&&parts.every((part,i)=>part==='*'?!!actual[i]:part===actual[i]);
 });
}
// Keep renewed cookies, but never replace a saved session with a signed-out one.
async function keepRenewedSession(root:string,app:Application,context:BrowserContext,page:Page){
 if(app.login.mode!=='session')return;
 try{
  await assertPage(page,app);
  if(await page.locator(app.login.readySelector!).isVisible())await saveSession(root,app,await context.storageState({indexedDB:true}));
 }catch{}
}
async function installGuards(context:BrowserContext,app:Application){
 let blocked=0;
 await context.route('**/*',async route=>{
   const req=route.request();let u:URL;
   try{u=new URL(req.url())}catch{blocked++;await route.abort();return}
   const verb=req.method().toUpperCase();
   const audited=verb==='POST'&&u.origin===new URL(app.baseUrl).origin&&app.readOnlyPostPaths?.includes(u.pathname);
   if(sessionRefresh(app,verb,u,req.isNavigationRequest())){await route.continue();return}
   if((!['GET','HEAD','OPTIONS'].includes(verb)&&!audited)||(req.isNavigationRequest()&&!safeURL(app,u.href))){blocked++;await route.abort()}else await route.continue();
 });
 await context.routeWebSocket('**/*',ws=>ws.close());
 return ()=>blocked;
}
export type LoginDriver={headless?:boolean;authenticate:(page:Page)=>Promise<void>};
export async function loginSession(root:string,app:Application,driver?:LoginDriver){
 validateApp(app);
 if(app.login.mode!=='session')throw Error('Set login.mode to session and configure readySelector');
 const browser=await chromium.launch({headless:driver?.headless??false,executablePath:process.env.SNAPSHOT_CHROMIUM||undefined});
 try{
  const context=await browser.newContext({viewport:DEFAULT_VIEWPORT,acceptDownloads:false,serviceWorkers:'block'});
  const page=await context.newPage();page.setDefaultTimeout(app.timeoutMs??12000);
  await page.goto(app.login.url?new URL(app.login.url,app.baseUrl).href:app.baseUrl);
  if(driver)await driver.authenticate(page);
  else{
   const rl=createInterface({input:process.stdin,output:process.stdout});
   try{await rl.question('Sign in directly in Chromium (including MFA), then press Enter here. ')}finally{rl.close()}
  }
  const start=safeURL(app,app.startPath||app.baseUrl);if(!start)throw Error('Unsafe start path');
  await page.goto(start);await settle(page,app);await verifySessionPage(page,app,root);
  await saveSession(root,app,await context.storageState({indexedDB:true}));
 }finally{await browser.close()}
}
export async function openApp(app:Application,viewport:any,headless:boolean,root?:string){
 if(app.login.mode==='manual'&&headless)throw Error('Manual login must run headed');
 const state=app.login.mode==='session'?await loadSession(root??process.cwd(),app):undefined;
 const browser=await chromium.launch({headless,executablePath:process.env.SNAPSHOT_CHROMIUM||undefined});
 try{
  const context=await browser.newContext({viewport:{width:viewport.width,height:viewport.height},deviceScaleFactor:viewport.deviceScaleFactor??1,acceptDownloads:false,serviceWorkers:'block',storageState:state});
  const page=await context.newPage();page.setDefaultTimeout(app.timeoutMs??12000);
  page.on('dialog',d=>d.dismiss().catch(()=>{}));
  if(app.login.mode!=='session'){
   await page.goto(app.login.url?new URL(app.login.url,app.baseUrl).href:app.baseUrl);
   if(app.login.mode==='manual'){
    const rl=createInterface({input:process.stdin,output:process.stdout});
    try{await rl.question('Log in in Chromium, then press Enter here. ')}finally{rl.close()}
   }else if(app.login.mode==='credentials'){
    const l=app.login;
    const user=process.env[l.usernameEnv!], pass=process.env[l.passwordEnv!];if(!user||!pass)throw Error('Missing configured username/password environment variables');
    try{await page.locator(l.usernameSelector!).fill(user);await page.locator(l.passwordSelector!).fill(pass);await page.locator(l.submitSelector!).click();await settle(page,app)}catch{throw Error('Credential login failed; check configuration and login fields')}
   }
   if(app.login.readySelector)await page.locator(app.login.readySelector).waitFor({state:'visible'});
   if(app.login.mode!=='none')await assertPage(page,app);
  }
  const blocked=await installGuards(context,app);
  const start=safeURL(app,app.startPath||app.baseUrl);if(!start)throw Error('Unsafe start path');
  try{
   await page.goto(start);await settle(page,app);
   if(app.login.mode==='session')await verifySessionPage(page,app,root??process.cwd());else await assertPage(page,app);
  }catch(e){if(app.login.mode==='session')throw Error('Cannot verify saved login; '+loginHint(root??process.cwd(),app.id));throw e}
  const sessionRoot=root??process.cwd();
  await keepRenewedSession(sessionRoot,app,context,page);
  const close=async()=>{try{await keepRenewedSession(sessionRoot,app,context,page)}finally{await browser.close()}};
  return {browser,context,page,blocked,close};
 }catch(e){await browser.close();throw e}
}
export async function sessionStatus(root:string,app:Application,viewport=DEFAULT_VIEWPORT){
 if(app.login.mode!=='session')throw Error('Set login.mode to session');
 const session=await openApp(app,viewport,true,root);
 await session.close();
 return true;
}
// Find the one element (such as a table row) that has a line or cell reading exactly this, wherever it now sits.
async function byText(page:Page,css:string,text:string,timeout:number){
 const all=page.locator(css),until=Date.now()+timeout;
 for(;;){
  const found=await all.evaluateAll((els,want)=>els.flatMap((el,i)=>(el as HTMLElement).innerText.split(/[\n\t]/).some(line=>line.replace(/\s+/g,' ').trim()===want)?[i]:[]),clean(text));
  if(found.length===1)return all.nth(found[0]!);
  if(found.length>1)throw Error('Click target is ambiguous; more than one match for '+text);
  if(Date.now()>until)throw Error('Click target not found: '+text);
  await page.waitForTimeout(100);
 }
}
export async function clicked(page:Page,target:Target,app:Application){
 let loc=target.containsText!==undefined?await byText(page,target.css,target.containsText,app.timeoutMs??12000):page.locator(target.css);
 if(target.containsText===undefined&&target.index!==undefined)loc=loc.nth(target.index);
 await loc.waitFor({state:'visible'});
 if(await loc.count()!==1)throw Error('Click target is ambiguous; specify index or a unique selector');
 const details=await loc.evaluate(el=>({label:(el.getAttribute('aria-label')||(el as HTMLElement).innerText||el.getAttribute('title')||'').replace(/\s+/g,' ').trim(),form:!!el.closest('form'),href:el.closest('a[href]')?.getAttribute('href'),disabled:el.matches('[disabled],[aria-disabled=true]'),type:el.getAttribute('type')}));
 if(details.form||details.disabled||details.type==='submit'||!safeLabel(details.label)||(details.href&&!safeURL(app,details.href,page.url())))throw Error('Click excluded by safety rules');
 if(target.expectedText!==undefined&&clean(details.label)!==clean(target.expectedText))throw Error('Click label changed; update workflow');
 await loc.click();await settle(page,app);await assertPage(page,app);
}
// Perform a step that moves through the app (goto, click or wait).
export async function navigate(page:Page,app:Application,step:Step){
 if(step.action==='goto'){const url=safeURL(app,step.path,page.url());if(!url)throw Error('Excluded route');await page.goto(url);await settle(page,app);await assertPage(page,app)}
 else if(step.action==='click')await clicked(page,step.target,app);
 else if(step.action==='wait'){if(step.selector)await page.locator(step.selector).waitFor({state:step.state||'visible'});if(step.ms)await page.waitForTimeout(step.ms)}
}
