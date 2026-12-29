// Used by the GitHub Action (action.yml): snaps workflows at a "before" and an "after" address and compares them.
import {appendFile,readFile} from 'node:fs/promises';
import {basename,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {getApp,getWorkflow,withBaseUrl,runWorkflow,compareRuns,parseSize,type Comparison} from '../../core/src/index.ts';

// Reads "Before: https://…" and "After: https://…" lines, allowing list markers and bold. Comments, such as template hints, are ignored.
export function urlsFromBody(body:string):{before?:string;after?:string}{
 const text=body.replace(/<!--[\s\S]*?-->/g,'');
 const find=(label:string)=>new RegExp('^[ \\t>*_-]*'+label+'[ \\t*_]*:[ \\t*_]*<?(https?://[^\\s<>)*]+)','im').exec(text)?.[1];
 return {before:find('before'),after:find('after')};
}
// Whoever writes the pull request picks the addresses and the test password is typed there, so only listed hosts are opened.
// "*.example.com" matches any subdomain, but not example.com itself.
export function checkHost(url:string,allowed:string[]):string{
 if(!URL.canParse(url))throw Error('Not a full URL: '+url);
 const u=new URL(url),host=u.hostname;
 if(!/^https?:$/.test(u.protocol)||u.username||u.password)throw Error('Addresses must be HTTP(S) without credentials');
 if(!allowed.some(a=>a.startsWith('*.')?host.endsWith(a.slice(1).toLowerCase())&&host.length>a.length-1:host===a.toLowerCase()))throw Error(host+' is not in allowed-hosts');
 return u.href;
}
const list=(value?:string)=>(value??'').split(/[\s,]+/).filter(Boolean);
const cell=(value:string)=>value.replace(/[\\|`<>\[\]]/g,'\\$&').replace(/\s+/g,' ');

export async function beforeAfter(env:NodeJS.ProcessEnv):Promise<number>{
 const append=async(path:string|undefined,text:string)=>{if(path)await appendFile(path,text+'\n')};
 const say=async(text:string)=>{console.log(text);await append(env.GITHUB_STEP_SUMMARY,text)};
 const root=resolve(env.INPUT_ROOT||'.'),workflows=list(env.INPUT_WORKFLOWS),allowed=list(env.INPUT_ALLOWED_HOSTS);
 if(!workflows.length)throw Error('workflows is required');
 if(!allowed.length)throw Error('allowed-hosts is required');
 const event=env.GITHUB_EVENT_PATH?JSON.parse(await readFile(env.GITHUB_EVENT_PATH,'utf8')):{};
 const fromBody=urlsFromBody(event.pull_request?.body??'');
 const before=env.INPUT_BEFORE_URL||fromBody.before,after=env.INPUT_AFTER_URL||fromBody.after;
 await say('## Before and after snapshots\n');
 if(!before&&!after){await say('Skipped: add `Before: https://…` and `After: https://…` lines to the pull request description to get snapshots.');return 0}
 if(!before||!after)throw Error('The pull request has only one address; it needs both a "Before:" and an "After:" line');
 const urls=[checkHost(before,allowed),checkHost(after,allowed)] as const;
 const sizes=list(env.INPUT_SIZES).map(parseSize);
 // Check every workflow before opening a browser.
 const jobs=[];
 for(const id of workflows){
  const workflow=await getWorkflow(root,id),app=await getApp(root,workflow.applicationId);
  if(app.login.mode==='session'||app.login.mode==='manual')throw Error(app.id+' uses a sign-in made by hand in a browser, which a pipeline does not have; set login.mode to credentials or none');
  jobs.push({workflow,apps:urls.map(url=>withBaseUrl(app,url))});
 }
 await append(env.GITHUB_OUTPUT,'captures='+resolve(root,'captures'));
 await say('Before: '+urls[0]+'  \nAfter: '+urls[1]+'\n');
 const rows:string[]=[],problems:string[]=[];let differs=false;
 for(const {workflow,apps} of jobs){
  const names:string[]=[];
  for(const [i,app] of apps.entries()){
   const r=await runWorkflow(root,app,workflow,{headless:true,sizes:sizes.length?sizes:undefined});
   names.push(basename(r.dir));
   if(r.manifest.status!=='complete')problems.push(workflow.id+': the '+(i?'after':'before')+' run did not finish ('+r.manifest.status+'); its gallery shows where it stopped');
  }
  const c:Comparison=await compareRuns(root,workflow.applicationId,workflow.id,{from:names[0],to:names[1]});
  differs||=c.changed;
  for(const s of c.sizes)for(const shot of s.captures){
   if(shot.status==='unreadable')problems.push(workflow.id+': could not read the screenshots of '+shot.name);
   rows.push('| '+[workflow.id,s.size||'default',cell(shot.name),shot.status==='changed'?shot.percent+'% of pixels differ':shot.status].join(' | ')+' |');
  }
 }
 if(rows.length)await say('| Workflow | Size | Screenshot | Result |\n|---|---|---|---|\n'+rows.join('\n')+'\n');
 for(const p of problems)await say('- **Problem:** '+cell(p));
 if(!problems.length&&!differs)await say('Nothing looks different. The workflow may not reach the screen that was fixed.');
 await say('\nThe images and the side-by-side report are in this run\'s artifact: open `compare/…/index.html`.');
 return problems.length?1:0;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 beforeAfter(process.env).then(code=>{process.exitCode=code},async e=>{
  const message=(e as Error).message;console.error('Snapshot:',message);
  if(process.env.GITHUB_STEP_SUMMARY)await appendFile(process.env.GITHUB_STEP_SUMMARY,'\n**Failed:** '+cell(message)+'\n');
  process.exitCode=1;
 });
}
