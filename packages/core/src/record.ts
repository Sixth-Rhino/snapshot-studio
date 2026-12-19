import type { Page } from 'playwright';
import { createInterface } from 'node:readline/promises';
import { resolve } from 'node:path';
import { access } from 'node:fs/promises';
import { openApp, safeLabel, safeURL, assertPage,settle } from './browser.ts';
import { assertId, DEFAULT_VIEWPORT, writeJson, validateWorkflow, validateApp, type Application,type Workflow,type Target } from './model.ts';

export function installRecorder(){
 if((window as any).__snapshotRecorderInstalled)return;
 (window as any).__snapshotRecorderInstalled=true;
 const css=(s:string)=>CSS.escape(s);
 const label=(el:Element)=>(el.getAttribute('aria-label')||(el as HTMLElement).innerText||el.getAttribute('title')||'').replace(/\s+/g,' ').trim();
 const risky=/\b(delete|destroy|remove|archive|revoke|refund|publish|unpublish|send|submit|save|purchase|checkout|pay|cancel|confirm|invite|upload|import|export|logout|log out|sign out|disable|enable|reset|approve|reject|deactivate|create|add|update|edit)\b/i;
 document.addEventListener('click',e=>{
  if(!(e.target instanceof Element))return;
  const el=e.target.closest('a[href],button,[role=button],[role=link],[role=tab],[role=menuitem],[data-testid],summary')||e.target.closest('tr')||e.target;
  const text=label(el),href=el.closest('a[href]')?.getAttribute('href');
  if(el.closest('form')||el.getAttribute('type')==='submit'||risky.test(text.replace(/[-_]/g,' '))|| (href && /^(mailto|tel|javascript):/i.test(href))){e.preventDefault();e.stopImmediatePropagation();return}
  let selector:string;
  const testid=el.getAttribute('data-testid');
  if(testid)selector='[data-testid="'+css(testid)+'"]';
  else if(el.id)selector='#'+css(el.id);
  else if(el.matches('a[href]'))selector='a[href="'+css(el.getAttribute('href')!)+'"]';
  else{
   const parts:string[]=[];let node:Element|null=el;
   while(node&&node!==document.documentElement){const parent:Element|null=node.parentElement;if(!parent)break;parts.unshift(node.localName+':nth-child('+(Array.from(parent.children).indexOf(node)+1)+')');node=parent}
   selector='html > '+parts.join(' > ');
  }
  const matches=Array.from(document.querySelectorAll(selector));
  const target={css:selector,...(matches.length>1?{index:matches.indexOf(el)}:{}),...(text&&text.length<120?{expectedText:text}:{})};
  void (window as any).__snapshotRecordClick({target,label:text.slice(0,120)}).catch(()=>{});
 },true);
}
// A programmatic driver can operate a browser and supply the same commands as the terminal.
export type RecordingDriver = {question:(prompt:string,page:Page)=>Promise<string>;headless?:boolean};
export async function recordWorkflow(root:string,app:Application,id:string,replace=false,driver?:RecordingDriver){
 validateApp(app);assertId(id);const path=resolve(root,'workflows',id+'.json');
 if(!replace){try{await access(path);throw Error('Workflow already exists; use a new ID or --replace')}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e}}
 const w:Workflow={id,name:id.replace(/-/g,' '),applicationId:app.id,viewport:{...DEFAULT_VIEWPORT},steps:[]};
 const session=await openApp(app,w.viewport,driver?.headless??false,root);const {context,page,browser}=session;
 const rl=driver?undefined:createInterface({input:process.stdin,output:process.stdout});
 let active=true;
 try{
  await context.exposeBinding('__snapshotRecordClick',async(source,event:{target:Target;label:string})=>{
   if(!active||source.page!==page||source.frame!==page.mainFrame()||!safeURL(app,source.frame.url())||typeof event?.target?.css!=='string'||!event.target.css.trim()||event.target.css.length>1000||typeof event.label!=='string'||!safeLabel(event.label))return;
   if(event.target.index!==undefined&&(!Number.isInteger(event.target.index)||event.target.index<0||event.target.index>9999))return;
   if(event.target.expectedText!==undefined&&typeof event.target.expectedText!=='string')return;
   const target:Target={css:event.target.css,...(event.target.index!==undefined?{index:event.target.index}:{}),...(event.target.expectedText!==undefined?{expectedText:event.target.expectedText}:{})};
   w.steps.push({action:'click',target,label:event.label.slice(0,120)});console.log('\nRecorded click:',event.label||event.target.css);
  });
  await context.addInitScript(installRecorder);
  await page.evaluate(installRecorder);
  context.on('page',p=>{if(p!==page)p.close().catch(()=>{})});
  console.log('Navigate in Chromium. In this terminal: capture NAME, wait MILLISECONDS, done, discard. Do not type secrets or make changes in the app.');
  while(true){
   const input=(await (driver?driver.question('snapshot> ',page):rl!.question('snapshot> '))).trim();
   if(input==='discard'){console.log('Discarded');return}
   if(input==='done'){active=false;validateWorkflow(w);await writeJson(path,w);console.log('Saved',path);return}
   if(input==='capture'||input.startsWith('capture ')){const name=input.slice(8).trim();await settle(page,app);await assertPage(page,app);if(!name||w.steps.some(s=>'name'in s&&s.name===name)){console.log('Provide a unique capture name');continue}w.steps.push({action:'capture',name});console.log('Marked capture:',name);continue}
   if(input.startsWith('wait ')){const raw=input.slice(5).trim();const ms=Number(raw);if(raw&&Number.isInteger(ms)&&ms>=0&&ms<=60000){w.steps.push({action:'wait',ms});continue}}
   console.log('Commands: capture NAME | wait MILLISECONDS | done | discard');
  }
 }finally{active=false;rl?.close();await browser.close()}
}
