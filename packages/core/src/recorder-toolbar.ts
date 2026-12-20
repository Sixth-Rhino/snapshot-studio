// Runs inside the recorded page: click recording, the toolbar and the Hide button. Playwright injects this function
// as source text, so it must not use anything from outside itself. Node coverage cannot measure it (the browser tests
// exercise it), so test:coverage leaves this file out.
export function installRecorder(){
 if((window as any).__snapshotRecorderInstalled)return;
 (window as any).__snapshotRecorderInstalled=true;
 const barId='__snapshot-toolbar';
 const css=(s:string)=>CSS.escape(s);
 const label=(el:Element)=>(el.getAttribute('aria-label')||(el as HTMLElement).innerText||el.getAttribute('title')||'').replace(/\s+/g,' ').trim();
 const risky=/\b(delete|destroy|remove|archive|revoke|refund|publish|unpublish|send|submit|save|purchase|checkout|pay|cancel|confirm|invite|upload|import|export|logout|log out|sign out|disable|enable|reset|approve|reject|deactivate|create|add|update|edit)\b/i;
 const selectorFor=(el:Element)=>{
  const testid=el.getAttribute('data-testid');
  if(testid)return '[data-testid="'+css(testid)+'"]';
  // Generated IDs (React, Radix) change between visits, so fall back to the position on the page.
  if(el.id&&!/[:_]r_|^:|\d{4,}/.test(el.id)&&!el.matches('tr,[role=row]'))return '#'+css(el.id);
  if(el.matches('a[href]'))return 'a[href="'+css(el.getAttribute('href')!)+'"]';
  const parts:string[]=[];let node:Element|null=el;
  while(node&&node!==document.documentElement){const parent:Element|null=node.parentElement;if(!parent)break;parts.unshift(node.localName+':nth-child('+(Array.from(parent.children).indexOf(node)+1)+')');node=parent}
  return 'html > '+parts.join(' > ');
 };
 // While hiding, the next press picks something to mask instead of using the app.
 let picking=false,report=(_text:string)=>{};
 for(const type of ['pointerdown','mousedown','pointerup','mouseup','click'])window.addEventListener(type,e=>{
  if(!picking||!(e.target instanceof Element)||e.target.id===barId)return;
  e.preventDefault();e.stopImmediatePropagation();
  if(type!=='click')return;
  picking=false;
  const el=e.target as HTMLElement,text=(el.innerText||'').replace(/\s+/g,' ').trim();
  // Names are hidden wherever they appear; numbers and blocks of content are hidden where they are.
  const mask=/\p{L}{3}/u.test(text)&&text.length<=80&&!el.children.length?{text}:{css:selectorFor(el)};
  el.style.filter='blur(6px)';
  void (window as any).__snapshotControl('hide',mask).then(report,()=>report('Failed; see the terminal'));
 },true);
 document.addEventListener('click',e=>{
  if(!(e.target instanceof Element)||e.target.id===barId)return;
  const el=e.target.closest('a[href],button,[role=button],[role=link],[role=tab],[role=menuitem],[data-testid],summary')||e.target.closest('tr')||e.target;
  const text=label(el),href=el.closest('a[href]')?.getAttribute('href');
  if(el.closest('form')||el.getAttribute('type')==='submit'||risky.test(text.replace(/[-_]/g,' '))|| (href && /^(mailto|tel|javascript):/i.test(href))){e.preventDefault();e.stopImmediatePropagation();return}
  const testid=el.getAttribute('data-testid'),selector=selectorFor(el);
  // Table rows move and their counts and dates change: identify a row by its name (first line of text).
  let byName:{css:string;containsText:string}|undefined;
  if(el.matches('tr,[role=row]')){
   const lines=(row:Element)=>(row as HTMLElement).innerText.split(/[\n\t]/).map(s=>s.replace(/\s+/g,' ').trim()).filter(Boolean);
   const name=lines(el)[0],rows=testid?selector:selector.replace(/:nth-child\(\d+\)$/,'');
   if(name&&name.length<120&&Array.from(document.querySelectorAll(rows)).filter(row=>lines(row).includes(name)).length===1)byName={css:rows,containsText:name};
  }
  const matches=Array.from(document.querySelectorAll(selector));
  const target=byName||{css:selector,...(matches.length>1?{index:matches.indexOf(el)}:{}),...(text&&text.length<120?{expectedText:text}:{})};
  void (window as any).__snapshotRecordClick({target,label:text.slice(0,120)}).catch(()=>{});
 },true);
 if(window!==window.top||typeof (window as any).__snapshotControl!=='function')return;
 const bar=document.createElement('div');bar.id=barId;
 bar.style.cssText='position:fixed;top:8px;left:50%;transform:translateX(-50%);white-space:nowrap;z-index:2147483647;pointer-events:auto';
 const box=document.createElement('div');
 box.style.cssText='display:flex;gap:8px;align-items:center;padding:8px 10px;border-radius:8px;background:#172236;color:#fff;font:13px system-ui,sans-serif;box-shadow:0 4px 16px #0006';
 const status=document.createElement('span');status.textContent='Ctrl+Shift+S captures';
 report=text=>{status.textContent=text};
 const send=async(command:string)=>{try{status.textContent=await (window as any).__snapshotControl(command)}catch{status.textContent='Failed; see the terminal'}};
 const button=(label:string,command:string)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='font:inherit;padding:5px 12px;border:0;border-radius:5px;background:#fff;color:#172236;cursor:pointer';b.onclick=()=>{if(command!=='pick'){void send(command);return}picking=!picking;report(picking?'Click what to hide (Esc cancels)':'Cancelled')};box.append(b)};
 button('Capture','capture');button('Hide','pick');button('Done','done');box.append(status);
 bar.attachShadow({mode:'open'}).append(box);
 // Keep presses on the toolbar from closing the app's menus and popovers.
 for(const type of ['pointerdown','mousedown','pointerup','mouseup','click'])bar.addEventListener(type,e=>e.stopPropagation());
 document.addEventListener('keydown',e=>{if(e.ctrlKey&&e.shiftKey&&e.code==='KeyS'&&!e.repeat){e.preventDefault();e.stopImmediatePropagation();void send('capture')}},true);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&picking){e.preventDefault();e.stopImmediatePropagation();picking=false;report('Cancelled')}},true);
 const attach=()=>{if(document.body&&!bar.isConnected)document.documentElement.append(bar)};
 attach();setInterval(attach,500);
}
