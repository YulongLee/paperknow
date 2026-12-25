import test from 'node:test';
import assert from 'node:assert/strict';
import {page} from './helpers/home-page.mjs';

const previewGroups=[
 [
  ['文献问答','category/literature?view=answer','如何计算课堂参与率'],
  ['双语对照','category/literature?view=translation','中文译文'],
  ['高亮笔记','category/literature?view=reading','我的笔记']
 ],
 [
  ['论文提纲','tool/writing','8,000 字'],
  ['初稿撰写','tool/writing','初稿节选'],
  ['终稿检查','tool/writing','终稿核对清单']
 ],
 [
  ['重复率检测','category/detection?view=web','相似来源'],
  ['AI 率检测','category/detection?view=ai','疑似片段'],
  ['降重复率','category/reduce','改写示例'],
  ['降 AI 率','category/aigc','修改后']
 ],
 [
  ['PPT 创作','category/ppt','毕业论文答辩'],
  ['格式排版','category/format','格式模板'],
  ['科研绘图','category/research?mode=basic','各组课堂回应人数'],
  ['公式编辑','category/research?mode=formula','LaTeX']
 ]
];
function checkSelection(list,selected){
 const tabs=[...list.querySelectorAll('[role="tab"]')];
 assert.equal(list.hidden,false);
 assert.ok(tabs[selected]);
 for(const [i,tab] of tabs.entries()){
  const panel=list.ownerDocument.getElementById(tab.getAttribute('aria-controls'));
  assert.equal(panel.getAttribute('role'),'tabpanel');
  assert.equal(panel.getAttribute('aria-labelledby'),tab.id);
  assert.equal(tab.getAttribute('aria-selected'),String(i===selected),tab.id);
  assert.equal(tab.tabIndex,i===selected?0:-1,tab.id);
  assert.equal(panel.hidden,i!==selected,panel.id);
 }
 return list.ownerDocument.getElementById(tabs[selected].getAttribute('aria-controls'));
}
function pressKey(d,key,options={}){
 const event=new d.defaultView.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...options});
 d.activeElement.dispatchEvent(event);
 return event.defaultPrevented;
}

test('four independent preview cards switch content and action links for all fourteen tools without changing direct entries',async t=>{
 const d=await page(t,null),cards=[...d.querySelectorAll('#capabilities .feat')];
 const categories=['writing','literature','detection','reduce','aigc','ppt','format','research'];
 const checkLinks=()=>{
  for(const selector of ['#product a','#main-nav [data-research-category]']){
   assert.deepEqual([...d.querySelectorAll(selector)].map(link=>link.getAttribute('href')),categories.map(key=>'/workspace.html#category/'+key));
  }
 };
 checkLinks();
 assert.equal(cards.length,previewGroups.length);
 const lists=cards.map(card=>card.querySelector('[role="tablist"]'));
 const selected=lists.map(()=>0);
 for(const [i,card] of cards.entries()){
  const tabs=[...lists[i].querySelectorAll('[role="tab"]')];
  assert.deepEqual(tabs.map(tab=>tab.textContent.trim()),previewGroups[i].map(([label])=>label));
  const action=card.querySelector('a.forward');
  assert.equal(action.getAttribute('href'),'/workspace.html#'+previewGroups[i][0][1]);
  for(const [j,[label,route,example]] of previewGroups[i].entries()){
   tabs[j].click();
   selected[i]=j;
   lists.forEach((list,k)=>checkSelection(list,selected[k]));
   const panel=card.querySelector('[role="tabpanel"]:not([hidden])');
   assert.ok(panel.textContent.includes(example),label);
   assert.equal(action.getAttribute('href'),'/workspace.html#'+route,label);
   assert.ok(tabs[j].dataset.label?.trim(),label);
   assert.equal(action.getAttribute('aria-label'),tabs[j].dataset.label);
   for(const other of card.querySelectorAll('[role="tabpanel"]'))assert.equal(other.inert,other!==panel);
  }
 }
 checkLinks();
 assert.equal(d.location.hash,'');
});

test('arrow keys wrap within the focused preview and leave browser shortcuts and neighboring previews alone',async t=>{
 const d=await page(t,null);
 const groups=[...d.querySelectorAll('.hero [role="tablist"],#capabilities [role="tablist"]')];
 assert.equal(groups.length,5);
 for(const group of groups){
  const tabs=[...group.querySelectorAll('[role="tab"]')],last=tabs.length-1;
  const neighbors=groups.filter(other=>other!==group);
  const selections=()=>neighbors.map(other=>other.querySelector('[aria-selected="true"]').id);
  const before=selections();
  tabs.find(tab=>tab.tabIndex===0).focus();
  for(const [key,index] of [['Home',0],['ArrowLeft',last],['ArrowRight',0],['End',last],['Home',0]]){
   assert.equal(pressKey(d,key),true,key);
   checkSelection(group,index);
   assert.equal(d.activeElement,tabs[index]);
   if(group.closest('.feat'))assert.equal(group.closest('.feat').querySelector('a.forward').getAttribute('href'),tabs[index].dataset.href);
  }
  for(const modifier of ['altKey','ctrlKey','metaKey']){
   assert.equal(pressKey(d,'ArrowRight',{[modifier]:true}),false);
   assert.equal(d.activeElement,tabs[0]);
   checkSelection(group,0);
  }
  assert.deepEqual(selections(),before);
 }
});

test('the hero opens on the draft and keeps a manual selection through idle time, resizing and dialogs',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']});
 const d=await page(t,'offline'),w=d.defaultView,list=d.querySelector('.hero [role="tablist"]');
 const tabs=[...list.querySelectorAll('[role="tab"]')];
 assert.deepEqual(tabs.map(tab=>tab.textContent.trim()),['论文提纲','正文片段','答辩 PPT']);
 assert.match(checkSelection(list,1).textContent,/模拟数据/);
 tabs[0].click();
 assert.match(checkSelection(list,0).textContent,/8,000 字/);
 tabs[2].click();
 assert.match(checkSelection(list,2).textContent,/讲稿/);
 const features=[...d.querySelectorAll('#capabilities [role="tablist"]')];
 for(const group of features)group.querySelectorAll('[role="tab"]')[1].click();
 d.querySelector('#about-button').click();
 d.querySelector('#dialog-close').click();
 w.dispatchEvent(new w.Event('resize'));
 d.dispatchEvent(new w.Event('visibilitychange'));
 for(const elapsed of [5500,55000]){
  t.mock.timers.tick(elapsed);
  checkSelection(list,2);
  for(const group of features)checkSelection(group,1);
 }
});

test('public sample cards open the matching local file preview and restore focus when closed',async t=>{
 const d=await page(t,null),viewer=d.querySelector('#sample-viewer');
 const list=viewer.querySelector('[role="tablist"]');
 const cards=[...d.querySelectorAll('#sample-grid a')];
 assert.deepEqual(cards.map(card=>card.dataset.sample),['paper','report','slides']);
 const requests=[];
 d.defaultView.fetch=async path=>{requests.push(path);return {ok:false};};
 for(const [i,card] of cards.entries()){
  card.focus();
  card.click();
  assert.ok(viewer.open);
  assert.equal(d.activeElement.id,'show-'+card.dataset.sample);
  const panel=checkSelection(list,i);
  assert.ok(panel.querySelector('a[download][href="'+card.getAttribute('href')+'"]'));
  if(card.dataset.sample==='report'){
   assert.match(panel.textContent,/两份自制示例材料.*不代表全网查重率/);
   assert.match(panel.textContent,/匹配来源/);
   assert.match(panel.querySelector('mark').textContent,/学习者已有知识/);
  }
  pressKey(d,'ArrowRight');
  checkSelection(list,(i+1)%cards.length);
  viewer.querySelector('.icon-button').click();
  assert.equal(viewer.open,false);
  assert.equal(d.activeElement,card);
 }
 assert.deepEqual(requests,[]);
});

test('browsers without native modal support retain the direct sample file links',async t=>{
 const d=await page(t,null,w=>{w.HTMLDialogElement.prototype.showModal=undefined;});
 const files=['classroom-draft.docx','comparison-result.json','classroom-defense.pptx'];
 const links=[...d.querySelectorAll('#sample-grid a')];
 assert.deepEqual(links.map(a=>a.pathname),files.map(file=>'/samples/'+file));
 for(const link of links)assert.equal(link.hasAttribute('aria-haspopup'),false);
});
