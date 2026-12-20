import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, rm, readdir, access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import { runWorkflow,openApp,installRecorder,recordWorkflow,DEFAULT_VIEWPORT,getWorkflow,loginSession,sessionStatus,removeSession,loadSession,sessionPath,type Application,type Workflow,type Step } from '../../packages/core/src/index.ts';
import {startFixture} from './fixture.ts';
import type {Page} from 'playwright';

const testRoot=resolve(process.env.SNAPSHOT_TEST_OUTPUT||join(tmpdir(),'snapshot-studio-test-artifacts'));
async function usingFixture(fn:(f:Awaited<ReturnType<typeof startFixture>>,root:string)=>Promise<void>){
 const f=await startFixture();await mkdir(testRoot,{recursive:true});const root=await mkdtemp(join(testRoot,'run-'));
 process.env.SNAPSHOT_FIXTURE_USER=f.user;process.env.SNAPSHOT_FIXTURE_PASSWORD=f.password;
 let passed=false;
 try{await fn(f,root);passed=true}finally{
  delete process.env.SNAPSHOT_FIXTURE_USER;delete process.env.SNAPSHOT_FIXTURE_PASSWORD;
  await f.close();
  if(passed)await rm(root,{recursive:true,force:true});else console.log('Test artifacts retained:',root);
 }
}
const click=(id:string,index?:number):Step=>({action:'click',target:{css:'[data-testid='+id+']',index}});
const capture=(name:string):Step=>({action:'capture',name,fullPage:false});
const workflow=(steps:Step[]):Workflow=>({id:'campaign',name:'Campaign',applicationId:'fixture',viewport:{width:800,height:600,deviceScaleFactor:2},steps});
const toCampaign=[click('clients'),click('client-row',0),click('campaign-row',0)];
const pngSize=async(path:string)=>{const b=await readFile(path);assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');return {width:b.readUInt32BE(16),height:b.readUInt32BE(20)}};

test('authenticated nested replay, async tab state, modal, screenshot dimensions and HTTP guard',async()=>usingFixture(async(f,root)=>{
 const r=await runWorkflow(root,f.app,workflow([capture('dashboard'),...toCampaign,capture('campaign'),click('tokens'),{action:'wait',selector:'#loaded'},capture('AI Tokens'),click('details'),{action:'wait',selector:'dialog[open]'},capture('details'),click('close-dialog'),click('preview'),{action:'wait',ms:150},click('builder'),capture('builder')]),{headless:true});
 assert.equal(r.manifest.status,'complete');
 assert.deepEqual(r.manifest.captures.map((c:any)=>c.name),['dashboard','campaign','AI Tokens','details','builder']);
 assert.equal(r.manifest.captures[1].url,r.manifest.captures[2].url);
 assert.equal(r.manifest.captures[4].title,'Page Builder');
 assert.equal(f.counters.login,1);assert.equal(f.counters.mutation,0);assert.equal(f.counters.readOnly,1);assert(r.manifest.blockedRequests>=1);
 for(const c of r.manifest.captures)assert.deepEqual(await pngSize(join(r.dir,c.file)),{width:1600,height:1200});
 const manifest=await readFile(join(r.dir,'manifest.json'),'utf8');
 assert(!manifest.includes(f.password));assert(!manifest.includes(f.user));assert(!manifest.includes('fixture_session'));
 assert.match(await readFile(join(r.dir,'index.html'),'utf8'),/AI Tokens/);
}));
test('single-capture mode replays prerequisites and skips other snapshots',async()=>usingFixture(async(f,root)=>{
 const r=await runWorkflow(root,f.app,workflow([capture('home'),...toCampaign,capture('campaign'),click('builder'),capture('builder'),capture('later')]),{headless:true,only:'builder'});
 assert.equal(r.manifest.status,'complete');assert.equal(r.manifest.captures.length,1);
 assert.equal(r.manifest.captures[0].file,'001-builder.png');assert.equal(r.manifest.captures[0].title,'Page Builder');
 assert.equal(r.manifest.steps.filter((x:any)=>x.status==='skipped').length,2);
 assert.equal((await readdir(r.dir)).filter(n=>n.endsWith('.png')).length,1);
}));
test('discovery samples record families, skips hidden and unsafe links, leaves original page intact',async()=>usingFixture(async(f,root)=>{
 const r=await runWorkflow(root,f.app,workflow([click('clients'),{action:'discover',name:'sample',selector:'main a[href]',maxPages:10,maxDepth:4,sampleRecords:true},capture('original')]),{headless:true});
 assert.equal(r.manifest.status,'complete');
 const urls=r.manifest.captures.map((c:any)=>new URL(c.url).pathname);
 assert.deepEqual(urls,['/clients/12','/clients/12/campaigns/43','/clients/12/campaigns/43/builder','/clients']);
 assert.equal(f.counters.destructiveGet,0);
}));
test('failed click stops downstream screenshots and preserves a partial report',async()=>usingFixture(async(f,root)=>{
 const r=await runWorkflow(root,f.app,workflow([capture('home'),click('does-not-exist'),capture('wrong-screen')]),{headless:true});
 assert.equal(r.manifest.status,'partial');assert.equal(r.manifest.captures.length,1);
 assert.equal(r.manifest.steps.at(-1).status,'failed');
 assert.match(await readFile(join(r.dir,'index.html'),'utf8'),/Failed steps/);
}));
test('destructive click and expired login halt replay without capturing unsafe content',async()=>usingFixture(async(f,root)=>{
 const blocked=await runWorkflow(root,f.app,workflow([...toCampaign,click('delete'),capture('unsafe')]),{headless:true});
 assert.equal(blocked.manifest.status,'partial');assert.equal(blocked.manifest.captures.length,0);assert.equal(f.counters.destructiveGet,0);
 const expired=await runWorkflow(root,f.app,workflow([{action:'goto',path:'/expired'},capture('expired')]),{headless:true});
 assert.equal(expired.manifest.status,'partial');assert.equal(expired.manifest.captures.length,0);
 assert.match(expired.manifest.steps.at(-1).error,/Authentication required/);
}));
test('missing credentials and manual authentication fail cleanly in headless mode',async()=>usingFixture(async(f,root)=>{
 delete process.env.SNAPSHOT_FIXTURE_PASSWORD;
 const r=await runWorkflow(root,f.app,workflow([capture('home')]),{headless:true});
 assert.equal(r.manifest.status,'failed');assert.equal(r.manifest.captures.length,0);
 assert.match(r.manifest.steps[0].error,/Missing configured username\/password/);
 const manual=await runWorkflow(root,{...f.app,login:{mode:'manual'}},workflow([capture('home')]),{headless:true});
 assert.equal(manual.manifest.status,'failed');assert.match(manual.manifest.steps[0].error,/Manual login must run headed/);
}));
test('recorder captures stable selectors across navigations and ignores destructive clicks',async()=>usingFixture(async(f)=>{
 const s=await openApp(f.app,DEFAULT_VIEWPORT,true);
 const events:any[]=[];
 try{
  await s.context.exposeBinding('__snapshotRecordClick',(_source,event)=>{events.push(event)});
  await s.context.addInitScript(installRecorder);await s.page.evaluate(installRecorder);
  await s.page.getByTestId('clients').click();
  await s.page.getByTestId('client-row').nth(0).click();
  await s.page.getByTestId('campaign-row').click();
  await s.page.getByTestId('tokens').click();
  await s.page.getByTestId('delete').click();
  await s.page.waitForTimeout(150);
  assert.deepEqual(events.map(x=>x.target.css),['[data-testid="clients"]','[data-testid="client-row"]','[data-testid="campaign-row"]','[data-testid="tokens"]']);
  assert.equal(events[1].target.index,0);assert.equal(f.counters.destructiveGet,0);
  assert.match(s.page.url(),/campaigns\/43$/);
 }finally{await s.browser.close()}
}));


test('complete recorder lifecycle: capture names, delay, selector events, save and replay',async()=>usingFixture(async(f,root)=>{
 const pages:Page[]=[];
 const commands:(string|((p:Page)=>Promise<string>))[]=[
  'unknown-command','capture','wait bananas','wait -1','wait 60001','wait 50',
  'capture home','capture home',
  async p=>{await p.getByTestId('clients').click();return 'capture clients'},
  async p=>{await p.getByTestId('client-row').nth(0).click();await p.getByTestId('campaign-row').click();return 'capture campaign'},
  async p=>{
   await p.evaluate(async()=>{
    const binding=(window as any).__snapshotRecordClick;
    await binding({target:{css:'   '},label:'empty target'});
    await binding({target:{css:'a',index:-1},label:'invalid position'});
    await binding({target:{css:'a',expectedText:123},label:'invalid text'});
    await binding({target:{css:'a'},label:'Delete campaign'});
    await binding({target:{css:'a'},label:123});
   });
   await p.getByTestId('tokens').click();await p.locator('#loaded').waitFor({state:'visible'});return 'capture AI Tokens';
  },'done'
 ];
 let index=0;
 await recordWorkflow(root,f.app,'recorded-campaign',false,{headless:true,question:async(_prompt,p)=>{
  pages.push(p);const next=commands[index++];assert.notEqual(next,undefined,'Unexpected extra prompt');
  return typeof next==='function'?next(p):next as string;
 }});
 assert(pages.at(-1)?.isClosed());
 const recorded=await getWorkflow(root,'recorded-campaign');
 assert.deepEqual(recorded.steps.map(s=>s.action),['capture','wait','capture','click','capture','click','click','capture','click','capture']);
 assert.deepEqual(recorded.steps.filter(s=>s.action==='capture').map(s=>s.name),['dashboard','home','clients','campaign','AI Tokens']);
 const first=recorded.steps[1];assert(first.action==='wait');assert.equal(first.ms,50);
 const selected=recorded.steps.find(s=>s.action==='click'&&s.target.css.includes('client-row'));
 assert(selected?.action==='click');assert.equal(selected.target.index,0);
 const r=await runWorkflow(root,f.app,recorded,{headless:true});
 assert.equal(r.manifest.status,'complete');assert.deepEqual(r.manifest.captures.map((c:any)=>c.name),['dashboard','home','clients','campaign','AI Tokens']);
 assert.equal(f.counters.mutation,0);
}));

test('discard, overwrite protection and explicit replacement preserve workflow files correctly',async()=>usingFixture(async(f,root)=>{
 const pages:Page[]=[];
 const drive=(commands:string[])=>({headless:true,question:async(_prompt:string,p:Page)=>{pages.push(p);const next=commands.shift();assert(next!==undefined);return next}});
 await recordWorkflow(root,f.app,'discarded',false,drive(['capture temporary','discard']));
 assert(pages.at(-1)?.isClosed());await assert.rejects(access(join(root,'workflows','discarded.json')));
 await recordWorkflow(root,f.app,'existing',false,drive(['capture first','done']));
 const original=await readFile(join(root,'workflows','existing.json'),'utf8');
 const logins=f.counters.login;
 await assert.rejects(recordWorkflow(root,f.app,'existing',false,drive(['capture unwanted','done'])),/Workflow already exists/);
 assert.equal(f.counters.login,logins);assert.equal(await readFile(join(root,'workflows','existing.json'),'utf8'),original);
 await recordWorkflow(root,f.app,'existing',true,drive(['capture discarded replacement','discard']));
 assert.equal(await readFile(join(root,'workflows','existing.json'),'utf8'),original);
 await recordWorkflow(root,f.app,'existing',true,drive(['capture replaced','done']));
 const updated=await getWorkflow(root,'existing');assert.deepEqual(updated.steps,[{action:'capture',name:'replaced'}]);
}));

test('invalid completion and interrupted recording close the browser without saving',async()=>usingFixture(async(f,root)=>{
 const pages:Page[]=[];
 const empty=['done','discard'];
 await recordWorkflow(root,f.app,'empty',false,{headless:true,question:async(_prompt,p)=>{pages.push(p);return empty.shift()!}});
 assert.equal(empty.length,0,'done without a capture keeps recording');
 assert(pages.at(-1)?.isClosed());await assert.rejects(access(join(root,'workflows','empty.json')));
 await assert.rejects(recordWorkflow(root,f.app,'interrupted',false,{headless:true,question:async(_prompt,p)=>{pages.push(p);throw Error('Simulated input interruption')}}),/Simulated input interruption/);
 assert(pages.at(-1)?.isClosed());await assert.rejects(access(join(root,'workflows','interrupted.json')));
}));

test('interactive login persists a scoped session for repeated headless runs and detects expiry',async()=>usingFixture(async(f,root)=>{
 const previous=process.env.SNAPSHOT_HOME;process.env.SNAPSHOT_HOME=join(root,'private-auth-home');
 const app:Application={...f.app,login:{mode:'session',url:'/login',readySelector:'#ready'}};
 try{
  const absent=await runWorkflow(root,app,workflow([capture('missing')]),{headless:true});
  assert.equal(absent.manifest.status,'failed');assert.match(absent.manifest.steps[0].error,/No saved session/);
  // The driver exercises the same interactive login lifecycle using synthetic fixture credentials.
  await loginSession(root,app,{headless:true,authenticate:async p=>{
   await p.locator('#username').fill(f.user);await p.locator('#password').fill(f.password);await p.locator('#sign-in').click();
  }});
  assert.equal(f.counters.login,1);assert.equal(await sessionStatus(root,app),true);
  assert((await loadSession(root,app)).cookies.some(c=>c.name==='fixture_session'));
  for(let i=0;i<2;i++){
   const r=await runWorkflow(root,app,workflow([...toCampaign,capture('campaign')]));
   assert.equal(r.manifest.status,'complete');assert.equal(r.manifest.captures.length,1);
   const manifest=await readFile(join(r.dir,'manifest.json'),'utf8');assert(!manifest.includes('fixture_session'));assert(!manifest.includes(f.password));
  }
  assert.equal(f.counters.login,1,'saved session is reused without form login');
  const renewApp:Application={...app,login:{...app.login,sessionRefreshUrls:['https://auth.example.test/token']}};
  const savedAt=async()=>JSON.parse(await readFile(sessionPath(root,app),'utf8')).savedAt as string;
  const before=await savedAt();await new Promise(r=>setTimeout(r,20));
  assert.equal(await sessionStatus(root,renewApp),true);assert((await savedAt())>before,'verified session is saved again');
  const kept=await savedAt();
  const signedOut=await runWorkflow(root,renewApp,workflow([capture('first'),{action:'goto',path:'/expired'}]));
  assert.equal(signedOut.manifest.status,'partial');assert((await savedAt())>kept);
  assert((await loadSession(root,app)).cookies.some(c=>c.name==='fixture_session'),'signed-out state never replaces the saved session');
  await loginSession(root,app,{headless:true,authenticate:async p=>{await p.locator('#username').fill(f.user);await p.locator('#password').fill(f.password);await p.locator('#sign-in').click()}});
  const expired=await runWorkflow(root,app,workflow([{action:'goto',path:'/expired'},capture('unsafe')]));
  assert.equal(expired.manifest.status,'partial');assert.equal(expired.manifest.captures.length,0);
  await assert.rejects(sessionStatus(root,app),/Cannot verify saved login/);
  assert.equal(await removeSession(root,app),true);
  await assert.rejects(sessionStatus(root,app),/No saved session/);
 }finally{if(previous===undefined)delete process.env.SNAPSHOT_HOME;else process.env.SNAPSHOT_HOME=previous}
}));
