import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {recordWorkflow,runWorkflow,getWorkflow} from '../../packages/core/src/index.ts';
import {startFixture} from './fixture.ts';

const size=(png:Buffer)=>({width:png.readUInt32BE(16),height:png.readUInt32BE(20)});
// Count pixels of Playwright's mask colour in a screenshot.
async function maskedPixels(png:Buffer){
 const browser=await chromium.launch({executablePath:process.env.SNAPSHOT_CHROMIUM||undefined});
 try{
  const page=await browser.newPage();
  return await page.evaluate(async url=>{
   const image=new Image();image.src=url;await image.decode();
   const canvas=new OffscreenCanvas(image.width,image.height),context=canvas.getContext('2d')!;context.drawImage(image,0,0);
   const data=context.getImageData(0,0,image.width,image.height).data;let count=0;
   for(let i=0;i<data.length;i+=4)if(data[i]===255&&data[i+1]===0&&data[i+2]===255)count++;
   return count;
  },'data:image/png;base64,'+png.toString('base64'));
 }finally{await browser.close()}
}

test('hidden items are masked and scrolling panels are captured in full',async()=>{
 const f=await startFixture(),root=await mkdtemp(join(tmpdir(),'snapshot-panel-'));
 process.env.SNAPSHOT_FIXTURE_USER=f.user;process.env.SNAPSHOT_FIXTURE_PASSWORD=f.password;
 try{
  const app={...f.app,startPath:'/panel',maskSelectors:[]};
  await recordWorkflow(root,app,'panel',false,{headless:true,question:async(_prompt,page)=>{
   const button=(name:string)=>page.getByRole('button',{name,exact:true});
   const shows=(text:string)=>page.getByText(text,{exact:true}).waitFor();
   await button('Hide').click();await page.keyboard.press('Escape');await shows('Cancelled');
   await button('Hide').click();await page.locator('main span').first().click();await shows('Hidden: Secret Client');
   await button('Hide').click();await page.locator('#total').click();await shows('Hidden that area');
   await button('Capture').click();await button('Done').click();
   return new Promise<string>(()=>{});
  }});
  const workflow=await getWorkflow(root,'panel');
  assert.deepEqual(workflow.maskText,['Secret Client']);assert.deepEqual(workflow.maskSelectors,['#total']);
  assert.deepEqual(workflow.steps.map(s=>s.action),['capture'],'picking something to hide is not recorded as a click');
  workflow.viewport={width:800,height:600};
  const run=await runWorkflow(root,app,workflow,{headless:true});
  assert.equal(run.manifest.status,'complete');
  const png=await readFile(join(run.dir,run.manifest.captures[0].file));
  assert(size(png).height>1500,'the whole panel is in the screenshot, got '+size(png).height);
  assert(await maskedPixels(png)>500);
  const visible=await runWorkflow(root,app,{...workflow,maskText:undefined,maskSelectors:undefined,steps:[{action:'capture',name:'area',fullPage:false}]},{headless:true});
  const plain=await readFile(join(visible.dir,visible.manifest.captures[0].file));
  assert.deepEqual(size(plain),{width:800,height:600},'visible-area captures are not expanded');
  assert.equal(await maskedPixels(plain),0);
 }finally{delete process.env.SNAPSHOT_FIXTURE_USER;delete process.env.SNAPSHOT_FIXTURE_PASSWORD;await f.close();await rm(root,{recursive:true,force:true})}
});
