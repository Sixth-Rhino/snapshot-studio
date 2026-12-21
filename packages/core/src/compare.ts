import { readdir, readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { resolve, join, relative, sep } from 'node:path';
import { chromium, type Page } from 'playwright';
import { assertId, json, writeJson } from './model.ts';
import { esc } from './engine.ts';

export type CaptureDiff={name:string;status:'same'|'changed'|'added'|'removed'|'unreadable';changedPixels?:number;percent?:number;from?:{file:string;width:number;height:number};to?:{file:string;width:number;height:number};diff?:string};
export type SizeDiff={size:string;status:'compared'|'added'|'removed';captures:CaptureDiff[]};
export type Comparison={version:1;applicationId:string;workflowId:string;from:string;to:string;comparedAt:string;changed:boolean;sizes:SizeDiff[];dir:string};

const NOT_RUNS=new Set(['compare']);
// Run folder names start with a timestamp, so alphabetical order is oldest to newest.
export async function listRuns(root:string,appId:string,workflowId:string){
 assertId(appId);assertId(workflowId);
 const base=resolve(root,'captures',appId,workflowId);
 let names:string[];
 try{names=await readdir(base)}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return [];throw e}
 const runs:string[]=[];
 for(const name of names.sort()){
  if(NOT_RUNS.has(name))continue;
  try{await access(join(base,name,'manifest.json'));runs.push(name)}catch{}
 }
 return runs;
}
// "latest" and "previous" mean the newest and the one before it; anything else is a run folder name.
export function pickRun(runs:string[],ref:string|undefined,fallback:'latest'|'previous'){
 const want=ref??fallback;
 if(want==='latest'||want==='previous'){
  const run=runs[runs.length-(want==='latest'?1:2)];
  if(!run)throw Error('Need '+(want==='latest'?'at least one run':'at least two runs')+' to compare; found '+runs.length);
  return run;
 }
 if(!runs.includes(want))throw Error('No run named '+want+'. Runs: '+(runs.join(', ')||'none'));
 return want;
}
const unitsOf=async(dir:string)=>{
 const m=await json<any>(join(dir,'manifest.json'));
 if(Array.isArray(m.sizes))return new Map<string,{dir:string;captures:any[]}>(await Promise.all((m.sizes as any[]).map(async s=>[s.name,{dir:join(dir,s.dir),captures:(await json<any>(join(dir,s.dir,'manifest.json'))).captures}] as [string,{dir:string;captures:any[]}])));
 return new Map([['',{dir,captures:m.captures as any[]}]]);
};
const DIFF_SCRIPT=`async ([a,b,tolerance])=>{
 const load=src=>new Promise((ok,fail)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>fail(new Error('image'));i.src=src});
 const [x,y]=await Promise.all([load(a),load(b)]);
 const w=Math.max(x.width,y.width),h=Math.max(x.height,y.height);
 const read=i=>{const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(i,0,0);return g.getImageData(0,0,w,h)};
 const A=read(x),B=read(y),out=document.createElement('canvas');out.width=w;out.height=h;
 const g=out.getContext('2d'),O=g.createImageData(w,h);let changed=0;
 for(let p=0;p<w*h*4;p+=4){
  const gone=A.data[p+3]===0||B.data[p+3]===0;
  const d=gone||Math.abs(A.data[p]-B.data[p])>tolerance||Math.abs(A.data[p+1]-B.data[p+1])>tolerance||Math.abs(A.data[p+2]-B.data[p+2])>tolerance;
  if(d){changed++;O.data[p]=255;O.data[p+1]=0;O.data[p+2]=60;O.data[p+3]=255}
  else{const v=Math.round((B.data[p]+B.data[p+1]+B.data[p+2])/3*0.25+190);O.data[p]=O.data[p+1]=O.data[p+2]=v;O.data[p+3]=255}
 }
 g.putImageData(O,0,0);
 return {changed,total:w*h,diff:changed?out.toDataURL('image/png'):null,from:[x.width,x.height],to:[y.width,y.height]};
}`;
const dataUrl=async(path:string)=>'data:image/png;base64,'+(await readFile(path)).toString('base64');
async function diffImages(page:Page,fromPath:string,toPath:string,tolerance:number){
 return page.evaluate(`(${DIFF_SCRIPT})(${JSON.stringify([await dataUrl(fromPath),await dataUrl(toPath),tolerance])})`) as Promise<{changed:number;total:number;diff:string|null;from:number[];to:number[]}>;
}
// Compares screenshots of two runs, matching them by capture name (and by screen size when there are several).
// A pixel counts as changed when any colour channel differs by more than the tolerance.
export async function compareRuns(root:string,appId:string,workflowId:string,options:{from?:string;to?:string;tolerance?:number;size?:string}={}):Promise<Comparison>{
 const runs=await listRuns(root,appId,workflowId);
 const from=pickRun(runs,options.from,'previous'),to=pickRun(runs,options.to,'latest');
 if(from===to)throw Error('Pick two different runs');
 const base=resolve(root,'captures',appId,workflowId);
 const out=join(base,'compare',to+'-vs-'+from);
 await mkdir(out,{recursive:true});
 const [A,B]=await Promise.all([unitsOf(join(base,from)),unitsOf(join(base,to))]);
 const tolerance=options.tolerance??16;
 const result:Comparison={version:1,applicationId:appId,workflowId,from,to,comparedAt:new Date().toISOString(),changed:false,sizes:[],dir:out};
 const browser=await chromium.launch({headless:true,executablePath:process.env.SNAPSHOT_CHROMIUM||undefined});
 try{
  const page=await browser.newPage();
  const sizeNames=[...new Set([...A.keys(),...B.keys()])].filter(n=>!options.size||n===options.size);
  if(options.size&&!sizeNames.length)throw Error('Neither run has a size named '+options.size);
  for(const size of sizeNames){
   const a=A.get(size),b=B.get(size);
   if(!a||!b){result.sizes.push({size,status:a?'removed':'added',captures:[]});result.changed=true;continue}
   const entry:SizeDiff={size,status:'compared',captures:[]};
   const left=new Map<string,any>(a.captures.map(c=>[c.name,c])),right=new Map<string,any>(b.captures.map(c=>[c.name,c]));
   for(const name of new Set([...left.keys(),...right.keys()])){
    const l=left.get(name),r=right.get(name);
    if(!l||!r){entry.captures.push({name,status:l?'removed':'added'});continue}
    const fromPath=join(a.dir,l.file),toPath=join(b.dir,r.file);
    try{
     const d=await diffImages(page,fromPath,toPath,tolerance);
     const item:CaptureDiff={name,status:d.changed?'changed':'same',changedPixels:d.changed,percent:Math.round(d.changed/d.total*10000)/100,from:{file:fromPath,width:d.from[0]!,height:d.from[1]!},to:{file:toPath,width:d.to[0]!,height:d.to[1]!}};
     if(d.diff){const file=(size?size+'-':'')+l.file.replace(/\.png$/,'')+'-diff.png';await writeFile(join(out,file),Buffer.from(d.diff.split(',')[1]!,'base64'));item.diff=file}
     entry.captures.push(item);
    }catch{entry.captures.push({name,status:'unreadable'})}
   }
   result.sizes.push(entry);
  }
 }finally{await browser.close()}
 result.changed=result.changed||result.sizes.some(s=>s.captures.some(c=>c.status!=='same'));
 await writeJson(join(out,'report.json'),result);
 await comparePage(out,result);
 return result;
}
async function comparePage(out:string,r:Comparison){
 // Links are relative to the report, so the whole captures folder can be moved or zipped.
 const fileUrl=(path:string)=>relative(out,path).split(sep).map(encodeURIComponent).join('/');
 const sections=r.sizes.map(s=>{
  const rows=s.captures.map(c=>{
   const label=c.status==='changed'?c.percent+'% of pixels differ':c.status;
   const images=c.status==='changed'||c.status==='same'?'<div class="row"><figure><figcaption>Before</figcaption><img loading="lazy" src="'+esc(fileUrl(c.from!.file))+'"></figure><figure><figcaption>After</figcaption><img loading="lazy" src="'+esc(fileUrl(c.to!.file))+'"></figure>'+(c.diff?'<figure><figcaption>Difference</figcaption><img loading="lazy" src="'+esc(encodeURIComponent(c.diff))+'"></figure>':'')+'</div>':'';
   return '<section class="'+esc(c.status)+'"><h3>'+esc(c.name)+' — '+esc(label)+'</h3>'+(c.status==='changed'?images:'')+'</section>';
  }).join('');
  return '<h2>'+esc(s.size||'Screenshots')+(s.status!=='compared'?' — '+esc(s.status)+' in the later run':'')+'</h2>'+(rows||'<p>No screenshots.</p>');
 }).join('');
 const summary=r.sizes.flatMap(s=>s.captures);
 const count=(k:string)=>summary.filter(c=>c.status===k).length;
 await writeFile(join(out,'index.html'),`<!doctype html><html lang="en"><meta charset="utf-8"><title>Comparison — Snapshot Studio</title><style>body{margin:0;padding:24px;font:15px system-ui,sans-serif;background:#f4f6fa;color:#172236}.row{display:flex;gap:12px;align-items:flex-start}figure{margin:0;flex:1;min-width:0}figcaption{font-weight:600;margin-bottom:4px}img{width:100%;border:1px solid #dce2ea;background:#fff}section{background:#fff;border:1px solid #dce2ea;border-radius:8px;padding:12px 16px;margin:12px 0}section.same{opacity:.6}section.changed{border-color:#d33}h3{margin:0 0 8px;font-size:16px}</style><h1>${esc(r.workflowId)}: ${esc(r.from)} → ${esc(r.to)}</h1><p>${count('changed')} changed · ${count('same')} unchanged · ${count('added')} added · ${count('removed')} removed${count('unreadable')?' · '+count('unreadable')+' unreadable':''}</p>${sections}</html>`);
}
