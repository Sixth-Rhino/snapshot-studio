import type { Page } from 'playwright';
import { createInterface } from 'node:readline/promises';
import { resolve } from 'node:path';
import { access } from 'node:fs/promises';
import { installRecorder } from './recorder-toolbar.ts';
import { openApp, safeLabel, safeURL, assertPage,settle,navigate } from './browser.ts';
import { assertId, DEFAULT_VIEWPORT, slug, writeJson, getWorkflow, validateWorkflow, validateApp, type Application,type Workflow,type Target } from './model.ts';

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
export async function recordWorkflow(root:string,app:Application,id:string,replace=false,driver?:RecordingDriver,append=false){
 validateApp(app);assertId(id);const path=resolve(root,'workflows',id+'.json');
 if(append&&replace)throw Error('Use either --append or --replace');
 const existing=append?await getWorkflow(root,id):undefined;
 if(existing&&existing.applicationId!==app.id)throw Error('Workflow '+id+' belongs to '+existing.applicationId);
 if(!replace&&!append){try{await access(path);throw Error('Workflow already exists; use a new ID, --append or --replace')}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e}}
 const w:Workflow=existing??{id,name:id.replace(/-/g,' '),applicationId:app.id,viewport:{...DEFAULT_VIEWPORT},steps:[]};
 const session=await openApp(app,w.viewport??DEFAULT_VIEWPORT,driver?.headless??false,root);const {context,page}=session;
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
  // Bring the browser to where the recording ended. Nothing is saved if that is no longer possible.
  if(existing){
   console.log('Replaying',w.steps.length,'existing steps…');
   for(const [i,step] of w.steps.entries()){try{await navigate(page,app,step)}catch(e){throw Error('Cannot append: existing step '+(i+1)+' failed ('+(e as Error).message.split('\n')[0]+'). The workflow is unchanged.')}}
  }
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
