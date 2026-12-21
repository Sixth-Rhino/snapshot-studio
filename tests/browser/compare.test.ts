import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,readdir,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runWorkflow,compareRuns,listRuns,type Workflow} from '../../packages/core/src/index.ts';
import {startFixture} from './fixture.ts';

const pngSize=async(path:string)=>{const b=await readFile(path);return {width:b.readUInt32BE(16),height:b.readUInt32BE(20)}};
const flow:Workflow={id:'lists',name:'Lists',applicationId:'fixture',viewport:{width:500,height:400},steps:[{action:'goto',path:'/'},{action:'capture',name:'home',fullPage:false},{action:'goto',path:'/list'},{action:'capture',name:'list',fullPage:false}]};

test('one run at several screen sizes, then a comparison that finds only what changed',async()=>{
 const f=await startFixture(),root=await mkdtemp(join(tmpdir(),'snapshot-compare-'));
 process.env.SNAPSHOT_FIXTURE_USER=f.user;process.env.SNAPSHOT_FIXTURE_PASSWORD=f.password;
 const sized:Workflow={...flow,viewports:[{name:'desktop',width:800,height:500},{name:'mobile',width:400,height:700,deviceScaleFactor:2}]};
 try{
  const first=await runWorkflow(root,f.app,sized,{headless:true});
  assert.equal(first.manifest.status,'complete');
  assert.deepEqual(first.manifest.sizes.map((s:any)=>s.name),['desktop','mobile']);
  assert.deepEqual(await pngSize(join(first.dir,'desktop','001-home.png')),{width:800,height:500});
  assert.deepEqual(await pngSize(join(first.dir,'mobile','001-home.png')),{width:800,height:1400});
  assert.match(await readFile(join(first.dir,'index.html'),'utf8'),/mobile\/index\.html/);

  await assert.rejects(compareRuns(root,'fixture','lists'),/at least two runs/);
  const same=await runWorkflow(root,f.app,sized,{headless:true});
  const unchanged=await compareRuns(root,'fixture','lists');
  assert.equal(unchanged.changed,false);
  assert.equal(unchanged.sizes.length,2);
  assert(unchanged.sizes.every(s=>s.captures.every(c=>c.status==='same'&&c.changedPixels===0)));

  f.list.changed=true;
  const third=await runWorkflow(root,f.app,sized,{headless:true});
  const report=await compareRuns(root,'fixture','lists');
  assert.equal(report.changed,true);assert.equal(report.to,third.dir.split('/').pop());assert.equal(report.from,same.dir.split('/').pop());
  const byName=(size:string,name:string)=>report.sizes.find(s=>s.size===size)!.captures.find(c=>c.name===name)!;
  assert.equal(byName('mobile','home').status,'same');
  for(const size of ['desktop','mobile']){
   const c=byName(size,'list');
   assert.equal(c.status,'changed');assert(c.changedPixels!>0&&c.percent!>0);
   assert.deepEqual(await pngSize(join(report.dir,c.diff!)),await pngSize(c.to!.file));
  }
  assert.match(await readFile(join(report.dir,'index.html'),'utf8'),/list — [\d.]+% of pixels differ/);
  const html=await readFile(join(report.dir,'index.html'),'utf8'),sources=[...html.matchAll(/src="([^"]+)"/g)].map(m=>decodeURIComponent(m[1]!));
  assert(sources.length>=6);for(const src of sources)await access(join(report.dir,src));
  assert.equal(JSON.parse(await readFile(join(report.dir,'report.json'),'utf8')).changed,true);
  const onlyMobile=await compareRuns(root,'fixture','lists',{size:'mobile',from:report.from,to:report.to});
  assert.deepEqual(onlyMobile.sizes.map(s=>s.size),['mobile']);
  await assert.rejects(compareRuns(root,'fixture','lists',{size:'tablet'}),/size named tablet/);
  await assert.rejects(compareRuns(root,'fixture','lists',{from:'nope'}),/No run named nope/);
  await assert.rejects(compareRuns(root,'fixture','lists',{from:report.to,to:report.to}),/two different runs/);

  // Comparison folders are not runs, and a run without sizes against one with sizes shows each size as added.
  const plain=await runWorkflow(root,f.app,flow,{headless:true});
  const runs=await listRuns(root,'fixture','lists');
  assert.equal(runs.length,4);assert.equal(runs[3],plain.dir.split('/').pop());
  const mixed=await compareRuns(root,'fixture','lists');
  assert.deepEqual(mixed.sizes.map(s=>s.size+':'+s.status).sort(),[':added','desktop:removed','mobile:removed']);
  assert.equal(mixed.changed,true);
  // Sizes passed in override the workflow's.
  const override=await runWorkflow(root,f.app,sized,{headless:true,sizes:[{name:'phone',width:360,height:640}]});
  assert.deepEqual(override.manifest.sizes.map((s:any)=>s.name),['phone']);
  assert(!(await readdir(override.dir)).includes('desktop'));
 }finally{delete process.env.SNAPSHOT_FIXTURE_USER;delete process.env.SNAPSHOT_FIXTURE_PASSWORD;await f.close();await rm(root,{recursive:true,force:true})}
});

test('a step limited to some sizes runs only there',async()=>{
 const f=await startFixture(),root=await mkdtemp(join(tmpdir(),'snapshot-only-at-'));
 process.env.SNAPSHOT_FIXTURE_USER=f.user;process.env.SNAPSHOT_FIXTURE_PASSWORD=f.password;
 const w:Workflow={id:'only-at',name:'Only at',applicationId:'fixture',viewports:[{name:'desktop',width:800,height:500},{name:'mobile',width:400,height:700}],steps:[
  {action:'goto',path:'/'},
  {action:'click',target:{css:'[data-testid=clients]'},sizes:['desktop']},
  {action:'goto',path:'/list',sizes:['mobile']},
  {action:'capture',name:'page',fullPage:false}]};
 try{
  const r=await runWorkflow(root,f.app,w,{headless:true});
  assert.equal(r.manifest.status,'complete');
  const manifest=async(size:string)=>JSON.parse(await readFile(join(r.dir,size,'manifest.json'),'utf8'));
  const desktop=await manifest('desktop'),mobile=await manifest('mobile');
  assert.deepEqual(desktop.steps.map((s:any)=>s.status),['ok','ok','skipped','ok']);
  assert.deepEqual(mobile.steps.map((s:any)=>s.status),['ok','skipped','ok','ok']);
  assert(desktop.captures[0].url.endsWith('/clients'));assert(mobile.captures[0].url.endsWith('/list'));
  // Without named sizes there is no size to match, so the limited steps are skipped.
  const plain=await runWorkflow(root,f.app,{...w,viewports:undefined,viewport:{width:600,height:400}},{headless:true});
  assert.deepEqual(plain.manifest.steps.map((s:any)=>s.status),['ok','skipped','skipped','ok']);
  assert(plain.manifest.captures[0].url.endsWith('/'+''));
  const before=await listRuns(root,'fixture','only-at');
  await assert.rejects(runWorkflow(root,f.app,{...w,steps:[{action:'capture',name:'x',sizes:['tablet']}]},{headless:true}),/limited to size tablet.*desktop, mobile/);
  assert.deepEqual(await listRuns(root,'fixture','only-at'),before,'a mistake in the sizes writes no run');
 }finally{delete process.env.SNAPSHOT_FIXTURE_USER;delete process.env.SNAPSHOT_FIXTURE_PASSWORD;await f.close();await rm(root,{recursive:true,force:true})}
});
