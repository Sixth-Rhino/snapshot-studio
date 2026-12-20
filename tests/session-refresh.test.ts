import test from 'node:test';
import assert from 'node:assert/strict';
import {sessionRefresh,scopedState,validateApp,type Application,type BrowserState} from '../packages/core/src/index.ts';
const base='https://auth.example.test/v1/sessions';
const app:Application={id:'demo',name:'Demo',baseUrl:'https://app.example.test',login:{mode:'session',readySelector:'nav',sessionRefreshUrls:[base+'/*/tokens','https://auth.example.test/v1/handshake']}};
const plain:Application={...app,login:{mode:'session',readySelector:'nav'}};
const allowed=(verb:string,url:string,navigation=false,target=app)=>sessionRefresh(target,verb,new URL(url),navigation);
test('only the listed session renewal requests are let through',()=>{
 assert(allowed('POST',base+'/abc123/tokens?version=1'));
 assert(allowed('GET','https://auth.example.test/v1/handshake?redirect_url=x',true));
 for(const url of [base+'/abc123/end',base+'/abc123/tokens/extra',base+'//tokens',base+'/abc123/tokens?_method=DELETE','https://other.test/v1/sessions/abc123/tokens','http://auth.example.test/v1/sessions/abc123/tokens'])assert(!allowed('POST',url),url);
 assert(!allowed('DELETE',base+'/abc123/tokens'));
 assert(!allowed('GET','https://auth.example.test/v1/other',true));
 assert(!allowed('POST',base+'/abc123/tokens',false,plain));
});
test('cookies from renewal hosts are kept only when listed',()=>{
 const cookie=(domain:string)=>({name:'c',value:'fixture',domain,path:'/',expires:-1,httpOnly:true,secure:true,sameSite:'Lax' as const});
 const state:BrowserState={cookies:[cookie('auth.example.test'),cookie('.auth.example.test'),cookie('other.test')],origins:[]};
 assert.equal(scopedState(app,state).cookies.length,2);
 assert.equal(scopedState(plain,state).cookies.length,0);
});
test('renewal URLs must be specific and secure',()=>{
 validateApp(app);
 for(const url of ['auth.example.test','http://auth.example.test/token','https://*.example.test/token','https://auth.example.test/','https://auth.example.test/*/*','https://auth.example.test/token?x=1'])assert.throws(()=>validateApp({...app,login:{...app.login,sessionRefreshUrls:[url]}}),/sessionRefreshUrls/,url);
});
