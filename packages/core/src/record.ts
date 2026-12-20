import type { Page } from 'playwright';
import { createInterface } from 'node:readline/promises';
import { resolve } from 'node:path';
import { access } from 'node:fs/promises';
import { openApp, safeLabel, safeURL, assertPage,settle } from './browser.ts';
import { assertId, DEFAULT_VIEWPORT, slug, writeJson, validateWorkflow, validateApp, type Application,type Workflow,type Target } from './model.ts';

export function installRecorder(){
 if((window as any).__snapshotRecorderInstalled)return;
 (window as any).__snapshotRecorderInstalled=true;
 const barId='__snapshot-toolbar';
 const css=(s:string)=>CSS.escape(s);
 const label=(el:Element)=>(el.getAttribute('aria-label')||(el as HTMLElement).innerText||el.getAttribute('title')||'').replace(/\s+/g,' ').trim();
 const risky=/\b(delete|destroy|remove|archive|revoke|refund|publish|unpublish|send|submit|save|purchase|checkout|pay|cancel|confirm|invite|upload|import|export|logout|log out|sign out|disable|enable|reset|approve|reject|deactivate|create|add|update|edit)\b/i;
 const selectorFor=(el:Element)=>{
  const testid=el.getAttribute('data-testid');
  if(testid)return '[data-testid="'+css(testid)+'"]';
  // Generated IDs (React, Radix) change between visits, so fall back to the position on the page.
  if(el.id&&!/[:_]r_|^:|\d{4,}/.test(el.id)&&!el.matches('tr,[role=row]'))return '#'+css(el.id);
  if(el.matches('a[href]'))return 'a[href="'+css(el.getAttribute('href')!)+'"]';
  const parts:string[]=[];let node:Element|null=el;
  while(node&&node!==document.documentElement){const parent:Element|null=node.parentElement;if(!parent)break;parts.unshift(node.localName+':nth-child('+(Array.from(parent.children).indexOf(node)+1)+')');node=parent}
  return 'html > '+parts.join(' > ');
 };
 // While hiding, the next press picks something to mask instead of using the app.
 let picking=false,report=(_text:string)=>{};
 for(const type of ['pointerdown','mousedown','pointerup','mouseup','click'])window.addEventListener(type,e=>{
  if(!picking||!(e.target instanceof Element)||e.target.id===barId)return;
  e.preventDefault();e.stopImmediatePropagation();
  if(type!=='click')return;
  picking=false;
  const el=e.target as HTMLElement,text=(el.innerText||'').replace(/\s+/g,' ').trim();
  // Names are hidden wherever they appear; numbers and blocks of content are hidden where they are.
  const mask=/\p{L}{3}/u.test(text)&&text.length<=80&&!el.children.length?{text}:{css:selectorFor(el)};
  el.style.filter='blur(6px)';
  void (window as any).__snapshotControl('hide',mask).then(report,()=>report('Failed; see the terminal'));
 },true);
 document.addEventListener('click',e=>{
  if(!(e.target instanceof Element)||e.target.id===barId)return;
  const el=e.target.closest('a[href],button,[role=button],[role=link],[role=tab],[role=menuitem],[data-testid],summary')||e.target.closest('tr')||e.target;
  const text=label(el),href=el.closest('a[href]')?.getAttribute('href');
  if(el.closest('form')||el.getAttribute('type')==='submit'||risky.test(text.replace(/[-_]/g,' '))|| (href && /^(mailto|tel|javascript):/i.test(href))){e.preventDefault();e.stopImmediatePropagation();return}
  const testid=el.getAttribute('data-testid'),selector=selectorFor(el);
  // Table rows move and their counts and dates change: identify a row by its name (first line of text).
  let byName:{css:string;containsText:string}|undefined;
  if(el.matches('tr,[role=row]')){
   const lines=(row:Element)=>(row as HTMLElement).innerText.split(/[\n\t]/).map(s=>s.replace(/\s+/g,' ').trim()).filter(Boolean);
   const name=lines(el)[0],rows=testid?selector:selector.replace(/:nth-child\(\d+\)$/,'');
   if(name&&name.length<120&&Array.from(document.querySelectorAll(rows)).filter(row=>lines(row).includes(name)).length===1)byName={css:rows,containsText:name};
  }
  const matches=Array.from(document.querySelectorAll(selector));
  const target=byName||{css:selector,...(matches.length>1?{index:matches.indexOf(el)}:{}),...(text&&text.length<120?{expectedText:text}:{})};
  void (window as any).__snapshotRecordClick({target,label:text.slice(0,120)}).catch(()=>{});
 },true);
 if(window!==window.top||typeof (window as any).__snapshotControl!=='function')return;
 const bar=document.createElement('div');bar.id=barId;
 bar.style.cssText='position:fixed;top:8px;left:50%;transform:translateX(-50%);white-space:nowrap;z-index:2147483647;pointer-events:auto';
 const box=document.createElement('div');
 box.style.cssText='display:flex;gap:8px;align-items:center;padding:8px 10px;border-radius:8px;background:#172236;color:#fff;font:13px system-ui,sans-serif;box-shadow:0 4px 16px #0006';
 const status=document.createElement('span');status.textContent='Ctrl+Shift+S captures';
 report=text=>{status.textContent=text};
 const send=async(command:string)=>{try{status.textContent=await (window as any).__snapshotControl(command)}catch{status.textContent='Failed; see the terminal'}};
 const button=(label:string,command:string)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='font:inherit;padding:5px 12px;border:0;border-radius:5px;background:#fff;color:#172236;cursor:pointer';b.onclick=()=>{if(command!=='pick'){void send(command);return}picking=!picking;report(picking?'Click what to hide (Esc cancels)':'Cancelled')};box.append(b)};
 button('Capture','capture');button('Hide','pick');button('Done','done');box.append(status);
 bar.attachShadow({mode:'open'}).append(box);
 // Keep presses on the toolbar from closing the app's menus and popovers.
 for(const type of ['pointerdown','mousedown','pointerup','mouseup','click'])bar.addEventListener(type,e=>e.stopPropagation());
 document.addEventListener('keydown',e=>{if(e.ctrlKey&&e.shiftKey&&e.code==='KeyS'&&!e.repeat){e.preventDefault();e.stopImmediatePropagation();void send('capture')}},true);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&picking){e.preventDefault();e.stopImmediatePropagation();picking=false;report('Cancelled')}},true);
 const attach=()=>{if(document.body&&!bar.isConnected)document.documentElement.append(bar)};
 attach();setInterval(attach,500);
}
// Name a capture after what is on screen: an open dialog or the page heading, plus any selected tab.
async function pageName(page:Page){
 return page.evaluate(()=>{
  const text=(selector:string)=>{for(const el of Array.from(document.querySelectorAll<HTMLElement>(selector))){const r=el.getBoundingClientRect(),line=(el.innerText||'').split('\n')[0]!.trim();if(r.width&&r.height&&line)return line}return ''};
  const heading=text('dialog[open] h1, dialog[open] h2, [role=dialog] h1, [role=dialog] h2')||text('main h1')||text('h1')||document.title||location.pathname.split('/').filter(Boolean).pop()||'';
  const tab=text('[role=tab][aria-selected=true]');
  return tab&&tab!==heading?heading+' '+tab:heading;
 });
}
// A programmatic driver can operate a browser and supply the same commands as the terminal.
export type RecordingDriver = {question:(prompt:string,page:Page)=>Promise<string>;headless?:boolean};
export async function recordWorkflow(root:string,app:Application,id:string,replace=false,driver?:RecordingDriver){
 validateApp(app);assertId(id);const path=resolve(root,'workflows',id+'.json');
 if(!replace){try{await access(path);throw Error('Workflow already exists; use a new ID or --replace')}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e}}
 const w:Workflow={id,name:id.replace(/-/g,' '),applicationId:app.id,viewport:{...DEFAULT_VIEWPORT},steps:[]};
 const session=await openApp(app,w.viewport,driver?.headless??false,root);const {context,page}=session;
 const rl=driver?undefined:createInterface({input:process.stdin,output:process.stdout});
 let active=true;
 let finish:(command:string)=>void=()=>{};
 const fromBrowser=new Promise<string>(resolve=>{finish=resolve});
 const captured=()=>w.steps.some(s=>s.action==='capture');
 const addCapture=async(wanted?:string)=>{
  await assertPage(page,app);
  const taken=(name:string)=>w.steps.some(s=>'name'in s&&s.name===name);
  let name=wanted;
  if(!name){const base=slug(await pageName(page));name=base;for(let n=2;taken(name);n++)name=base+'-'+n}
  else if(taken(name))return 'Provide a unique capture name';
  w.steps.push({action:'capture',name});console.log('\nMarked capture:',name);return 'Captured '+name;
 };
 const addMask=(mask:{text?:unknown;css?:unknown})=>{
  const isText=typeof mask?.text==='string',value=isText?mask.text:mask?.css;
  if(typeof value!=='string'||!value.trim()||value.length>1000)return 'Nothing to hide there';
  const key=isText?'maskText':'maskSelectors',list=w[key]??=[];
  if(!list.includes(value))list.push(value);
  console.log('\nHidden in screenshots:',value);return isText?'Hidden: '+value:'Hidden that area';
 };
 try{
  await context.exposeBinding('__snapshotRecordClick',async(source,event:{target:Target;label:string})=>{
   if(!active||source.page!==page||source.frame!==page.mainFrame()||!safeURL(app,source.frame.url())||typeof event?.target?.css!=='string'||!event.target.css.trim()||event.target.css.length>1000||typeof event.label!=='string'||!safeLabel(event.label))return;
   if(event.target.index!==undefined&&(!Number.isInteger(event.target.index)||event.target.index<0||event.target.index>9999))return;
   if(event.target.expectedText!==undefined&&typeof event.target.expectedText!=='string')return;
   if(event.target.containsText!==undefined&&(typeof event.target.containsText!=='string'||!event.target.containsText.trim()))return;
   const target:Target={css:event.target.css,...(event.target.containsText!==undefined?{containsText:event.target.containsText}:{}),...(event.target.index!==undefined?{index:event.target.index}:{}),...(event.target.expectedText!==undefined?{expectedText:event.target.expectedText}:{})};
   w.steps.push({action:'click',target,label:event.label.slice(0,120)});console.log('\nRecorded click:',event.label||event.target.css);
  });
  await context.exposeBinding('__snapshotControl',async(source,command:unknown,mask?:{text?:unknown;css?:unknown})=>{
   if(!active||source.page!==page||source.frame!==page.mainFrame()||!safeURL(app,source.frame.url()))return 'Not recording this page';
   if(command==='capture')return addCapture();
   if(command==='hide')return addMask(mask!);
   if(command!=='done')return 'Unknown command';
   if(!captured())return 'Capture a screen first';
   finish('done');return 'Saving';
  });
  await context.addInitScript(installRecorder);
  await page.evaluate(installRecorder);
  context.on('page',p=>{if(p!==page)p.close().catch(()=>{})});
  console.log('Navigate in Chromium. Capture with the toolbar button or Ctrl+Shift+S, then press Done.\nTerminal commands also work: capture [NAME], wait MILLISECONDS, done, discard. Do not type secrets or make changes in the app.');
  while(true){
   const input=(await Promise.race([driver?driver.question('snapshot> ',page):rl!.question('snapshot> '),fromBrowser])).trim();
   if(input==='discard'){console.log('Discarded');return}
   if(input==='done'){if(!captured()&&!w.steps.some(s=>s.action==='discover')){console.log('Capture at least one screen first, or type discard.');continue}active=false;validateWorkflow(w);await writeJson(path,w);console.log('Saved',path);return}
   if(input==='capture'||input.startsWith('capture ')){await settle(page,app);const result=await addCapture(input.slice(8).trim()||undefined);if(!result.startsWith('Captured'))console.log(result);continue}
   if(input.startsWith('wait ')){const raw=input.slice(5).trim();const ms=Number(raw);if(raw&&Number.isInteger(ms)&&ms>=0&&ms<=60000){w.steps.push({action:'wait',ms});continue}}
   console.log('Commands: capture [NAME] | wait MILLISECONDS | done | discard');
  }
 }finally{active=false;rl?.close();await session.close()}
}
