import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
test('CLI help, idempotent initialization, listing and validation',async()=>{
 const root=await mkdtemp(join(tmpdir(),'snapshot-cli-'));
 const call=(...args:string[])=>exec(process.execPath,['packages/cli/src/index.ts',...args,'--root',root]);
 try{
  assert.match((await call('--help')).stdout,/Snapshot Studio/);
  await call('init');
  const path=join(root,'applications.json'), config=JSON.parse(await readFile(path,'utf8'));
  config.applications[0].name='Keep my edits';await writeFile(path,JSON.stringify(config));
  await call('init');assert.deepEqual(JSON.parse(await readFile(path,'utf8')),config);
  assert.match((await call('list')).stdout,/dashboard/);
  assert.match((await call('validate','dashboard')).stdout,/Valid: dashboard/);
  await assert.rejects(call('validate','missing'),/ENOENT/);
  await assert.rejects(call('run','dashboard'),/Set your real URL/);
  await assert.rejects(call('bad-command'),/Unknown command/);
  await assert.rejects(call('record','lure'),/Usage: record/);
 }finally{await rm(root,{recursive:true,force:true})}
});
