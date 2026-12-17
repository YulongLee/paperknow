import {pptMasterVisibleContent,validatePptMasterVisibleText} from './ppt-master-model.mjs';
import {validatePptMasterSvg} from './ppt-master-runtime.mjs';
import {presentationVisualArrangement,presentationVisualKind,presentationIllustratedArrangement} from './presentation-visuals.mjs';

const xml=value=>String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[ch]));
const width=(value,size)=>Array.from(value).reduce((sum,ch)=>sum+(ch===' '?0.3:/[\u2E80-\uFFFF]/u.test(ch)?1:/[MW@#%]/.test(ch)?0.85:/[ilI.,:;'!|]/.test(ch)?0.3:0.56)*size,0);
function lines(text,size,space){
 const result=[];let line='';
 const flush=()=>{if(line.trim())result.push(line.trimEnd());line='';};
 const append=ch=>{if(line&&width(line+ch,size)>space){if(/[，。；：、！？,.!?;:）)\]】]/u.test(ch)&&Array.from(line).length>1){const chars=Array.from(line),last=chars.pop();result.push(chars.join('').trimEnd());line=last;}else flush();}if(line||ch!==' ')line+=ch;};
 // Keep ordinary English words together; long identifiers and CJK text still
 // wrap at readable character boundaries without changing any source wording.
 for(const token of text.replace(/\s+/gu,' ').trim().match(/[A-Za-z0-9_]+(?:[-./'][A-Za-z0-9_]+)*| +|./gu)||[]){
  if(/^[A-Za-z0-9_]/.test(token)&&width(token,size)<=space){if(line&&width(line+token,size)>space)flush();line+=token;}
  else for(const ch of Array.from(token))append(ch);
 }
 flush();return result;
}

function arrangement(slide,plan,composition,bodySize,titleSize){
 const content=pptMasterVisibleContent(slide,plan),title=content[0],footer=content.at(-1),body=content.slice(1,-1),titleLines=lines(title.text,titleSize,composition==='cover'?(plan.coverArtwork?688:928):1112),titleHeight=titleLines.length*titleSize*1.5+16;
 const top=composition==='cover'||composition==='ending'?92:44,bodyTop=top+titleHeight+24,bottom=624;
 if(bodyTop>=bottom)return null;
 const blocks=[{...title,x:72,y:top,w:composition==='cover'?(plan.coverArtwork?712:952):1136,h:titleHeight,size:titleSize,lines:titleLines}],split=composition==='split',columns=split?2:1,cut=Math.ceil(body.length/columns),gap=split?48:0,w=split?544:composition==='cover'&&plan.coverArtwork?712:1136;
 for(let col=0;col<columns;col++){
  const group=body.slice(col*cut,(col+1)*cut),prepared=group.map((row,index)=>{const size=composition==='spotlight'&&col===0&&index===0?Math.max(bodySize,30):bodySize,wrapped=lines(row.text,size,w-24);return{...row,size,lines:wrapped,h:wrapped.length*size*1.5+16};}),space=bottom-bodyTop,total=prepared.reduce((n,row)=>n+row.h,0),gaps=prepared.length>1?Math.min(22,Math.max(12,(space-total)/(prepared.length-1))):0;
  if(total+gaps*Math.max(0,prepared.length-1)>space)return null;
  let y=bodyTop;for(const row of prepared){blocks.push({...row,x:72+col*(w+gap),y,w});y+=row.h+gaps;}
 }
 blocks.push({...footer,x:1032,y:656,w:176,h:32,size:16,lines:[footer.text]});return blocks;
}

// This path formats only content already accepted against the authorized
// sources. It neither invents facts nor spends another model call. Its output
// still passes the same geometry, exact-text and SVG security gates.
export function validatedPresentationLayout(value,slide,plan){
 const page=plan.slides.find(row=>row.id===slide.id);if(!page)throw Error('页面设计计划缺失');
 let blocks,visual=null;
 const asset=plan.illustrations?.get(slide.id),kind=presentationVisualKind(slide);
 const variants=[[26,page.role==='cover'?48:40],[24,36],[22,32]];
 const illustrated=()=>{for(const [bodySize,titleSize] of variants){const candidate=presentationIllustratedArrangement(slide,plan,asset,bodySize,titleSize,lines);if(candidate)return candidate;}return null;};
 if(asset&&['concepts','illustration'].includes(kind))visual=illustrated();
 if(!visual)for(const [bodySize,titleSize] of variants){visual=presentationVisualArrangement(slide,plan,bodySize,titleSize,lines);if(visual)break;}
 if(!visual&&asset)visual=illustrated();
 if(visual)blocks=visual.blocks;
 if(!blocks)
 for(const composition of [...new Set([page.composition,'editorial'])]){
  for(const [bodySize,titleSize] of [[26,page.role==='cover'?52:44],[24,38],[22,32]]){blocks=arrangement(slide,plan,composition,bodySize,titleSize);if(blocks)break;}
  if(blocks)break;
 }
 if(!blocks)throw Object.assign(Error('当前页文字过密，无法在可读字号下完成排版；已保存内容保留'),{code:'ppt_layout_capacity',status:422});
 const p=plan.palette,style=plan.designStyle,font=xml(plan.typography.fontFamily),ending=page.role==='ending',cover=page.role==='cover',darkPage=style?style.family==='technology':ending||cover&&(Boolean(visual)||Boolean(plan.coverArtwork)),surface=cover&&style?style.coverSurface:darkPage?p.background:p.background,foreground=cover&&style?style.coverText:p.text,muted=cover&&style?style.coverMuted:p.muted,body=blocks.filter(row=>row.role==='body');
 let decoration=page.role==='cover'?`<rect id="theme-panel" data-pptx-role="decoration" x="988" y="0" width="292" height="720" fill="${p.secondary}"/><rect id="theme-rule" data-pptx-role="decoration" x="0" y="0" width="24" height="720" fill="${p.primary}"/><rect id="theme-bar" data-pptx-role="decoration" x="72" y="52" width="96" height="8" fill="${p.accent}"/>`:`<rect id="theme-bar" data-pptx-role="decoration" x="40" y="48" width="8" height="64" fill="${ending?'#FFFFFF':p.accent}"/>`;
 if(page.composition==='split'&&body.length>1)decoration+=`<line id="column-divider" data-pptx-role="decoration" x1="640" y1="${body[0].y}" x2="640" y2="624" stroke="${p.divider}" stroke-width="2"/>`;
 if(page.composition==='spotlight'&&body.length){const row=body[0];decoration+=`<rect id="highlight-field" data-pptx-role="decoration" x="${row.x}" y="${row.y}" width="${row.w}" height="${row.h}" fill="${p.secondary}"/>`;}
 if(page.composition==='sequence')for(const [index,row]of body.entries())decoration+=`<circle id="sequence-node-${index}" data-pptx-role="decoration" cx="52" cy="${row.y+row.size}" r="4" fill="${p.accent}"/>`;
 if(page.composition==='editorial')for(const [index,row]of body.slice(0,-1).entries())decoration+=`<line id="editorial-rule-${index}" data-pptx-role="decoration" x1="84" y1="${row.y+row.h+5}" x2="1196" y2="${row.y+row.h+5}" stroke="${p.divider}" stroke-width="1"/>`;
 if(visual)decoration=`<rect id="theme-bar" data-pptx-role="decoration" x="40" y="48" width="8" height="64" fill="${p.accent}"/>`+visual.decoration;
 if(page.role==='cover'&&!plan.coverArtwork){
  const stroke=darkPage?p.accent:p.primary;
  // Four editable motifs are confined to the right edge and never cover source text.
  const motifs={orbit:`<circle id="template-orbit-a" data-pptx-role="decoration" cx="1195" cy="87" r="45" fill="none" stroke="${stroke}" stroke-width="2"/><circle id="template-orbit-b" data-pptx-role="decoration" cx="1195" cy="87" r="25" fill="none" stroke="${stroke}" stroke-width="2"/>`,ribbon:`<polygon id="template-ribbon" data-pptx-role="decoration" points="1110,0 1140,0 1260,120 1230,120" fill="${stroke}"/>`,geometry:`<rect id="template-block-a" data-pptx-role="decoration" x="1162" y="32" width="40" height="40" fill="none" stroke="${stroke}" stroke-width="3"/><rect id="template-block-b" data-pptx-role="decoration" x="1210" y="80" width="32" height="32" fill="${stroke}"/>`,minimal:`<line id="template-line-a" data-pptx-role="decoration" x1="1120" y1="50" x2="1238" y2="50" stroke="${stroke}" stroke-width="3"/><line id="template-line-b" data-pptx-role="decoration" x1="1160" y1="67" x2="1238" y2="67" stroke="${stroke}" stroke-width="2"/>`};
  decoration+=motifs[plan.coverVariant]||motifs.orbit;
 }
 if(cover&&plan.coverArtwork)decoration=`<rect id="artwork-text-backdrop" data-pptx-role="decoration" x="0" y="0" width="${style?.coverTextWidth||830}" height="720" fill="${style?.coverSurface||'#101F33'}" opacity="${style?.coverOverlay??.72}"/><rect id="cover-accent" data-pptx-role="decoration" x="84" y="52" width="80" height="5" fill="${p.accent}"/>`;
 if(style&&!cover){
  const f=style.family;
  const header=f==='academic'?`<rect x="52" y="52" width="4" height="46" fill="${p.accent}"/>`:f==='technology'?`<rect x="72" y="26" width="160" height="4" fill="${p.accent}"/><line x1="1070" y1="26" x2="1208" y2="26" stroke="${p.divider}" stroke-width="2"/>`:f==='report'?`<rect x="0" y="0" width="20" height="720" fill="${p.accent}"/><rect x="72" y="26" width="56" height="4" fill="${p.accent}"/>`:`<rect x="30" y="24" width="1220" height="672" fill="none" stroke="${p.divider}" stroke-width="1"/><line x1="84" y1="30" x2="210" y2="30" stroke="${p.accent}" stroke-width="3"/>`;
  decoration=decoration.replace(/<rect id="theme-bar"[^>]*\/>/,'')+header;
  if(ending)decoration+=f==='technology'?`<circle cx="1100" cy="180" r="120" fill="none" stroke="${p.divider}" stroke-width="2"/>`:f==='report'?`<rect x="1110" y="80" width="98" height="450" fill="${p.secondary}"/>`:`<line x1="84" y1="70" x2="340" y2="70" stroke="${p.accent}" stroke-width="3"/>`;
 }
 // With cover art, keep the footer on the same solid text panel as the title.
 const footerRight=cover&&plan.coverArtwork?(style?.coverTextWidth||830)-72:1208;
 const footer=blocks.find(row=>row.role==='footer');
 footer.x=footerRight-footer.w;
 decoration+=`<line id="footer-rule" data-pptx-role="decoration" x1="72" y1="640" x2="${footerRight}" y2="640" stroke="${p.divider}" stroke-width="1"/>`;
 // Use a Latin font for numeric chart values to keep percent signs with their numbers under CJK font substitution.
 const lineFont=text=>visual?.kind==='bars'&&/^\d+(?:\.\d+)?\s*(?:%|ms|s|MB|GB)$/.test(text)?'Arial':font;
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" data-pptx-page-role="${page.role}"><rect id="background" data-pptx-role="background" x="0" y="0" width="1280" height="720" fill="${surface}"/>${decoration}${blocks.map(row=>`<g id="${row.id}" data-pptx-bounds="${row.x} ${row.y} ${row.w} ${row.h}">${row.lines.map((text,index)=>`<text x="${row.x+12}" y="${row.y+row.size+8+index*row.size*1.5}" font-family="${lineFont(text)}" font-size="${row.size}"${row.role==='title'||row.boldFirst&&index===0?' font-weight="700"':''} fill="${row.role==='footer'?muted:foreground}">${xml(text)}</text>`).join('')}</g>`).join('')}</svg>`;
 const checked=validatePptMasterSvg(svg);validatePptMasterVisibleText(checked,slide,plan);
 return {...Object.fromEntries(['id','title','body','layout','notes'].map(key=>[key,slide[key]??''])),svg:checked,sourceIds:[...plan.sourceIds],evidenceSourceIds:[...plan.sourceIds],authorSourceIds:[],composition:page.composition,visualKind:visual?.kind||null,...(visual?.artwork?{artwork:visual.artwork}:{}),layoutMethod:'validated',requiresReview:true};
}
