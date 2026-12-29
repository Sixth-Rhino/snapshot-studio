import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export type Target = {css:string; index?:number; expectedText?:string; containsText?:string};
// A step can be limited to named screen sizes, such as opening a menu that only exists on a phone.
export type OnlyAt = {sizes?:string[]};
export type Step = OnlyAt & (
  | {action:'goto'; path:string}
  | {action:'click'; target:Target; label?:string}
  | {action:'wait'; selector?:string; state?:'visible'|'hidden'|'attached'|'detached'; ms?:number}
  | {action:'capture'; name:string; fullPage?:boolean; masks?:string[]}
  | {action:'discover'; name:string; selector?:string; maxDepth?:number; maxPages?:number; sampleRecords?:boolean});
export type Viewport = {width:number;height:number;deviceScaleFactor?:number};
// A named screen size. A workflow with several runs once at each, into one folder per size.
export type Size = Viewport & {name:string};
export type Workflow = {id:string;name:string;applicationId:string;viewport?:Viewport;viewports?:Size[];steps:Step[];maskSelectors?:string[];maskText?:string[]};
export type Application = {
  id:string; name:string; baseUrl:string; startPath?:string;
  login:{mode:'session'|'manual'|'credentials'|'none'; url?:string; usernameEnv?:string; passwordEnv?:string; usernameSelector?:string; passwordSelector?:string; submitSelector?:string; readySelector?:string; sessionRefreshUrls?:string[]};
  scopePath?:string; excludePaths?:string[]; readOnlyPostPaths?:string[]; settleMs?:number; timeoutMs?:number; maskSelectors?:string[];
};
export type Config = {applications:Application[]};
export const DEFAULT_VIEWPORT={width:1920,height:1080,deviceScaleFactor:1};
export const slug = (s:string) => s.toLowerCase().trim().replace(/[^a-z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,100) || 'capture';
export const validId = (s:unknown):s is string => typeof s==='string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(s);
export function assertId(s:unknown) {if(!validId(s))throw Error('IDs must be lowercase letters, numbers, underscores or hyphens.');}
// The full command, so it can be pasted as is from any folder, for a checkout or an installed plugin.
export const loginHint=(root:string,id:string)=>'run: node "'+fileURLToPath(new URL('../../cli/src/index.ts',import.meta.url))+'" --root "'+resolve(root)+'" login '+id;
export async function json<T>(path:string):Promise<T>{return JSON.parse(await readFile(path,'utf8'))}
export async function writeJson(path:string,value:unknown){await mkdir(dirname(path),{recursive:true});const tmp=path+'.'+randomUUID()+'.tmp';await writeFile(tmp,JSON.stringify(value,null,2)+'\n');await rename(tmp,path)}
const str=(value:unknown,label:string)=>{if(typeof value!=='string'||!value.trim())throw Error(label+' must be a nonempty string')};
const integer=(value:unknown,min:number,max:number,label:string)=>{if(!Number.isInteger(value)||Number(value)<min||Number(value)>max)throw Error(label+' must be an integer from '+min+' to '+max)};
export function validateApp(a:Application){
  assertId(a.id);str(a.name,'Application name');const u=new URL(a.baseUrl);
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('baseUrl must be HTTP(S) without credentials');
  if(!['session','manual','credentials','none'].includes(a.login?.mode))throw Error('Invalid login mode');
  if(a.login.mode==='session')str(a.login.readySelector,'readySelector for saved session');
  const refresh=a.login.sessionRefreshUrls;
  if(refresh!==undefined){
    if(a.login.mode!=='session'||!Array.isArray(refresh))throw Error('sessionRefreshUrls must be a list, used with session login');
    for(const value of refresh){
      let r:URL;try{r=new URL(value)}catch{throw Error('sessionRefreshUrls must contain full URLs')}
      // A wildcard stands for one path segment (such as a session ID), never a host or a whole path.
      if((r.protocol!=='https:'&&r.origin!==u.origin)||r.username||r.password||r.search||r.hash||r.hostname.includes('*')||!/[^/*]/.test(r.pathname))throw Error('Invalid sessionRefreshUrls entry: use HTTPS, an exact host and a specific path without a query');
    }
  }
  if(a.login.mode==='credentials')for(const key of ['usernameEnv','passwordEnv','usernameSelector','passwordSelector','submitSelector'] as const)str(a.login[key],key);
  if(a.scopePath!==undefined&&(!a.scopePath.startsWith('/')||a.scopePath.startsWith('//')))throw Error('Invalid scopePath');
  return a;
}
export const MAX_SIZES=6;
export function validateViewport(v:Viewport,label='Viewport'){integer(v.width,320,7680,label+' width');integer(v.height,240,4320,label+' height');if(v.deviceScaleFactor!==undefined&&(!Number.isFinite(v.deviceScaleFactor)||v.deviceScaleFactor<1||v.deviceScaleFactor>3))throw Error(label+' deviceScaleFactor must be 1–3');}
export function validateSizes(sizes:unknown){
  if(!Array.isArray(sizes)||!sizes.length||sizes.length>MAX_SIZES)throw Error('viewports must be a list of 1 to '+MAX_SIZES+' sizes');
  const seen=new Set<string>();
  for(const size of sizes as Size[]){
    if(!validId(size?.name))throw Error('Each size needs a name of lowercase letters, numbers, underscores or hyphens');
    if(size.name==='compare')throw Error('"compare" is not allowed as a size name');
    if(seen.has(size.name))throw Error('Duplicate size name '+size.name);seen.add(size.name);
    validateViewport(size,'Size '+size.name);
  }
  return sizes as Size[];
}
// Reads name=WIDTHxHEIGHT or name=WIDTHxHEIGHT@SCALE, such as mobile=390x844@2.
export function parseSize(text:string):Size{
  const m=/^([a-z0-9][a-z0-9_-]*)=(\d+)x(\d+)(?:@(\d+(?:\.\d+)?))?$/.exec(text);
  if(!m)throw Error('A size looks like name=WIDTHxHEIGHT, such as mobile=390x844 or tablet=768x1024@2');
  const size:Size={name:m[1]!,width:Number(m[2]),height:Number(m[3])};
  if(m[4]!==undefined)size.deviceScaleFactor=Number(m[4]);
  return validateSizes([size])[0]!;
}
export function validateWorkflow(w:Workflow){
  assertId(w.id);assertId(w.applicationId);str(w.name,'Workflow name');
  if(w.viewport)validateViewport(w.viewport);
  if(w.viewports!==undefined)validateSizes(w.viewports);
  if(!Array.isArray(w.steps)||!w.steps.length)throw Error('Workflow requires steps');
  for(const key of ['maskSelectors','maskText'] as const){const list=w[key];if(list!==undefined){if(!Array.isArray(list))throw Error(key+' must be a list');for(const value of list)str(value,key+' entry')}}
  const names=new Set<string>();
  for(const [i,s] of w.steps.entries()){
    try{
      if(s.sizes!==undefined){
        if(!Array.isArray(s.sizes)||!s.sizes.length)throw Error('sizes must be a list of size names');
        for(const n of s.sizes){if(!validId(n))throw Error('Invalid size name in sizes')}
      }
      switch(s.action){
      case 'goto':str(s.path,'path');break;
      case 'click':str(s.target?.css,'target.css');if(s.target.containsText!==undefined)str(s.target.containsText,'containsText');if(s.target.index!==undefined)integer(s.target.index,0,9999,'index');break;
      case 'wait':if(!s.selector&&s.ms===undefined)throw Error('wait requires selector or ms');if(s.ms!==undefined)integer(s.ms,0,60000,'ms');break;
      case 'capture':case 'discover':str(s.name,'name');if(names.has(s.name))throw Error('Duplicate capture name');names.add(s.name);if(s.action==='discover'){if(s.maxDepth!==undefined)integer(s.maxDepth,0,8,'maxDepth');if(s.maxPages!==undefined)integer(s.maxPages,1,150,'maxPages');}break;
      default:throw Error('Unknown action');
      }
    }catch(e){throw Error('Step '+(i+1)+': '+(e as Error).message)}
  }
  if(!names.size)throw Error('Workflow requires capture or discover steps');
  return w;
}
export async function getApp(root:string,id:string){assertId(id);const c=await json<Config>(resolve(root,'applications.json'));const found=c.applications.find(a=>a.id===id);if(!found)throw Error('Unknown application '+id);return validateApp(found)}
// The same app at another address for one run, such as a pull request preview. The configuration file is unchanged.
export function withBaseUrl(app:Application,baseUrl?:string):Application{
  if(baseUrl===undefined)return app;
  if(!URL.canParse(baseUrl))throw Error('--base-url must be a full URL, such as https://preview.example.com/');
  const changed=validateApp({...app,baseUrl});
  // A saved session belongs to the address it was made at and is never sent anywhere else.
  if(app.login.mode==='session'&&new URL(baseUrl).origin!==new URL(app.baseUrl).origin)throw Error('A saved session only works at '+new URL(app.baseUrl).origin+'; to use --base-url with another address, set login.mode to credentials or none');
  return changed;
}
export async function getWorkflow(root:string,id:string){assertId(id);const w=validateWorkflow(await json<Workflow>(resolve(root,'workflows',id+'.json')));if(w.id!==id)throw Error('Workflow filename and id do not match');return w}
