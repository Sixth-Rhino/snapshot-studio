import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import type {Application} from '../../packages/core/src/index.ts';
export async function startFixture(){
 const counters={login:0,mutation:0,readOnly:0,destructiveGet:0};
 let activeSession=true;
 const list={changed:false};
 const user='fixture-user',password='fixture-password-not-a-real-secret';
 const server=createServer(async(req,res)=>{
  const url=new URL(req.url||'/','http://fixture.test');
  const path=url.pathname;
  const authenticated=activeSession&&!!req.headers.cookie?.includes('fixture_session=demo');
  const redirect=(to:string)=>{res.writeHead(303,{Location:to});res.end()};
  const html=(title:string,body:string)=>{
   res.setHeader('Content-Type','text/html; charset=utf-8');
   res.end('<!doctype html><html><head><title>'+title+'</title><style>body{font:18px sans-serif;padding:20px}a,button{display:inline-block;margin:8px;padding:6px}dialog{padding:25px}</style></head><body>'+body+'</body></html>');
  };
  if(path==='/login'&&req.method==='POST'){
   let body='';for await(const chunk of req)body+=chunk;
   const params=new URLSearchParams(body);counters.login++;
   if(params.get('username')!==user||params.get('password')!==password){res.statusCode=401;html('Login failed','<p>Invalid credentials</p><input type="password">');return;}
   activeSession=true;res.setHeader('Set-Cookie','fixture_session=demo; HttpOnly; Path=/; SameSite=Lax');redirect('/');return;
  }
  if(path==='/login'){html('Sign in','<form method="post" action="/login"><input name="username" id="username"><input name="password" id="password" type="password"><button id="sign-in" type="submit">Sign in</button></form>');return;}
  if(!authenticated){redirect('/login');return;}
  if(path==='/api/mutation'){counters.mutation++;res.end('mutated');return;}
  if(path==='/api/read-only'){counters.readOnly++;res.end('ok');return;}
  if(path==='/delete'){counters.destructiveGet++;res.end('deleted');return;}
  if(path==='/expired'){activeSession=false;res.setHeader('Set-Cookie','fixture_session=; Max-Age=0; Path=/');redirect('/login');return;}
  const nav='<nav id="ready"><a href="/">Home</a><a href="/clients" data-testid="clients">Clients</a></nav>';
  let content:string;
  if(path==='/')content='<h1>Dashboard</h1><div class="private">Fixture sensitive value</div>';
  else if(path==='/list'){
   const row=(name:string,info:string,to:number)=>'<tr onclick="location.href=\'/clients/'+to+'\'"><td><div>'+name+'</div><small>slug</small></td><td>'+info+'</td></tr>';
   const rows=list.changed?[row('Acme Two','new',7),row('Other','9 days ago',99),row('Acme','5 days ago',12)]:[row('Acme','4 days ago',12),row('Other','1 day ago',99)];
   content='<table><tbody>'+rows.join('')+'</tbody></table>';
  }
  else if(path==='/slow'){html('Slow','<main id="view">Loading</main><script>setTimeout(()=>fetch("/api/read-only").then(()=>setTimeout(()=>{document.title="Slow loaded";document.getElementById("view").textContent="Loaded"},300)),400)</script>');return}
  else if(path==='/busy'){html('Busy','<main>Polling</main><script>setInterval(()=>fetch("/api/read-only"),100)</script>');return}
  else if(path==='/panel'){
   html('Panel','<style>body{margin:0;padding:0;overflow:hidden}</style><div style="display:flex;flex-direction:column;height:100vh"><header style="height:50px">Head</header><main style="flex:1;overflow-y:auto"><p><span>Secret Client</span></p><p><span id="total">42</span></p><div style="height:1500px"></div><p>End of panel</p></main></div>');return;
  }
  else if(path==='/clients')content='<h1>Clients</h1><a data-testid="client-row" href="/clients/12">Acme</a><a data-testid="client-row" href="/clients/99">Other</a><a hidden href="/hidden">Hidden</a>';
  else if(/^\/clients\/\d+$/.test(path))content='<h1>Client overview</h1><a data-testid="campaign-row" href="'+path+'/campaigns/43">Summer campaign</a>';
  else if(path.endsWith('/builder'))content='<h1>Page Builder</h1><p>Builder configuration</p>';
  else if(/^\/clients\/\d+\/campaigns\/\d+$/.test(path))content='<h1>Campaign overview</h1><button data-testid="tokens" role="tab" onclick="setTimeout(()=>{document.querySelector(\'#panel\').textContent=\'AI tokens\';document.querySelector(\'#loaded\').hidden=false},80)">AI tokens</button><section id="panel">Overview</section><span id="loaded" hidden>Loaded</span><button data-testid="details" onclick="document.querySelector(\'dialog\').showModal()">Details</button><dialog>Campaign details<button data-testid="close-dialog" onclick="this.closest(\'dialog\').close()">Close</button></dialog><button data-testid="preview" onclick="fetch(\'/api/mutation\',{method:\'POST\'}).catch(()=>{});fetch(\'/api/read-only\',{method:\'POST\'}).catch(()=>{})">Refresh preview</button><a data-testid="delete" href="/delete">Delete campaign</a><a data-testid="builder" href="'+path+'/builder">Page Builder</a>';
  else content='<h1>Other page</h1>';
  html(path.endsWith('/builder')?'Page Builder':path,nav+'<main>'+content+'</main>');
 });
 await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 const baseUrl='http://127.0.0.1:'+(server.address() as AddressInfo).port;
 const app:Application={id:'fixture',name:'Fixture',baseUrl,startPath:'/',login:{mode:'credentials',url:'/login',usernameEnv:'SNAPSHOT_FIXTURE_USER',passwordEnv:'SNAPSHOT_FIXTURE_PASSWORD',usernameSelector:'#username',passwordSelector:'#password',submitSelector:'#sign-in',readySelector:'#ready'},settleMs:100,timeoutMs:2500,readOnlyPostPaths:['/api/read-only'],maskSelectors:['.private']};
 return {app,user,password,counters,list,close:async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()))}};
}
