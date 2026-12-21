import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openApp,waitForStable} from '../../packages/core/src/index.ts';
import {startFixture} from './fixture.ts';

test('waits for a screen that loads its data after the page opens, and gives up on a page that never goes quiet',async()=>{
 const f=await startFixture(),root=await mkdtemp(join(tmpdir(),'snapshot-stable-'));
 process.env.SNAPSHOT_FIXTURE_USER=f.user;process.env.SNAPSHOT_FIXTURE_PASSWORD=f.password;
 const session=await openApp(f.app,{width:800,height:600},true,root);
 try{
  const {page}=session;
  await page.goto(f.app.baseUrl+'/slow');
  assert.equal(await page.title(),'Slow');
  await waitForStable(page,f.app);
  assert.equal(await page.title(),'Slow loaded');assert.equal(await page.locator('#view').textContent(),'Loaded');
  await page.goto(f.app.baseUrl+'/busy');
  const started=Date.now();await waitForStable(page,f.app);
  assert(Date.now()-started<7000,'a page that keeps polling does not stall the run');
 }finally{await session.close();delete process.env.SNAPSHOT_FIXTURE_USER;delete process.env.SNAPSHOT_FIXTURE_PASSWORD;await f.close();await rm(root,{recursive:true,force:true})}
});
