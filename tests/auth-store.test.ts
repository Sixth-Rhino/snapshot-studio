import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,stat,readFile,writeFile,chmod,symlink,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {saveSession,loadSession,removeSession,sessionPath,scopedState,validateApp,type Application,type BrowserState} from '../packages/core/src/index.ts';
const app:Application={id:'demo',name:'Demo',baseUrl:'https://app.example.test',login:{mode:'session',readySelector:'nav'}};
const cookie=(domain:string)=>({name:'test',value:'fixture-secret',domain,path:'/',expires:-1,httpOnly:true,secure:true,sameSite:'Lax' as const});
const state:BrowserState={cookies:[cookie('app.example.test'),cookie('.example.test'),cookie('other.test'),cookie('example.test')],origins:[{origin:'https://app.example.test',localStorage:[{name:'token',value:'fixture-local'}]},{origin:'https://idp.example.test',localStorage:[{name:'token',value:'fixture-idp'}]}]};
test('saved sessions are origin-scoped, private, project-isolated and removable',async()=>{
 const home=await mkdtemp(join(tmpdir(),'snapshot-auth-'));
 const previous=process.env.SNAPSHOT_HOME;process.env.SNAPSHOT_HOME=home;
 try{
  assert.throws(()=>validateApp({...app,login:{mode:'session'}}),/readySelector/);
  const root=join(home,'project');const other=join(home,'different');const path=sessionPath(root,app);
  assert.notEqual(path,sessionPath(other,app));
  await assert.rejects(loadSession(root,app),/No saved session/);
  assert.deepEqual(scopedState(app,state).cookies.map(c=>c.domain),['app.example.test','.example.test']);
  await saveSession(root,app,state);
  assert.deepEqual(await loadSession(root,app),scopedState(app,state));
  assert(!((await readFile(path,'utf8')).includes('fixture-idp')));
  if(process.platform!=='win32'){
   assert.equal((await stat(path)).mode&0o777,0o600);
   assert.equal((await stat(join(path,'..'))).mode&0o777,0o700);
   await chmod(path,0o644);await assert.rejects(loadSession(root,app),/cannot be used safely/);
   await saveSession(root,app,state);
  }
  await assert.rejects(loadSession(other,app),/No saved session/);
  await assert.rejects(loadSession(root,{...app,baseUrl:'https://different.test'}),/cannot be used safely/);
  await writeFile(path,'{ broken fixture-secret');await assert.rejects(loadSession(root,app),e=>e instanceof Error&&e.message.includes('cannot be used safely')&&!e.message.includes('fixture-secret'));
  await saveSession(root,app,state);
  if(process.platform!=='win32'){
   const original=await readFile(path);const outside=join(home,'outside.json');await writeFile(outside,original,{mode:0o600});await unlink(path);await symlink(outside,path);
   await assert.rejects(loadSession(root,app),/cannot be used safely/);await saveSession(root,app,state);assert.deepEqual(await readFile(outside),original);
  }
  assert.equal(await removeSession(root,app),true);assert.equal(await removeSession(root,app),false);
  await assert.rejects(loadSession(root,app),/No saved session/);
 }finally{if(previous===undefined)delete process.env.SNAPSHOT_HOME;else process.env.SNAPSHOT_HOME=previous;await rm(home,{recursive:true,force:true})}
});
