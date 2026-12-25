import test from 'node:test';
import assert from 'node:assert/strict';
import {page,settle} from './helpers/home-page.mjs';

const releaseFixture=(platform,arch,extra={})=>({platform,arch,version:'0.1.0',fileName:`PaperKnow-0.1.0-${platform}-${arch}.${platform==='macos'?'dmg':'exe'}`,bytes:120*1024*1024,sha256:'a'.repeat(64),downloadUrl:`/api/desktop/download/${platform}/${arch}`,signed:false,minSystem:platform==='macos'?'macOS 13 或更高版本':'Windows 10 或更高版本',format:platform==='macos'?'dmg':'exe',...extra});
const allReleases=()=>[releaseFixture('macos','arm64'),releaseFixture('macos','x64'),releaseFixture('windows','x64')];
const desktopResponse=(w,data)=>{w.fetch=async path=>({ok:path!=='/api/auth/me',status:path==='/api/auth/me'?401:200,json:async()=>path==='/api/desktop/releases'?data:{ai:false}});};

test('desktop download cards use published API files, switch Mac architectures, and show honest metadata',async t=>{
 let calls=0;
 const d=await page(t,null,w=>{desktopResponse(w,{version:'0.1.0',releases:allReleases()});const fetch=w.fetch;w.fetch=(path,...rest)=>{if(path==='/api/desktop/releases')calls++;return fetch(path,...rest);};});
 const mac=d.querySelector('[data-desktop-card="macos"]'),windows=d.querySelector('[data-desktop-card="windows"]');
 assert.equal(calls,1);
 assert.equal(mac.querySelector('[data-desktop-status]').textContent,'v0.1.0');
 assert.equal(mac.querySelector('[data-desktop-download]').getAttribute('href'),'/api/desktop/download/macos/arm64');
 assert.equal(windows.querySelector('[data-desktop-download]').getAttribute('href'),'/api/desktop/download/windows/x64');
 assert.match(mac.querySelector('[data-desktop-meta]').textContent,/120.0 MB/);
 assert.match(mac.querySelector('[data-desktop-meta]').textContent,/macOS 13/);
 assert.match(mac.querySelector('code').textContent,new RegExp('a'.repeat(64)));
 assert.match(d.querySelector('#desktop-download-notice').textContent,/尚未签名/);
 assert.match(d.querySelector('#desktop-faq-status').textContent,/v0.1.0 已提供下载/);
 d.querySelector('input[name="desktop-mac-arch"][value="x64"]').click();
 assert.equal(mac.querySelector('[data-desktop-download]').getAttribute('href'),'/api/desktop/download/macos/x64');
 assert.equal(calls,1,'switching hardware does not create a second request');
 assert.equal(mac.getAttribute('aria-busy'),'false');
});

test('desktop release loading and failure never expose fake links, and retry recovers from the same API',async t=>{
 let resolveReleases;
 const d=await page(t,null,w=>{w.fetch=async path=>path==='/api/desktop/releases'?new Promise(resolve=>{resolveReleases=resolve;}):({ok:false,status:401,json:async()=>({})});});
 assert.equal(d.querySelector('[data-desktop-card]').getAttribute('aria-busy'),'true');
 assert.equal(d.querySelector('[data-desktop-download]'),null);
 resolveReleases({ok:false,status:503});
 await settle();
 assert.match(d.querySelector('#desktop-download-notice').textContent,/暂时无法获取/);
 assert.equal(d.querySelector('[data-desktop-download]'),null);
 assert.equal(d.querySelector('#desktop-download-retry').hidden,false);
 desktopResponse(d.defaultView,{version:'0.1.0',releases:[releaseFixture('windows','x64')]});
 d.querySelector('#desktop-download-retry').click();
 await settle();
 assert.ok(d.querySelector('[data-desktop-download="windows/x64"]'));
 assert.equal(d.querySelector('[data-desktop-card="macos"] a'),null);
});

test('desktop downloads reject untrusted paths and malformed release metadata without injecting content',async t=>{
 const malicious=[
  releaseFixture('macos','arm64',{downloadUrl:'https://untrusted.invalid/install.dmg'}),
  releaseFixture('macos','x64',{bytes:0}),
  releaseFixture('windows','x64',{downloadUrl:'javascript:alert(1)'}),
  releaseFixture('windows','arm64'),
  releaseFixture('windows','x64',{sha256:'missing'}),
  releaseFixture('windows','x64',{fileName:'../../malware.exe'})
 ];
 const d=await page(t,null,w=>desktopResponse(w,{version:'0.1.0',releases:malicious}));
 assert.equal(d.querySelector('[data-desktop-download]'),null);
 assert.match(d.querySelector('#desktop-download-notice').textContent,/暂无已发布/);
 const safe=await page(t,null,w=>desktopResponse(w,{version:'0.1.0',releases:[releaseFixture('windows','x64',{minSystem:'<img src=x onerror=alert(1)>'})]}));
 assert.equal(safe.querySelector('[data-desktop-meta] img'),null);
 assert.match(safe.querySelector('[data-desktop-card="windows"] [data-desktop-meta]').textContent,/<img/);
});

function checkClient(d,selected){
 const buttons=[...d.querySelectorAll('#download button[data-client]')];
 assert.deepEqual(buttons.map(button=>button.dataset.client),['windows','macos']);
 for(const button of buttons){
  const platform=button.dataset.client,expanded=platform===selected;
  assert.equal(button.getAttribute('aria-controls'),'download-'+platform);
  assert.equal(button.getAttribute('aria-expanded'),String(expanded));
  const card=d.getElementById('download-'+platform);
  assert.equal(card.dataset.desktopCard,platform);
  assert.equal(card.hidden,!expanded);
 }
 assert.equal(d.querySelector('.desktop-release-foot').hidden,!selected);
 assert.ok(d.querySelector('#download a[href="/workspace.html#home"]'));
}

test('keyboard-accessible platform buttons toggle one release at a time and remember the Mac architecture',async t=>{
 const d=await page(t,null,w=>desktopResponse(w,{version:'0.1.0',releases:allReleases()}));
 const requests=[];
 d.defaultView.fetch=async path=>{requests.push(path);return {ok:false};};
 checkClient(d,null);
 const intel=d.querySelector('input[name="desktop-mac-arch"][value="x64"]');
 for(const [index,platform] of ['macos','windows','macos'].entries()){
  const button=d.querySelector('button[data-client="'+platform+'"]');
  assert.equal(button.type,'button');
  assert.equal(button.tabIndex,0);
  button.focus();
  button.click();
  assert.equal(d.activeElement,button);
  checkClient(d,platform);
  if(index===0)intel.click();
  assert.equal(intel.checked,true);
  assert.ok(d.querySelector('#download-'+platform+' [data-desktop-download="'+platform+'/x64"]'));
 }
 d.querySelector('button[data-client="macos"]').click();
 checkClient(d,null);
 assert.deepEqual(requests,[]);
});

test('saved download fragments and later hash changes reveal the correct platform even before release information arrives',async t=>{
 let resolveReleases;
 const d=await page(t,null,w=>{
  w.history.replaceState(null,'','#download-windows');
  const fetch=w.fetch;
  w.fetch=path=>path==='/api/desktop/releases'?new Promise(resolve=>{resolveReleases=resolve;}):fetch(path);
 });
 const w=d.defaultView;
 checkClient(d,'windows');
 assert.equal(d.querySelector('#download-windows').getAttribute('aria-busy'),'true');
 assert.equal(d.querySelector('[data-desktop-download]'),null);
 w.history.replaceState(null,'','#download-macos');
 w.dispatchEvent(new w.HashChangeEvent('hashchange'));
 checkClient(d,'macos');
 resolveReleases({ok:true,json:async()=>({releases:[releaseFixture('windows','x64'),releaseFixture('macos','x64')]})});
 await settle();
 checkClient(d,'macos');
 const mac=d.querySelector('#download-macos');
 assert.equal(mac.getAttribute('aria-busy'),'false');
 assert.equal(mac.querySelector('[data-desktop-status]').textContent,'暂未提供');
 assert.ok(mac.querySelector('[data-desktop-action] button').disabled);
 mac.querySelector('input[value="x64"]').click();
 assert.ok(mac.querySelector('[data-desktop-download="macos/x64"]'));
});

test('hero shortcuts reveal and focus their platform, including repeated activations and offline recovery',async t=>{
 const d=await page(t,'offline');
 for(const platform of ['windows','macos','macos']){
  const shortcut=d.querySelector('.hero a[href="#download-'+platform+'"]');
  shortcut.focus();
  shortcut.click();
  checkClient(d,platform);
  assert.equal(d.activeElement,d.querySelector('button[data-client="'+platform+'"]'));
  const card=d.getElementById('download-'+platform);
  assert.equal(card.querySelector('[data-desktop-status]').textContent,'暂时不可用');
  assert.ok(card.querySelector('[data-desktop-action] button').disabled);
  assert.equal(card.querySelector('[data-desktop-download]'),null);
 }
 desktopResponse(d.defaultView,{releases:[releaseFixture('macos','arm64',{signed:true})]});
 d.querySelector('#desktop-download-retry').click();
 await settle();
 checkClient(d,'macos');
 assert.ok(d.querySelector('#download-macos [data-desktop-download="macos/arm64"]'));
 assert.doesNotMatch(d.querySelector('#desktop-download-notice').textContent,/尚未签名/);
});

test('modified sample and platform shortcuts preserve native link behavior without opening previews',async t=>{
 const d=await page(t,null),w=d.defaultView;
 for(const link of d.querySelectorAll('.clientlinks a,#sample-grid a')){
  for(const options of [{metaKey:true},{ctrlKey:true},{altKey:true},{shiftKey:true},{button:1}]){
   let handled;
   d.addEventListener('click',event=>{
    handled=event.defaultPrevented;
    event.preventDefault(); // Keep JSDOM from attempting external navigation.
   },{once:true});
   link.dispatchEvent(new w.MouseEvent('click',{...options,bubbles:true,cancelable:true}));
   assert.equal(handled,false,link.href);
   assert.equal(d.querySelector('#sample-viewer').open,false);
   checkClient(d,null);
  }
 }
});

test('unknown platform fragments and invalid release lists never produce an install action',async t=>{
 for(const releases of [null,{},Array(21).fill(releaseFixture('windows','x64'))]){
  const d=await page(t,null,w=>{
   w.history.replaceState(null,'','#download-windows-extra');
   desktopResponse(w,{releases});
  });
  checkClient(d,null);
  d.querySelector('button[data-client="windows"]').click();
  checkClient(d,'windows');
  assert.equal(d.querySelector('[data-desktop-download]'),null);
  assert.equal(d.querySelector('#desktop-download-retry').hidden,false);
  assert.match(d.querySelector('#desktop-download-notice').textContent,/暂时无法获取/);
 }
});
