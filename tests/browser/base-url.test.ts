import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {writeJson,listRuns} from '../../packages/core/src/index.ts';
import {startFixture} from './fixture.ts';
const exec=promisify(execFile);

test('the CLI snaps two addresses with --base-url, then compare exits 0, 1 or 2',async()=>{
 const before=await startFixture(),after=await startFixture(),root=await mkdtemp(join(tmpdir(),'snapshot-base-url-'));
 const env={...process.env,SNAPSHOT_FIXTURE_USER:after.user,SNAPSHOT_FIXTURE_PASSWORD:after.password};
 const cli=async(...args:string[])=>{
  try{return {code:0,...await exec(process.execPath,['packages/cli/src/index.ts',...args,'--root',root],{env})}}
  catch(e){return e as {code:number;stdout:string;stderr:string}}
 };
 const run=(...args:string[])=>cli('run','lists','--headless',...args);
 try{
  const config=join(root,'applications.json');
  await writeJson(config,{applications:[before.app]});
  await writeJson(join(root,'workflows','lists.json'),{id:'lists',name:'Lists',applicationId:'fixture',viewport:{width:500,height:400},steps:[{action:'goto',path:'/list'},{action:'capture',name:'list',fullPage:false}]});
  const original=await readFile(config,'utf8');
  assert.equal((await run()).code,0);
  assert.equal((await run('--base-url',after.app.baseUrl)).code,0);
  assert.equal((await cli('compare','lists')).code,0);

  after.list.changed=true;
  assert.equal((await cli('run-all','fixture','--headless','--base-url',after.app.baseUrl)).code,0);
  const different=await cli('compare','lists');
  assert.equal(different.code,1);assert.match(different.stdout,/list: [\d.]+% of pixels differ/);

  const runs=await listRuns(root,'fixture','lists');
  const dir=(name:string)=>join(root,'captures','fixture','lists',name);
  const url=async(name:string)=>JSON.parse(await readFile(join(dir(name),'manifest.json'),'utf8')).captures[0].url;
  assert.deepEqual(await Promise.all(runs.map(url)),[before,after,after].map(f=>f.app.baseUrl+'/list'));
  assert.equal(await readFile(config,'utf8'),original,'the configuration file is unchanged');

  await writeFile(join(dir(runs[2]!),'001-list.png'),'not an image');
  const broken=await cli('compare','lists');
  assert.equal(broken.code,2);assert.match(broken.stderr,/could not be read/);
 }finally{await before.close();await after.close();await rm(root,{recursive:true,force:true})}
});
