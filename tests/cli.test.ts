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
  assert.equal(config.applications[0].id,'app');
  await assert.rejects(call('init','other'),/already exists without other/);
  await assert.rejects(call('init','../bad'),/IDs must be/);
  assert.match((await call('list')).stdout,/dashboard/);
  assert.match((await call('validate','dashboard')).stdout,/Valid: dashboard/);
  await assert.rejects(call('validate','missing'),/ENOENT/);
  await assert.rejects(call('run','dashboard'),/Set your real URL/);
  assert.match((await call('runs','dashboard')).stdout,/No runs yet/);
  await assert.rejects(call('compare','dashboard'),/at least two runs/);
  await assert.rejects(call('compare','dashboard','--tolerance','abc'),/--tolerance must be/);
  await assert.rejects(call('run','dashboard','--size','wide'),/A size looks like/);
  await assert.rejects(call('bad-command'),/Unknown command/);
  await assert.rejects(call('record','lure'),/Usage: record/);
 }finally{await rm(root,{recursive:true,force:true})}
});

test('--base-url is checked before a run and compare has its own exit code for errors',async()=>{
 const root=await mkdtemp(join(tmpdir(),'snapshot-base-url-'));
 const call=(...args:string[])=>exec(process.execPath,['packages/cli/src/index.ts',...args,'--root',root]);
 const code=(n:number,text:RegExp)=>(e:unknown)=>{const x=e as {code:number;stderr:string};assert.equal(x.code,n);assert.match(x.stderr,text);return true};
 try{
  await call('init');
  await assert.rejects(call('run','dashboard','--base-url','preview'),code(1,/must be a full URL/));
  await assert.rejects(call('run','dashboard','--base-url','file:///tmp'),code(1,/must be HTTP/));
  await assert.rejects(call('run','dashboard','--base-url','https://preview.test'),code(1,/saved session only works at https:\/\/app\.example\.com/));
  await assert.rejects(call('run-all','app','--base-url','https://preview.test'),code(1,/saved session only works/));
  await assert.rejects(call('login','app','--base-url','https://preview.test'),code(1,/run and run-all only/));
  await assert.rejects(call('compare','dashboard'),code(2,/at least two runs/));
  await assert.rejects(call('compare','missing'),code(2,/ENOENT/));
  await assert.rejects(call('compare','dashboard','--tolerence','5'),code(2,/tolerence/));
  await assert.rejects(call('compare','dashboard','--headless','--headed'),code(2,/not both/));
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
  await call('init','my-shop');
  const file=join(root,'applications.json');const config=JSON.parse(await readFile(file,'utf8'));
  assert.equal(config.applications[0].login.mode,'session');
  assert.equal(config.applications[0].id,'my-shop');assert.equal(config.applications[0].name,'My Shop');
  assert.equal(JSON.parse(await readFile(join(root,'workflows','dashboard.json'),'utf8')).applicationId,'my-shop');
  config.applications[0].baseUrl='https://fixture.test';await writeFile(file,JSON.stringify(config));
  await assert.rejects(call('auth-status','my-shop'),e=>{const text=(e as {stderr:string}).stderr;return text.includes('No saved session')&&text.includes('--root "'+root+'" login my-shop')});
  assert.match((await call('logout','my-shop')).stdout,/No saved local authentication/);
 }finally{await rm(root,{recursive:true,force:true})}
});
