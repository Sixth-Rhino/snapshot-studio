import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {recordWorkflow,runWorkflow,getWorkflow} from '../../packages/core/src/index.ts';
import {startFixture} from './fixture.ts';

test('a recorded table row is found by name after the list is reordered and its details change',async()=>{
 const f=await startFixture(),root=await mkdtemp(join(tmpdir(),'snapshot-rows-'));
 process.env.SNAPSHOT_FIXTURE_USER=f.user;process.env.SNAPSHOT_FIXTURE_PASSWORD=f.password;
 try{
  const app={...f.app,startPath:'/list'};
  const commands=['click','capture client','done'];
  await recordWorkflow(root,app,'rows',false,{headless:true,question:async(_prompt,page)=>{
   const next=commands.shift()!;
   if(next!=='click')return next;
   await page.locator('tbody tr').first().click();await page.waitForURL('**/clients/12');await page.waitForTimeout(200);return '';
  }});
  const workflow=await getWorkflow(root,'rows');
  const step=workflow.steps[0]!;assert(step.action==='click');
  assert.equal(step.target.containsText,'Acme');assert.equal(step.target.expectedText,undefined);assert(step.target.css.endsWith('> tr'));
  f.list.changed=true;
  const result=await runWorkflow(root,app,workflow,{headless:true});
  assert.equal(result.manifest.status,'complete');assert(result.manifest.captures[0].url.endsWith('/clients/12'));
 }finally{delete process.env.SNAPSHOT_FIXTURE_USER;delete process.env.SNAPSHOT_FIXTURE_PASSWORD;await f.close();await rm(root,{recursive:true,force:true})}
});

test('replay stops rather than guess when a row name is missing or matches twice',async()=>{
 const f=await startFixture(),root=await mkdtemp(join(tmpdir(),'snapshot-rows-'));
 process.env.SNAPSHOT_FIXTURE_USER=f.user;process.env.SNAPSHOT_FIXTURE_PASSWORD=f.password;
 try{
  const app={...f.app,startPath:'/list',timeoutMs:600};
  for(const [name,message] of [['Nobody',/not found/],['slug',/ambiguous/]] as const){
   const result=await runWorkflow(root,app,{id:'rows',name:'Rows',applicationId:app.id,steps:[{action:'click',target:{css:'tbody > tr',containsText:name}},{action:'capture',name:'client'}]},{headless:true});
   assert.equal(result.manifest.status,'partial');assert.match(result.manifest.steps[0].error,message);assert.equal(result.manifest.captures.length,0);
   assert.equal(result.manifest.steps[0].screenshot,'failed-step-1.png');
   assert.equal((await readFile(join(result.dir,'failed-step-1.png'))).subarray(1,4).toString(),'PNG');
   assert.match(await readFile(join(result.dir,'index.html'),'utf8'),/href="failed-step-1\.png">What was on screen/);
  }
 }finally{delete process.env.SNAPSHOT_FIXTURE_USER;delete process.env.SNAPSHOT_FIXTURE_PASSWORD;await f.close();await rm(root,{recursive:true,force:true})}
});
