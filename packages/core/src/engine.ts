import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DEFAULT_VIEWPORT, slug, writeJson, validateWorkflow, validateApp, validateSizes, type Application,type Workflow,type Size,type Viewport } from './model.ts';
import { openApp, navigate, assertPage, settle, waitForStable, safeURL,normalizeRoute } from './browser.ts';
import type { Page, BrowserContext } from 'playwright';

export const esc=(s:unknown)=>String(s??'').replace(/[&<>"']/g,c=>(({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'} as Record<string,string>)[c]!));
export async function gallery(dir:string,m:any){
 const cards=m.captures.map((c:any)=>'<article data-label="'+esc((c.name+' '+c.url).toLowerCase())+'"><a href="'+esc(c.file)+'"><img loading="lazy" src="'+esc(c.file)+'" alt="'+esc(c.name)+'"></a><div><h2>'+esc(c.name)+'</h2><p>'+esc(c.url)+'</p></div></article>').join('');
 const failures=m.steps.filter((s:any)=>s.status==='failed').map((s:any)=>'<li>'+esc(s.index+' · '+s.action+' · '+s.error)+(s.screenshot?' · <a href="'+esc(s.screenshot)+'">What was on screen</a>':'')+'</li>').join('');
 await writeFile(join(dir,'index.html'),`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(m.workflowName)} — Snapshot Studio</title><style>
 *{box-sizing:border-box}body{margin:0;background:#f4f6fa;color:#172236;font:15px system-ui,sans-serif}header{background:#fff;border-bottom:1px solid #dce2ea;padding:22px max(24px,calc((100vw - 1440px)/2));position:sticky;top:0;z-index:1}h1{font-size:23px;margin:0}p{margin:6px 0;color:#57667e;overflow-wrap:anywhere}input{font:inherit;padding:9px 12px;border:1px solid #c5cedb;border-radius:6px;width:min(100%,440px);margin-top:12px}a{color:#215ec1}main{max-width:1440px;margin:auto;padding:24px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:20px}article{background:#fff;border:1px solid #dce2ea;border-radius:10px;overflow:hidden}article[hidden]{display:none}article>a{display:block;height:220px;background:#e9edf4;overflow:hidden}img{width:100%;height:100%;object-fit:contain;object-position:top}article div{padding:14px}h2{font-size:16px;margin:0}details{margin-top:24px}</style><header><h1>${esc(m.workflowName)}</h1><p>${m.captures.length} screenshots · ${esc(m.status)} · ${esc(m.startedAt)}</p><input placeholder="Filter captures…" aria-label="Filter captures" type="search" id="q"> <a href="manifest.json">Manifest</a></header><main><div class="grid">${cards}</div><details${failures?' open':''}><summary>Failed steps</summary><ul>${failures}</ul></details></main><script>document.getElementById('q').oninput=e=>{for(const el of document.querySelectorAll('article'))el.hidden=!el.dataset.label.includes(e.target.value.toLowerCase())}</script></html>`);
}
// Apps often scroll inside a panel, which a full-page screenshot cuts off. Make the window taller until
// the large scrolling panels fit, then put it back.
async function expandPanels(page:Page){
 const original=page.viewportSize();
 if(!original)return async()=>{};
 let height=original.height;
 for(let pass=0;pass<3;pass++){
  const hidden=await page.evaluate(()=>Math.max(0,...Array.from(document.querySelectorAll<HTMLElement>('body *'),el=>
   el.scrollHeight-el.clientHeight>4&&el.clientHeight>=innerHeight*0.5&&el.clientWidth>=innerWidth*0.4&&/(auto|scroll)/.test(getComputedStyle(el).overflowY)?el.scrollHeight-el.clientHeight:0)));
  const next=Math.min(height+hidden,MAX_CAPTURE_HEIGHT);
  if(next<=height)break;
  height=next;
  await page.setViewportSize({width:original.width,height});
  await page.waitForTimeout(250);
 }
 return async()=>{if(height!==original.height)await page.setViewportSize(original)};
}
// Stops endlessly loading lists from growing without limit.
const MAX_CAPTURE_HEIGHT=8000;
export type RunOptions={headless?:boolean;only?:string;sizes?:Size[]};
const stamp=()=>new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,6);
// Runs the workflow once, or once at each screen size when it lists some (or the caller passes them).
export async function runWorkflow(root:string,app:Application,workflow:Workflow,options:RunOptions={}){
 validateApp(app);
 validateWorkflow(workflow);
 if(workflow.applicationId!==app.id)throw Error('Workflow application does not match configured application');
 if(options.only&&!workflow.steps.some(s=>s.action==='capture'&&s.name===options.only))throw Error('Unknown capture '+options.only);
 const base=resolve(root,'captures',app.id,workflow.id,stamp());
 const sizes=options.sizes?validateSizes(options.sizes):workflow.viewports;
 // A typo in a step's sizes would silently skip it everywhere, so check against the sizes about to run.
 if(sizes){const known=sizes.map(z=>z.name);for(const [i,step] of workflow.steps.entries())for(const n of step.sizes??[])if(!known.includes(n))throw Error('Step '+(i+1)+' is limited to size '+n+', but this run has '+known.join(', '))}
 if(!sizes)return runSingle(root,app,workflow,workflow.viewport||DEFAULT_VIEWPORT,base,options);
 await mkdir(base,{recursive:true});
 const m:any={version:1,applicationId:app.id,workflowId:workflow.id,workflowName:workflow.name,startedAt:new Date().toISOString(),status:'running',sizes:[]};
 const persist=async()=>{await writeJson(join(base,'manifest.json'),m);await sizesPage(base,m)};
 await persist();
 for(const {name,...viewport} of sizes){
  console.log('Size',name+':',viewport.width+'×'+viewport.height);
  const r=await runSingle(root,app,workflow,viewport,join(base,name),options,name);
  m.sizes.push({name,viewport,dir:name,status:r.manifest.status,captures:r.manifest.captures.length});
  await persist();
 }
 m.status=m.sizes.every((s:any)=>s.status==='complete')?'complete':m.sizes.some((s:any)=>s.status==='complete'||s.status==='partial')?'partial':'failed';
 m.finishedAt=new Date().toISOString();await persist();
 console.log('Sizes:',join(base,'index.html'),'—',m.status);
 return {dir:base,manifest:m};
}
async function sizesPage(dir:string,m:any){
 const rows=m.sizes.map((s:any)=>'<li><a href="'+esc(s.dir)+'/index.html">'+esc(s.name)+'</a> — '+esc(s.viewport.width+'×'+s.viewport.height)+' — '+s.captures+' screenshots — '+esc(s.status)+'</li>').join('');
 await writeFile(join(dir,'index.html'),`<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(m.workflowName)} — screen sizes</title><body style="font:15px system-ui,sans-serif;margin:24px"><h1>${esc(m.workflowName)}</h1><p>${esc(m.status)} · ${esc(m.startedAt)}</p><ul>${rows}</ul></body></html>`);
}
async function runSingle(root:string,app:Application,workflow:Workflow,viewport:Viewport,dir:string,options:RunOptions,sizeName?:string){
 const m:any={version:1,applicationId:app.id,workflowId:workflow.id,workflowName:workflow.name,startedAt:new Date().toISOString(),status:'running',viewport,captures:[],steps:[],blockedRequests:0};
 const persist=async()=>{await writeJson(join(dir,'manifest.json'),m);await gallery(dir,m)};
 let session:Awaited<ReturnType<typeof openApp>>|undefined;
 const masks=(page:Page,extra:string[]=[])=>[...[...(app.maskSelectors||[]),...(workflow.maskSelectors||[]),...extra].map(s=>page.locator(s)),...(workflow.maskText||[]).map(t=>page.getByText(t))];
 // What was on screen when a step failed, masked like any capture, with password fields always covered.
 async function failureShot(page:Page,index:number,extra:string[]=[]){
  const file='failed-step-'+index+'.png';
  try{await page.screenshot({path:join(dir,file),animations:'disabled',mask:[...masks(page,extra),page.locator('input[type=password]')],timeout:app.timeoutMs??12000});return file}catch{return undefined}
 }
 async function capture(page:Page,name:string,fullPage=true,extraMasks:string[]=[]){
  await waitForStable(page,app);
  await assertPage(page,app);
  const number=String(m.captures.length+1).padStart(3,'0'),file=number+'-'+slug(name)+'.png';
  const restore=fullPage?await expandPanels(page):async()=>{};
  try{await page.screenshot({path:join(dir,file),fullPage,animations:'disabled',mask:masks(page,extraMasks),timeout:app.timeoutMs??12000});}finally{await restore()}
  m.captures.push({name,file,url:page.url(),title:await page.title(),capturedAt:new Date().toISOString(),fullPage});
  console.log('Captured',file);
 }
 async function discover(context:BrowserContext,original:Page,step:any){
  const page=await context.newPage();page.on('dialog',d=>d.dismiss().catch(()=>{}));page.setDefaultTimeout(app.timeoutMs??12000);
  try{
   // Read links from the current rendered screen; open them in a separate tab.
   const selector=step.selector||'nav a[href], aside a[href], main a[href], [role=navigation] a[href], [role=main] a[href]';
   const links=async(p:Page)=>p.locator(selector).evaluateAll(els=>els.filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&!e.closest('[hidden],[aria-hidden=true]')}).map(e=>({href:(e as HTMLAnchorElement).href,label:(e as HTMLElement).innerText||e.getAttribute('aria-label')||'page'})));
   const seen=new Set([normalizeRoute(original.url(),step.sampleRecords!==false)]),queue:any[]=[];
   const add=async(p:Page,depth:number)=>{if(depth>(step.maxDepth??3))return;for(const l of await links(p)){const url=safeURL(app,l.href,p.url());if(!url)continue;const key=normalizeRoute(url,step.sampleRecords!==false);if(seen.has(key)||seen.size>=(step.maxPages??30)*4)continue;seen.add(key);queue.push({url,label:l.label,depth})}};
   await add(original,1);
   let count=0;
   while(queue.length&&count<(step.maxPages??30)){
    const next=queue.shift();
    try{await page.goto(next.url);await settle(page,app);await capture(page,step.name+'-'+next.label);count++;await add(page,next.depth+1)}catch(e){m.steps.push({index:'discovery',action:'discover',status:'failed',error:String((e as Error).message).slice(0,400)})}
   }
  }finally{await page.close()}
 }
 try{
  await persist();session=await openApp(app,viewport,options.headless??app.login.mode==='session',root);
  const {page,context}=session;
  for(const [i,step] of workflow.steps.entries()){
   const entry:any={index:i+1,action:step.action,status:'ok'};
   try{
    // A step limited to some sizes is skipped at other sizes, and in a run without named sizes.
    if(step.sizes&&!(sizeName&&step.sizes.includes(sizeName))){entry.status='skipped'}
    else if(step.action==='goto'||step.action==='click'||step.action==='wait')await navigate(page,app,step);
    else if(step.action==='capture'){if(!options.only||options.only===step.name)await capture(page,step.name,step.fullPage??true,step.masks);else entry.status='skipped'}
    else if(step.action==='discover'){if(!options.only)await discover(context,page,step);else entry.status='skipped'}
   }catch(e){entry.status='failed';entry.error=String((e as Error).message).slice(0,500);console.error('Step',i+1,entry.error);entry.screenshot=await failureShot(page,i+1,step.action==='capture'?step.masks:[])}
   m.steps.push(entry);m.blockedRequests=session.blocked();await persist();
   // A failed navigation invalidates following captures; stop rather than capture the wrong page.
   if(entry.status==='failed'&&['click','goto','wait'].includes(step.action))break;
   if(options.only&&step.action==='capture'&&step.name===options.only)break;
  }
  m.status=m.steps.some((s:any)=>s.status==='failed')?'partial':'complete';
 }catch(e){m.status='failed';m.steps.push({index:0,action:'session',status:'failed',error:String((e as Error).message).slice(0,500)});console.error('Run failed:',(e as Error).message)}
 finally{m.finishedAt=new Date().toISOString();if(session){m.blockedRequests=session.blocked();await session.close()}await persist()}
 console.log('Gallery:',join(dir,'index.html'),'—',m.status);
 return {dir,manifest:m};
}
