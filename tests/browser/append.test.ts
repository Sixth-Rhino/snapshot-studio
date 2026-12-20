import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {Page} from 'playwright';
import {recordWorkflow,runWorkflow,getWorkflow} from '../../packages/core/src/index.ts';
import {startFixture} from './fixture.ts';

test('appending replays the recording, adds steps at the end and leaves the file alone on failure',async()=>{
 const f=await startFixture(),root=await mkdtemp(join(tmpdir(),'snapshot-append-'));
 process.env.SNAPSHOT_FIXTURE_USER=f.user;process.env.SNAPSHOT_FIXTURE_PASSWORD=f.password;
 try{
  const drive=(commands:(string|((p:Page)=>Promise<string>))[])=>({headless:true,question:async(_prompt:string,p:Page)=>{const next=commands.shift();assert(next!==undefined);return typeof next==='function'?next(p):next}});
  const click=(id:string,url:string,command:string)=>async(p:Page)=>{await p.getByTestId(id).first().click();await p.waitForURL(url);await p.waitForTimeout(200);return command};
  await recordWorkflow(root,f.app,'tour',false,drive([click('clients','**/clients','capture clients'),'done']));
  let startedAt='';
  await recordWorkflow(root,f.app,'tour',false,drive([async p=>{startedAt=p.url();return 'capture clients'},click('client-row','**/clients/12','capture'),'done']),true);
  assert(startedAt.endsWith('/clients'),'starts where the recording ended');
  const saved=await getWorkflow(root,'tour');
  assert.deepEqual(saved.steps.map(s=>s.action),['click','capture','click','capture'],'replayed steps are not recorded twice and names stay unique');
  const result=await runWorkflow(root,f.app,saved,{headless:true});
  assert.equal(result.manifest.status,'complete');assert.equal(result.manifest.captures.length,2);

  const path=join(root,'workflows','tour.json'),before=await readFile(path,'utf8');
  const broken={...f.app,startPath:'/panel',timeoutMs:600};
  await assert.rejects(recordWorkflow(root,broken,'tour',false,drive(['done']),true),/existing step 1 failed.*unchanged/);
  assert.equal(await readFile(path,'utf8'),before);
  await assert.rejects(recordWorkflow(root,f.app,'missing',false,drive([]),true),/ENOENT/);
  await assert.rejects(recordWorkflow(root,f.app,'tour',true,drive([]),true),/either --append or --replace/);
 }finally{delete process.env.SNAPSHOT_FIXTURE_USER;delete process.env.SNAPSHOT_FIXTURE_PASSWORD;await f.close();await rm(root,{recursive:true,force:true})}
});
