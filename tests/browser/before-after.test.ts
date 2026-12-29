import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {writeJson} from '../../packages/core/src/index.ts';
import {startFixture} from './fixture.ts';
const exec=promisify(execFile);

test('the action signs in at both addresses from the pull request and reports what changed',async()=>{
 const before=await startFixture(),after=await startFixture(),root=await mkdtemp(join(tmpdir(),'snapshot-action-'));
 const file=(name:string)=>join(root,name);
 const action=async(body:string,extra:Record<string,string>={})=>{
  await writeJson(file('event.json'),{pull_request:{body}});await writeFile(file('summary'),'');await writeFile(file('output'),'');
  const env={...process.env,SNAPSHOT_FIXTURE_USER:before.user,SNAPSHOT_FIXTURE_PASSWORD:before.password,GITHUB_EVENT_PATH:file('event.json'),GITHUB_STEP_SUMMARY:file('summary'),GITHUB_OUTPUT:file('output'),INPUT_ROOT:root,INPUT_WORKFLOWS:'lists',INPUT_ALLOWED_HOSTS:'127.0.0.1',INPUT_BEFORE_URL:'',INPUT_AFTER_URL:'',INPUT_SIZES:'',...extra};
  let code=0;try{await exec(process.execPath,['packages/cli/src/before-after.ts'],{env})}catch(e){code=(e as {code:number}).code}
  return {code,summary:await readFile(file('summary'),'utf8'),output:await readFile(file('output'),'utf8')};
 };
 const body='Before: '+before.app.baseUrl+'\nAfter: '+after.app.baseUrl;
 try{
  await writeJson(file('applications.json'),{applications:[before.app]});
  await writeJson(file('workflows/lists.json'),{id:'lists',name:'Lists',applicationId:'fixture',viewport:{width:500,height:400},steps:[{action:'goto',path:'/list'},{action:'capture',name:'list',fullPage:false}]});
  const skipped=await action('No addresses');assert.equal(skipped.code,0);assert.match(skipped.summary,/Skipped/);assert.equal(skipped.output,'');
  const half=await action('Before: '+before.app.baseUrl);assert.equal(half.code,1);assert.match(half.summary,/only one address/);
  const refused=await action(body,{INPUT_ALLOWED_HOSTS:'staging.example.com'});assert.equal(refused.code,1);assert.match(refused.summary,/not in allowed-hosts/);
  assert.equal(before.counters.login+after.counters.login,0,'nothing was opened');

  after.list.changed=true;
  const fixed=await action(body);
  assert.equal(fixed.code,0,fixed.summary);assert.match(fixed.summary,/\| lists \| default \| list \| [\d.]+% of pixels differ \|/);
  assert.equal(before.counters.login,1);assert.equal(after.counters.login,1);
  assert.equal(fixed.output.trim(),'captures='+file('captures'));await access(file('captures/fixture/lists/compare'));

  const failed=await action(body,{SNAPSHOT_FIXTURE_PASSWORD:'wrong'});
  assert.equal(failed.code,1);assert.match(failed.summary,/before run did not finish/);

  await writeJson(file('applications.json'),{applications:[{...before.app,login:{mode:'session',readySelector:'#ready'}}]});
  const session=await action(body);assert.equal(session.code,1);assert.match(session.summary,/set login.mode to credentials or none/);
 }finally{await before.close();await after.close();await rm(root,{recursive:true,force:true})}
});
