import {createServer} from 'node:http';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {runWorkflow,type Application,type Workflow} from '../packages/core/src/index.ts';
let mutations=0;
const server=createServer((req,res)=>{
 if(req.method==='POST'){mutations++;res.end('bad');return}
 res.setHeader('Content-Type','text/html');
 const path=req.url;
 const content=path==='/'?'<a data-testid="clients" href="/clients">Clients</a>':path==='/clients'?'<a data-testid="client-row" href="/clients/12">Acme</a>':path==='/clients/12'?'<a data-testid="campaign" href="/clients/12/campaigns/9">Campaign</a>':'<button data-testid="tab" onclick="document.getElementById(\'panel\').textContent=\'AI tokens\';fetch(\'/mutation\',{method:\'POST\'}).catch(()=>{})">AI Tokens</button><h1 id="panel">Overview</h1><a href="/clients/12/campaigns/9/builder">Page builder</a>';
 res.end('<!doctype html><title>Demo</title><main>'+content+'</main>');
});
await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
const dir=await mkdtemp(join(tmpdir(),'snapshot-browser-'));
try{
 const app:Application={id:'test',name:'Test',baseUrl:'http://127.0.0.1:'+(server.address() as any).port,login:{mode:'none'},settleMs:80,timeoutMs:5000};
 const w:Workflow={id:'campaign',name:'Campaign',applicationId:'test',steps:[{action:'click',target:{css:'[data-testid=clients]'}},{action:'capture',name:'clients'},{action:'click',target:{css:'[data-testid=client-row]',index:0}},{action:'click',target:{css:'[data-testid=campaign]'}},{action:'click',target:{css:'[data-testid=tab]'}},{action:'wait',selector:'#panel'},{action:'capture',name:'ai-tokens'},{action:'discover',name:'campaign',maxPages:1,maxDepth:1}]};
 const result=await runWorkflow(dir,app,w,{headless:true});
 assert.equal(result.manifest.status,'complete');
 assert.equal(result.manifest.captures.length,3);assert.equal(mutations,0);assert(result.manifest.blockedRequests>=1);
 for(const c of result.manifest.captures)assert((await readFile(join(result.dir,c.file))).length>100);
 console.log('PASS: nested routes, capture, same-page interaction, link discovery and POST guard');
}finally{server.close();await rm(dir,{recursive:true,force:true})}
