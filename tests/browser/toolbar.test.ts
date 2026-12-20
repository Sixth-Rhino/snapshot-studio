import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {recordWorkflow,getWorkflow} from '../../packages/core/src/index.ts';
import {startFixture} from './fixture.ts';

test('toolbar and shortcut capture with page names and finish without the terminal',async()=>{
 const f=await startFixture(),root=await mkdtemp(join(tmpdir(),'snapshot-bar-'));
 process.env.SNAPSHOT_FIXTURE_USER=f.user;process.env.SNAPSHOT_FIXTURE_PASSWORD=f.password;
 try{
  await recordWorkflow(root,f.app,'bar',false,{headless:true,question:async(_prompt,page)=>{
   const button=(name:string)=>page.getByRole('button',{name,exact:true});
   const shows=(text:string)=>page.getByText(text,{exact:true}).waitFor();
   await button('Done').click();await shows('Capture a screen first');
   await button('Capture').click();await shows('Captured dashboard');
   await page.getByTestId('clients').click();await page.waitForURL('**/clients');await button('Capture').waitFor();
   await page.keyboard.press('Control+Shift+S');await shows('Captured clients');
   await button('Capture').click();await shows('Captured clients-2');
   await button('Done').click();
   return new Promise<string>(()=>{});
  }});
  const steps=(await getWorkflow(root,'bar')).steps;
  assert.deepEqual(steps.map(s=>s.action),['capture','click','capture','capture'],'toolbar presses are not recorded as clicks');
  assert.deepEqual(steps.flatMap(s=>s.action==='capture'?[s.name]:[]),['dashboard','clients','clients-2']);
 }finally{delete process.env.SNAPSHOT_FIXTURE_USER;delete process.env.SNAPSHOT_FIXTURE_PASSWORD;await f.close();await rm(root,{recursive:true,force:true})}
});
