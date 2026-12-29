#!/usr/bin/env node
import { resolve } from 'node:path';
import { mkdir, readdir, access } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { getApp,withBaseUrl,getWorkflow,writeJson,json,assertId,validateApp,validateWorkflow,runWorkflow,recordWorkflow,compareRuns,listRuns,parseSize,loginSession,sessionStatus,removeSession, type Application,type Workflow,type Config } from '../../core/src/index.ts';

const help=`Snapshot Studio
  npm run snapshot -- init [app-id]
  npm run snapshot -- list
  npm run snapshot -- login <app-id>
  npm run snapshot -- auth-status <app-id>
  npm run snapshot -- logout <app-id>
  npm run snapshot -- record <app-id> <workflow-id> [--append|--replace]
  npm run snapshot -- validate <workflow-id>
  npm run snapshot -- run <workflow-id> [--headless|--headed] [--only <capture-name>] [--size name=WxH[@scale]]... [--base-url <url>]
  npm run snapshot -- run-all <app-id> [--headless|--headed] [--base-url <url>]
  npm run snapshot -- runs <workflow-id>
  npm run snapshot -- compare <workflow-id> [--from <run>] [--to <run>] [--size <name>] [--tolerance <0-255>]
    Exits 0 when nothing differs, 1 when something does, 2 when it could not compare
Options: --root <directory> (default current directory), --help
`;
// compare exits with 1 for differences, so its errors, including a mistyped option, need a code of their own.
const fail=(e:unknown,command?:string):never=>{console.error('Snapshot:',(e as Error).message);process.exit(command==='compare'?2:1)};
const parse=()=>parseArgs({args:process.argv.slice(2),allowPositionals:true,options:{'base-url':{type:'string'},root:{type:'string'},headless:{type:'boolean'},headed:{type:'boolean'},replace:{type:'boolean'},append:{type:'boolean'},only:{type:'string'},size:{type:'string',multiple:true},from:{type:'string'},to:{type:'string'},tolerance:{type:'string'},help:{type:'boolean',short:'h'}}});
let parsed:ReturnType<typeof parse>;
try{parsed=parse()}catch(e){fail(e,process.argv.find(a=>a==='compare'))}
const {positionals,values}=parsed!;
const [cmd,id,workflowId]=positionals;
const root=resolve(values.root||process.cwd());
try{process.loadEnvFile(resolve(root,'.env'))}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')fail(e,cmd)}
if(values.headless&&values.headed)fail(Error('Use either --headless or --headed, not both'),cmd);
if(values['base-url']!==undefined&&cmd!=='run'&&cmd!=='run-all')fail(Error('--base-url works with run and run-all only'),cmd);
const exist=async(p:string)=>{try{await access(p);return true}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return false;throw e}};
async function names(){const dir=resolve(root,'workflows');if(!await exist(dir))return [];return (await readdir(dir)).filter(n=>/^[a-z0-9][a-z0-9_-]*\.json$/.test(n)).map(n=>n.slice(0,-5)).sort()}
async function main(){
 if(!cmd||values.help||cmd==='help'){console.log(help);return}
 if(cmd==='init'){
  const appId=id??'app';assertId(appId);
  // An existing configuration is kept, so the starter workflow has to point at an app it defines.
  const configPath=resolve(root,'applications.json');
  const existing=await exist(configPath)?(await json<Config>(configPath)).applications.map(a=>a.id):[];
  if(id&&existing.length&&!existing.includes(id))throw Error('applications.json already exists without '+id+'; add it there, or use another --root');
  const appName=appId.split(/[-_]/).filter(Boolean).map(part=>part[0]!.toUpperCase()+part.slice(1)).join(' ');
  const app:Application={id:appId,name:appName,baseUrl:'https://app.example.com/',startPath:'/',login:{mode:'session',readySelector:'nav'},scopePath:'/',settleMs:700,timeoutMs:12000,excludePaths:[],readOnlyPostPaths:[],maskSelectors:[]};
  const w:Workflow={id:'dashboard',name:'Dashboard',applicationId:existing[0]&&!existing.includes(appId)?existing[0]:appId,viewport:{width:1920,height:1080,deviceScaleFactor:2},steps:[{action:'capture',name:'dashboard',fullPage:false}]};
  await mkdir(resolve(root,'workflows'),{recursive:true});
  for(const [path,obj] of [[resolve(root,'applications.json'),{applications:[app]}],[resolve(root,'workflows/dashboard.json'),w]] as const){if(await exist(path))console.log('Already exists:',path);else{await writeJson(path,obj);console.log('Created:',path)}}
  console.log('Edit applications.json before running.');return
 }
 if(cmd==='list'){for(const name of await names()){try{const w=await getWorkflow(root,name);console.log(name+' — '+w.applicationId+' — '+w.steps.length+' steps')}catch(e){console.error(name+': '+(e as Error).message);process.exitCode=1}}return}
 if(cmd==='login'||cmd==='auth-status'||cmd==='logout'){
  if(!id)throw Error('Application ID required');
  const app=await getApp(root,id);
  if(new URL(app.baseUrl).hostname==='app.example.com')throw Error('Set your real URL in applications.json');
  if(cmd==='login'){await loginSession(root,app);console.log('Saved local authentication for',id);return}
  if(cmd==='auth-status'){await sessionStatus(root,app);console.log('Authenticated session verified for',id);return}
  console.log(await removeSession(root,app)?'Local authentication removed':'No saved local authentication',id);return
 }
 if(cmd==='record'){if(!id||!workflowId)throw Error('Usage: record <app-id> <workflow-id>');const app=await getApp(root,id);if(new URL(app.baseUrl).hostname==='app.example.com')throw Error('Set your real URL in applications.json');await recordWorkflow(root,app,workflowId,!!values.replace,undefined,!!values.append);return}
 if(cmd==='validate'){const w=await getWorkflow(root,id);await getApp(root,w.applicationId);console.log('Valid:',w.id);return}
 if(cmd==='run'){
  const sizes=values.size?.map(parseSize);
  const w=await getWorkflow(root,id), app=withBaseUrl(await getApp(root,w.applicationId),values['base-url']);
  if(new URL(app.baseUrl).hostname==='app.example.com')throw Error('Set your real URL in applications.json');
  const result=await runWorkflow(root,app,w,{headless:values.headed?false:values.headless,only:values.only,sizes});
  if(result.manifest.status!=='complete')process.exitCode=1;return
 }
 if(cmd==='runs'){const w=await getWorkflow(root,id);const runs=await listRuns(root,w.applicationId,w.id);console.log(runs.length?runs.join('\n'):'No runs yet');return}
 if(cmd==='compare'){
  const w=await getWorkflow(root,id);
  const tolerance=values.tolerance===undefined?undefined:Number(values.tolerance);
  if(tolerance!==undefined&&(!Number.isInteger(tolerance)||tolerance<0||tolerance>255))throw Error('--tolerance must be a whole number from 0 to 255');
  const r=await compareRuns(root,w.applicationId,w.id,{from:values.from,to:values.to,size:values.size?.[0],tolerance});
  for(const s of r.sizes){if(s.status!=='compared')console.log((s.size||'size')+': '+s.status+' in the later run');for(const c of s.captures)console.log((s.size?s.size+' / ':'')+c.name+': '+(c.status==='changed'?c.percent+'% of pixels differ':c.status))}
  console.log(r.changed?'Differences found:':'No differences:',r.dir+'/index.html');if(r.sizes.some(s=>s.captures.some(c=>c.status==='unreadable')))throw Error('Some screenshots could not be read, so the comparison is incomplete');
  if(r.changed)process.exitCode=1;return
 }
 if(cmd==='run-all'){
  if(!id)throw Error('Application ID required');const app=withBaseUrl(await getApp(root,id),values['base-url']);
  if(new URL(app.baseUrl).hostname==='app.example.com')throw Error('Set your real URL in applications.json');
  let count=0;
  for(const name of await names()){const w=await getWorkflow(root,name);if(w.applicationId!==id)continue;count++;const r=await runWorkflow(root,app,w,{headless:values.headed?false:values.headless});if(r.manifest.status!=='complete')process.exitCode=1}
  if(!count)throw Error('No workflows for '+id);return
 }
 throw Error('Unknown command: '+cmd);
}
main().catch(e=>fail(e,cmd));
