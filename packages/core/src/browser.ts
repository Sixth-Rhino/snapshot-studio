import { chromium, type BrowserContext,type Page } from 'playwright';
import { createInterface } from 'node:readline/promises';
import type { Application, Target } from './model.ts';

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
export async function assertPage(page:Page,app:Application){if(!safeURL(app,page.url()))throw Error('Page outside allowed navigation scope');if(await page.locator('input[type=password]:visible').count())throw Error('Authentication required');}
export async function openApp(app:Application,viewport:any,headless:boolean){
 if(app.login.mode==='manual'&&headless)throw Error('Manual login must run headed');
 const browser=await chromium.launch({headless,executablePath:process.env.SNAPSHOT_CHROMIUM||undefined});
 try{
  const context=await browser.newContext({viewport:{width:viewport.width,height:viewport.height},deviceScaleFactor:viewport.deviceScaleFactor??1,acceptDownloads:false,serviceWorkers:'block'});
  const page=await context.newPage();page.setDefaultTimeout(app.timeoutMs??12000);
  page.on('dialog',d=>d.dismiss().catch(()=>{}));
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
  let blocked=0;
  await context.route('**/*',async route=>{
   const req=route.request();let u:URL;
   try{u=new URL(req.url())}catch{blocked++;await route.abort();return}
   const verb=req.method().toUpperCase();
   const audited=verb==='POST'&&u.origin===new URL(app.baseUrl).origin&&app.readOnlyPostPaths?.includes(u.pathname);
   if((!['GET','HEAD','OPTIONS'].includes(verb)&&!audited)||(req.isNavigationRequest()&&!safeURL(app,u.href))){blocked++;await route.abort()}else await route.continue();
  });
  await context.routeWebSocket('**/*',ws=>ws.close());
  const start=safeURL(app,app.startPath||app.baseUrl);if(!start)throw Error('Unsafe start path');
  await page.goto(start);await settle(page,app);await assertPage(page,app);
  return {browser,context,page,blocked:()=>blocked};
 }catch(e){await browser.close();throw e}
}
export async function clicked(page:Page,target:Target,app:Application){
 let loc=page.locator(target.css);
 if(target.index!==undefined)loc=loc.nth(target.index);
 await loc.waitFor({state:'visible'});
 if(await loc.count()!==1)throw Error('Click target is ambiguous; specify index or a unique selector');
 const details=await loc.evaluate(el=>({label:(el.getAttribute('aria-label')||(el as HTMLElement).innerText||el.getAttribute('title')||'').replace(/\s+/g,' ').trim(),form:!!el.closest('form'),href:el.closest('a[href]')?.getAttribute('href'),disabled:el.matches('[disabled],[aria-disabled=true]'),type:el.getAttribute('type')}));
 if(details.form||details.disabled||details.type==='submit'||!safeLabel(details.label)||(details.href&&!safeURL(app,details.href,page.url())))throw Error('Click excluded by safety rules');
 if(target.expectedText!==undefined&&clean(details.label)!==clean(target.expectedText))throw Error('Click label changed; update workflow');
 await loc.click();await settle(page,app);await assertPage(page,app);
}
