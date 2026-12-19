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

test('plugin metadata agrees with CLI package and new init defaults to reusable interactive sessions',async()=>{
 const root=await mkdtemp(join(tmpdir(),'snapshot-plugin-'));
 const call=(...args:string[])=>exec(process.execPath,['packages/cli/src/index.ts',...args,'--root',root],{env:{...process.env,SNAPSHOT_HOME:join(root,'private-home')}});
 try{
  const manifest=JSON.parse(await readFile('.claude-plugin/plugin.json','utf8'));
  const pkg=JSON.parse(await readFile('package.json','utf8'));
  assert.equal(manifest.name,'snapshot-studio');assert.equal(manifest.version,pkg.version);
  assert.match(await readFile('skills/snapshot/SKILL.md','utf8'),/login APP/);
  await call('init');
  const file=join(root,'applications.json');const config=JSON.parse(await readFile(file,'utf8'));
  assert.equal(config.applications[0].login.mode,'session');
  config.applications[0].baseUrl='https://fixture.test';await writeFile(file,JSON.stringify(config));
  await assert.rejects(call('auth-status','lure'),/No saved session/);
  assert.match((await call('logout','lure')).stdout,/No saved local authentication/);
 }finally{await rm(root,{recursive:true,force:true})}
});
