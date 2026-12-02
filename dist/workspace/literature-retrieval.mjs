import {literatureParagraphs,selectReadingMaterials} from './literature-ai-model.mjs';
export const isReadingFollowUp=question=>!/^(这篇|该篇|这项研究|this (?:paper|article)|the (?:paper|article))/i.test(String(question))&&/^(那|这|它|他们|为什么|还有|具体|进一步|what about|why|how so|and\b)/i.test(String(question))&&String(question).length<80;
const cache=new Map(),stop=new Set('the and for with this that from what which how why are was were does paper study article please explain these those using research'.split(' '));
const concepts=[[/缩放|方差|sqrt|scale|variance|为什么.*除/i,'variance dot products independent random variables scaling sqrt'],[/方法|模型|架构|机制|算法|method|approach|architecture|algorithm/i,'method approach architecture algorithm model mechanism'],[/结果|发现|结论|性能|准确|精度|分数|多少|效果|result|finding|accuracy|score|performance/i,'result finding conclusion accuracy precision recall performance score bleu f1'],[/数据|样本|训练|实验|dataset|experiment|training/i,'data dataset sample training experiment evaluation'],[/图表|图片|架构图|figure|diagram/i,'figure diagram architecture'],[/表格|数据表|table/i,'table data result'],[/公式|方程|formula|equation/i,'equation formula attention'],[/局限|不足|缺点|限制|limitation|weakness/i,'limitation weakness discussion future limitation'],[/研究了什么|问题|贡献|创新|目的|摘要|总结|概括|贡献|abstract|contribution|summary|overview/i,'abstract introduction conclusion contribution problem objective purpose summary']];
function terms(text){const low=String(text).toLowerCase(),out=new Set((low.match(/[a-z][a-z0-9_-]{1,40}|\d+(?:\.\d+)?/g)||[]).filter(t=>!stop.has(t)));for(const run of low.match(/[\p{Script=Han}]+/gu)||[])for(let i=0;i<run.length-1;i++)out.add(run.slice(i,i+2));return out;}
// Keep the object type and the whole number together. A bare "4" also occurs
// in equations, prose and unrelated tables and is insufficient for retrieval.
function numberedObjects(text){
 const normalized=String(text||'').normalize('NFKC'),objects=[];
 const labels=/(图|表|\bfig(?:ure)?s?\.?|\btables?)\s*(S?\d+(?:[.\-]\d+)*(?:[a-z])?)(?![a-z0-9])/gi;
 for(const match of normalized.matchAll(labels)){
  const type=/^(?:图|fig)/i.test(match[1])?'图':'表';
  const label=type+' '+match[2].toUpperCase();
  const before=normalized.slice(normalized.lastIndexOf('\n',match.index-1)+1,match.index);
  // Inline mentions such as "see Table 4" remain supporting evidence.
  const lineStart=/^\s*(?:#{1,6}\s*)?(?:\*{1,2})?$/.test(before);
  const after=normalized.slice(match.index+match[0].length);
  // Punctuation-delimited captions outrank sentences such as "Table 4 shows…".
  const caption=lineStart && /^\s*(?:[:.：、—–-]|$)/.test(after);
  objects.push({label,caption,lineStart});
 }
 return objects;
}

function numberedMaterials(rows,targets,add){
 const requested=new Set(targets.map(target=>target.label));
 const matches=rows.filter(row=>row.objects.some(obj=>requested.has(obj.label)));
 const captions=new Set(),missing=[];
 for(const label of requested){
  const exact=matches.filter(row=>row.objects.some(obj=>obj.label===label));
  if(!exact.length){missing.push(label);continue;}
  const strong=exact.filter(row=>row.objects.some(obj=>obj.label===label&&obj.caption));
  const candidates=strong.length?strong:exact.filter(row=>row.objects.some(obj=>obj.label===label&&obj.lineStart));
  for(const row of candidates)captions.add(row);
 }
 if(missing.length)throw Error('当前可读原文中未找到“'+missing.join('、')+'”的题注或正文引用。请核对编号，或先选中对应原文再提问。');
 for(const row of captions)add(row,true);
 const neighbors=(row)=>[rows[row.index],rows[row.index-2]].filter(other=>other&&other.body&&!other.objects.some(obj=>!requested.has(obj.label)));
 // With PDF extraction the data cells can be the block before or after the
 // caption. Preserve that data before filling the remaining evidence budget.
 const dataBlock=text=>/<tr\b|\|[^|\n]+\||\S(?: {2,}|\t)\S/.test(text);
 for(const row of captions)for(const other of neighbors(row))if(dataBlock(other.text))add(other);
 for(const row of matches)add(row,true);
 for(const row of captions)for(const other of neighbors(row))if(other.heading===row.heading)add(other);
}
function indexFor(paper){let index=cache.get(paper.id);if(index?.text===paper.text){cache.delete(paper.id);cache.set(paper.id,index);return index;}const parts=literatureParagraphs(paper.text);let heading='';const rows=parts.map(part=>{if(/^#{1,6}\s+/.test(part.text))heading=part.text;const section=/^\[原文第 \d+ 页脚注\]/.test(part.text)?'PDF 原文脚注':heading;return {...part,objects:numberedObjects(part.text),heading:section,words:terms(part.text+' '+section),body:!/^#{1,6}\s+[^\n]{1,180}$/.test(part.text)&&part.text.length>=5};});index={text:paper.text,parts,rows,answers:new Map()};cache.set(paper.id,index);while(cache.size>3)cache.delete(cache.keys().next().value);return index;}
/** Local full-document lexical/section retrieval. All returned text is exact, never rewritten. */
export function retrieveLiteratureMaterials(paper,question,{previousQuestion='',maxCharacters=3000,maxSources=6}={}){
 if(!paper||paper.scope==='metadata'||!paper.text?.trim())return selectReadingMaterials(paper);
 const index=indexFor(paper),query=String(question||'').trim(),follow=isReadingFollowUp(query);
 const effective=query+(follow&&previousQuestion?' '+previousQuestion:''),key=JSON.stringify([query,follow?previousQuestion:'',maxCharacters,maxSources]);
 if(index.answers.has(key))return structuredClone(index.answers.get(key));
 const selected=new Set();let chars=0;
 const add=(row,referenced=false)=>{
  if(!row||(!row.body&&!referenced)||selected.has(row.index)||selected.size>=maxSources||chars+row.text.length>maxCharacters)return;
  selected.add(row.index);chars+=row.text.length;
 };
 const currentTargets=numberedObjects(query);
 const targets=currentTargets.length?currentTargets:follow?numberedObjects(previousQuestion):[];
 if(targets.length){
  numberedMaterials(index.rows,targets,add);
 }else{
  const words=terms(effective),extra=new Set();for(const [pattern,vocabulary]of concepts)if(pattern.test(effective))for(const term of vocabulary.split(' '))extra.add(term);
  const frequency=new Map();for(const row of index.rows)for(const term of new Set([...words,...extra]))if(row.words.has(term))frequency.set(term,(frequency.get(term)||0)+1);
  const ranked=index.rows.filter(r=>r.body).map(row=>{let score=0;for(const term of words)if(row.words.has(term))score+=2+Math.log(1+index.rows.length/(frequency.get(term)||1));for(const term of extra)if(row.words.has(term))score+=1.4+Math.log(1+index.rows.length/(frequency.get(term)||1))*.3;const heading=row.heading.toLowerCase();if(/abstract|摘要|conclusion|结论/.test(heading))score+=1.5;if(/公式|方程|formula|equation/i.test(effective)&&row.text.includes('$$')){score+=8;const number=effective.match(/(?:公式|方程|formula|equation)\s*[（(]?\s*(\d+)/i)?.[1];if(number&&row.text.includes('tag{'+number+'}'))score+=30;}if(/references|bibliography|参考文献/i.test(heading)&&!/参考|引用|作者|文献列表|reference|bibliograph|author/i.test(effective))score-=20;if(/^Acknowledg/i.test(row.text))score-=10;if(row.index===1)score+=.2;return {row,score};}).sort((a,b)=>b.score-a.score||a.row.index-b.row.index);
  // Preserve one nearby context paragraph for the strongest match, then diversify.
  if(ranked[0]){add(ranked[0].row);const at=ranked[0].row.index;add(index.rows[at]);}
  for(const {row}of ranked)add(row);
 }
 const materials=[...selected].sort((a,b)=>a-b).flatMap(at=>selectReadingMaterials(paper,at,at,index.parts));
 if(!materials.length)throw Error('未找到可用于回答的原文，请补充或重新选择正文。');
 index.answers.set(key,materials);while(index.answers.size>12)index.answers.delete(index.answers.keys().next().value);return structuredClone(materials);
}
