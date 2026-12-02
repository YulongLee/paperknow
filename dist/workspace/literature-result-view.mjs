import {esc} from './ui.mjs';

// A deliberately small, escaped Markdown subset for model output. No HTML,
// external media or executable links can enter the reading workspace.
function visibleText(value){return String(value).replace(/\bp\d+-e\d+(?:(?:[、,，~～–—-])(?:p\d+-)?e\d+)*/gi,'原文片段');}
function inline(text){
 const tokens=String(text).split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g);
 return tokens.map(token=>token.startsWith('`')&&token.endsWith('`')?'<code>'+esc(token.slice(1,-1))+'</code>':token.startsWith('**')&&token.endsWith('**')?'<strong>'+esc(visibleText(token.slice(2,-2)))+'</strong>':esc(visibleText(token))).join('');
}
export function readingResultMarkup(value,evidence){
 const lines=String(value||'').replace(/\r\n?/g,'\n').split('\n'),out=[];let paragraph=[],list=[],ordered=false,orderStart=1,code=null;
 const body=text=>inline(text)+(evidence?.linksForLine(text)||'');
 const flushParagraph=()=>{if(paragraph.length){out.push('<p>'+paragraph.map(body).join('<br>')+'</p>');paragraph=[];}};
 const flushList=()=>{if(list.length){const tag=ordered?'ol':'ul';out.push('<'+tag+(ordered&&orderStart!==1?' start="'+orderStart+'"':'')+'>'+list.map(text=>'<li>'+body(text)+'</li>').join('')+'</'+tag+'>');list=[];}};
 const tableCells=line=>{
  const row=line.trim();
  if(!row.includes('|')||row.includes('\\|'))return null;
  const cells=row.replace(/^\|/,'').replace(/\|$/,'').split('|').map(cell=>cell.trim());
  return cells.length>=2&&cells.length<=12?cells:null;
 };
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  if(/^\s*```/.test(line)){flushParagraph();flushList();if(code){out.push('<pre><code>'+esc(code.join('\n'))+'</code></pre>');code=null;}else code=[];continue;}
  if(code){code.push(line);continue;}
  const headers=tableCells(line),divider=headers&&tableCells(lines[i+1]||'');
  if(divider&&divider.length===headers.length&&divider.every(cell=>/^:?-{3,}:?$/.test(cell))){
   flushParagraph();flushList();
   const rows=[];
   i++;
   while(i+1<lines.length){
    const row=tableCells(lines[i+1]);
    if(row?.length!==headers.length)break;
    i++;
    const links=evidence?.linksForLine(lines[i])||'';
    rows.push('<tr>'+row.map((cell,n)=>'<td>'+inline(cell)+(n===row.length-1?links:'')+'</td>').join('')+'</tr>');
   }
   out.push('<div class="lit-answer-table"><table><thead><tr>'+headers.map(header=>'<th scope="col">'+inline(header)+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>');
   continue;
  }
  const heading=line.match(/^\s*#{1,6}\s+(.+)$/),bullet=line.match(/^\s*(?:[-*+]\s+|\d+[.)、]\s*)(.+)$/);
  if(heading){flushParagraph();flushList();out.push('<h4>'+inline(heading[1])+'</h4>');}
  else if(bullet){flushParagraph();const next=/^\s*\d/.test(line),number=next?Number(line.match(/^\s*(\d+)/)[1]):null;if(list.length&&(next!==ordered||(next&&number!==1&&number!==orderStart+list.length)))flushList();ordered=next;if(!list.length&&ordered)orderStart=number;list.push(bullet[1]);}
  else if(!line.trim()){flushParagraph();flushList();}
  else{flushList();paragraph.push(line);}
 }
 flushParagraph();flushList();if(code)out.push('<pre><code>'+esc(code.join('\n'))+'</code></pre>');return out.join('');
}
