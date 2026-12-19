import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runWorkflow,type Workflow,type Application} from '../packages/core/src/index.ts';
const app:Application={id:'demo',name:'Demo',baseUrl:'http://localhost:12345',login:{mode:'none'}};
const w:Workflow={id:'flow',applicationId:'demo',name:'Flow',steps:[{action:'capture',name:'home'}]};
test('preflight rejects unknown captures, invalid apps and mismatched application IDs without writing a run',async()=>{
 const root=await mkdtemp(join(tmpdir(),'snapshot-preflight-'));
 try{
  await assert.rejects(runWorkflow(root,app,w,{only:'missing'}),/Unknown capture/);
  await assert.rejects(runWorkflow(root,{...app,id:'../bad'},w),/IDs must/);
  await assert.rejects(runWorkflow(root,{...app,id:'different'},w),/does not match/);
  assert.deepEqual(await readdir(root),[]);
 }finally{await rm(root,{recursive:true,force:true})}
});
