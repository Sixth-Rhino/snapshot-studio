import {mkdir,lstat,readFile,writeFile,rename,unlink} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {homedir} from 'node:os';
import type {BrowserContext} from 'playwright';
import {assertId,loginHint,type Application} from './model.ts';
export type BrowserState=Awaited<ReturnType<BrowserContext['storageState']>>;
type StoredSession={version:1;applicationId:string;origin:string;savedAt:string;state:BrowserState};
const missing=(e:unknown)=>(e as NodeJS.ErrnoException)?.code==='ENOENT';
const authBase=()=>resolve(process.env.SNAPSHOT_HOME||join(homedir(),'.snapshot-studio'));
const projectKey=(root:string)=>createHash('sha256').update(resolve(root)).digest('hex').slice(0,32);
export function sessionPath(root:string,app:Application){assertId(app.id);return join(authBase(),'auth',projectKey(root),app.id+'.json')}
async function safeDirectory(path:string,create:boolean){
 if(create)await mkdir(path,{mode:0o700,recursive:true});
 const st=await lstat(path);
 if(!st.isDirectory()||st.isSymbolicLink())throw Error('Session directory must be a real directory');
 if(process.platform!=='win32'&&(st.mode&0o077)!==0)throw Error('Session directory permissions are too broad; choose a private SNAPSHOT_HOME directory');
}
async function safeDirectories(root:string,create:boolean){
 const base=authBase();await safeDirectory(base,create);await safeDirectory(join(base,'auth'),create);await safeDirectory(join(base,'auth',projectKey(root)),create);
}
export function scopedState(app:Application,state:BrowserState):BrowserState{
 const u=new URL(app.baseUrl);
 const hosts=[u.hostname.toLowerCase(),...(app.login.sessionRefreshUrls||[]).map(url=>new URL(url).hostname)];
 return {
  cookies:state.cookies.filter(c=>{const domain=c.domain.toLowerCase();const stripped=domain.replace(/^\./,'');return hosts.some(hostname=>hostname===stripped||(domain.startsWith('.')&&hostname.endsWith('.'+stripped)))}),
  origins:state.origins.filter(o=>o.origin===u.origin)
 };
}
export async function saveSession(root:string,app:Application,state:BrowserState){
 const path=sessionPath(root,app);await safeDirectories(root,true);
 const value:StoredSession={version:1,applicationId:app.id,origin:new URL(app.baseUrl).origin,savedAt:new Date().toISOString(),state:scopedState(app,state)};
 const tmp=path+'.'+randomUUID()+'.tmp';
 try{await writeFile(tmp,JSON.stringify(value),{flag:'wx',mode:0o600});await rename(tmp,path)}finally{await unlink(tmp).catch(()=>{})}
}
export async function loadSession(root:string,app:Application):Promise<BrowserState>{
 const path=sessionPath(root,app);
 try{
  await safeDirectories(root,false);
  const stat=await lstat(path);
  if(!stat.isFile()||stat.isSymbolicLink()||(process.platform!=='win32'&&(stat.mode&0o077)!==0))throw Error('Unsafe session file');
  const value=JSON.parse(await readFile(path,'utf8')) as StoredSession;
  if(value.version!==1||value.applicationId!==app.id||value.origin!==new URL(app.baseUrl).origin||!Array.isArray(value.state?.cookies)||!Array.isArray(value.state?.origins))throw Error('Invalid session');
  return scopedState(app,value.state);
 }catch(e){
  if(missing(e))throw Error('No saved session; '+loginHint(root,app.id));
  // Never include JSON parse details or token values in diagnostics.
  throw Error('Saved session cannot be used safely; '+loginHint(root,app.id));
 }
}
export async function removeSession(root:string,app:Application){
 const path=sessionPath(root,app);
 try{await safeDirectories(root,false);await unlink(path);return true}catch(e){if(missing(e))return false;throw e}
}
