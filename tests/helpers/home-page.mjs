// Keep each JSDOM suite in its own test process so repeated full homepage renders fit the release worker.
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
export const html=await readFile(new URL('../../dist/index.html',import.meta.url),'utf8');
const code=await readFile(new URL('../../dist/home-app.js',import.meta.url),'utf8');

export const settle=()=>new Promise(resolve=>setImmediate(resolve));
export async function page(t,user,prepare){
 const dom=new JSDOM(html,{url:'http://localhost/',runScripts:'outside-only'});
 t.after(()=>dom.window.close());
 const w=dom.window;
 w.matchMedia=query=>({media:query,matches:false,addEventListener(){},removeEventListener(){}});
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
 w.localStorage.setItem('paperknow-local-profile',JSON.stringify({name:'过期本地昵称'}));
 w.fetch=async path=>{
  if(user==='offline')throw new Error('offline');
  const ok=path!=='/api/auth/me'||!!user;
  return {ok,status:ok?200:401,json:async()=>path==='/api/auth/me'?{user}:path==='/api/desktop/releases'?{version:'0.1.0',releases:[]}:{ai:false}};
 };
 prepare?.(w);
 w.eval(code);
 await settle();
 return w.document;
}
