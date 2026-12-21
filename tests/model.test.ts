import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, readdir, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validateApp,validateWorkflow,validId,assertId,slug,getApp,getWorkflow,writeJson,json,safeURL,safeLabel,normalizeRoute,type Application,type Workflow} from '../packages/core/src/index.ts';

const app:Application={id:'demo',name:'Demo',baseUrl:'https://demo.test/app/',login:{mode:'none'},scopePath:'/app'};
const w:Workflow={id:'overview',name:'Overview',applicationId:'demo',steps:[{action:'capture',name:'Overview'}]};
test('identifiers reject paths, uppercase and unreasonable lengths',()=>{
 for(const v of ['../escape','/absolute','a/b','Uppercase','',null,42,'a'.repeat(81)]){assert.equal(validId(v),false);assert.throws(()=>assertId(v))}
 assert.equal(validId('campaign_123-details'),true);
});
test('capture names become bounded filesystem-safe slugs',()=>{
 assert.equal(slug('  Campaign / Page Builder  '),'campaign-page-builder');
 assert.equal(slug('...'),'capture');assert.equal(slug('a'.repeat(130)).length,100);
});
test('application schema rejects unsupported authentication and unsafe URLs',()=>{
 for(const invalid of [{...app,baseUrl:'file:///tmp'},{...app,baseUrl:'https://user:password@demo.test'},{...app,login:{mode:'invalid'}},{...app,scopePath:'//bad'},{...app,name:''},{...app,login:{mode:'credentials',usernameEnv:'USER'}}])assert.throws(()=>validateApp(invalid as Application));
 assert.equal(validateApp({...app,login:{mode:'credentials',usernameEnv:'USER',passwordEnv:'PASS',usernameSelector:'#u',passwordSelector:'#p',submitSelector:'#go'}}).login.mode,'credentials');
});
test('workflow rejects invalid viewport, action, missing capture and step parameters',()=>{
 const cases:unknown[]=[{...w,name:''},{...w,viewport:{width:319,height:1080}},{...w,viewport:{width:1920,height:1080,deviceScaleFactor:4}},{...w,steps:[]},{...w,steps:[{action:'goto',path:'/'}]},{...w,steps:[{action:'click',target:{css:'a',index:-1}},...w.steps]},{...w,steps:[{action:'wait',ms:60001},...w.steps]},{...w,steps:[{action:'wait'},...w.steps]},{...w,steps:[{action:'discover',name:'pages',maxDepth:9}]},{...w,steps:[{action:'discover',name:'pages',maxPages:0}]},{...w,steps:[{action:'nonsense'}]},{...w,steps:[{action:'goto',path:''},...w.steps]}];
 for(const item of cases)assert.throws(()=>validateWorkflow(item as Workflow));
 assert.equal(validateWorkflow({...w,steps:[{action:'goto',path:'/app'},{action:'wait',selector:'main',state:'visible'},{action:'wait',ms:50},{action:'discover',name:'pages',maxPages:3,maxDepth:2},...w.steps]}).steps.length,5);
});
test('URL guard handles encoded paths, scope, secrets, external links and exclusions',()=>{
 for(const url of ['/app/delete','/app/%64elete','/app/clients?access_token=x','/app/clients?sessionId=x','/app/clients?password=x','/app/%ZZ','//another.test/app','/app2','javascript:alert(1)','https://u:p@demo.test/app'])assert.equal(safeURL(app,url),null,url);
 assert.equal(safeURL({...app,excludePaths:['/app/private']},'/app/private/a'),null);
 assert.equal(safeURL(app,'campaigns/12','https://demo.test/app/clients/'), 'https://demo.test/app/clients/campaigns/12');
 assert.equal(safeURL(app,'/app/clients?sort=name#settings'),'https://demo.test/app/clients?sort=name#settings');
 assert.equal(safeLabel('SIGN OUT'),false);assert.equal(safeLabel('delete-campaign'),false);assert.equal(safeLabel('Page Builder'),true);
});
test('route families keep query, hash and nested screen distinctions',()=>{
 const x='https://demo.test/app/clients/';
 assert.equal(normalizeRoute(x+'f47ac10b-58cc-4372-a567-0e02b2c3d479/campaigns/12/form-builder'),normalizeRoute(x+'42/campaigns/99/form-builder'));
 assert.notEqual(normalizeRoute(x+'12?tab=one'),normalizeRoute(x+'99?tab=two'));
 assert.notEqual(normalizeRoute(x+'12#one'),normalizeRoute(x+'99#two'));
});
test('JSON storage replaces atomically, validates application and workflow identity',async()=>{
 const root=await mkdtemp(join(tmpdir(),'snapshot-model-'));
 try{
  await writeJson(join(root,'applications.json'),{applications:[app]});
  await writeJson(join(root,'workflows','overview.json'),w);
  assert.deepEqual(await getApp(root,'demo'),app);assert.deepEqual(await getWorkflow(root,'overview'),w);
  await assert.rejects(getApp(root,'unknown'),/Unknown application/);
  await assert.rejects(getWorkflow(root,'../bad'),/IDs must/);
  await writeJson(join(root,'workflows','overview.json'),{...w,id:'other'});
  await assert.rejects(getWorkflow(root,'overview'),/filename and id/);
  await writeJson(join(root,'workflows','overview.json'),w);
  assert.deepEqual(await readdir(join(root,'workflows')),['overview.json']);
  await writeFile(join(root,'invalid.json'),'{');
  await assert.rejects(json(join(root,'invalid.json')));
 }finally{await rm(root,{recursive:true,force:true})}
});

test('screen sizes are validated and parsed from the command line',async()=>{
 const {validateSizes,parseSize,pickRun}=await import('../packages/core/src/index.ts');
 assert.deepEqual(parseSize('mobile=390x844@2'),{name:'mobile',width:390,height:844,deviceScaleFactor:2});
 assert.deepEqual(parseSize('tablet=768x1024'),{name:'tablet',width:768,height:1024});
 for(const bad of ['mobile','390x844','Mobile=390x844','m=100x100','m=390x844@9','m=390 x 844'])assert.throws(()=>parseSize(bad));
 assert.throws(()=>validateSizes([]),/1 to 6/);
 assert.throws(()=>validateSizes([{name:'a',width:800,height:600},{name:'a',width:400,height:600}]),/Duplicate/);
 assert.throws(()=>validateSizes([{name:'compare',width:800,height:600}]),/not allowed/);
 assert.throws(()=>validateSizes(Array.from({length:7},(_,i)=>({name:'s'+i,width:800,height:600}))),/1 to 6/);
 assert.equal(pickRun(['a','b','c'],undefined,'latest'),'c');assert.equal(pickRun(['a','b','c'],undefined,'previous'),'b');
 assert.equal(pickRun(['a','b','c'],'a','previous'),'a');
 assert.throws(()=>pickRun(['a'],undefined,'previous'),/at least two/);assert.throws(()=>pickRun([],undefined,'latest'),/at least one/);
});

test('a step may be limited to named sizes',()=>{
 const base={id:'w',name:'W',applicationId:'demo'};
 const ok:Workflow={...base,steps:[{action:'click',target:{css:'button'},sizes:['phone','tablet']},{action:'capture',name:'a'}]};
 assert.doesNotThrow(()=>validateWorkflow(ok));
 for(const sizes of [[],'phone',['Phone'],[1]])assert.throws(()=>validateWorkflow({...ok,steps:[{action:'click',target:{css:'button'},sizes:sizes as any},{action:'capture',name:'a'}]}),/Step 1: .*size/);
});
