// Offsets always refer to the frozen source string in UTF-16 code units.
const quantities = /[+−-]?(?:\d+(?:[.,]\d+)*|\.\d+)(?:[eE][+−-]?\d+)?(?:[ \t\u00a0\u202f]*(?:\r?\n[ \t]*)?(?:%|％|‰|°\s?[CF]|℃|个百分点|小时|分钟|毫秒|厘米|千克|毫克|千米|公斤|天|秒|年|(?:days?|hours?|minutes?|seconds?|years?|weeks?|months?|milliseconds?|percent(?:age points?)?|tokens?|GPUs?|CPUs?|BLEU|F1|mL|kg|mg|µg|μg|mcg|km|cm|mm|nm|ms|GHz|MHz|kHz|Hz|GB|MB|KB|Mbps|fps|m|s|h|g|L)\b))?/giu;

function tableRows(text) {
 const rows = [];
 for (const match of text.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr\s*>/gi)) rows.push([match.index,match.index+match[0].length]);
 for (const match of text.matchAll(/[^\n]+/g)) {
  const line = match[0];
  if (/^\s*</.test(line)) continue;
  if (line.includes('\t') || /\|[^|\n]+\|/.test(line)) {
   rows.push([match.index,match.index+line.length]);
   continue;
  }
  // PDF table extraction sometimes flattens a table onto one line, with
  // four spaces between rows and two between cells. Require that pattern.
  if (!line.includes('    ')) continue;
  let offset=0;
  const cells=[];
  for (const gap of line.matchAll(/ {4,}|$/g)) {
   const value=line.slice(offset,gap.index);
   if (value.trim()) cells.push({value,start:match.index+offset,end:match.index+gap.index});
   offset=gap.index+gap[0].length;
  }
  if (cells.filter(cell => /\S {2,3}\S/.test(cell.value)).length>=2) {
   for (const cell of cells) rows.push([cell.start,cell.end]);
  }
 }
 return rows;
}

function protectedSpans(text) {
 const spans = tableRows(text);
 for (const match of text.matchAll(quantities)) spans.push([match.index,match.index+match[0].length]);
 return spans.sort((a,b) => a[0]-b[0] || b[1]-a[1]);
}

function splitPoint(text,start,limit,kind) {
 const hard = start+limit;
 if (hard>=text.length) return text.length;
 if (kind==='range') return hard;
 // Match punctuation in the whole source. A decimal point at the end of a
 // temporary slice must not suddenly count as the end of a sentence.
 const window = text.slice(start,hard+1);
 const sentence = /[。！？;；]|[.!?](?=\s)|\n/g;
 let last = 0;
 for (const match of window.matchAll(sentence)) {
  const end = match.index+1;
  if (end<=limit && end>=Math.floor(limit/3)) last=end;
 }
 if (last) return start+last;
 const gap = window.slice(0,limit).search(/\s+\S*$/u);
 return gap>limit/2?start+gap:hard;
}

export function* readingSourceSlices(text,limit,kind='excerpt') {
 const maximum=kind==='excerpt'?600:limit;
 const spans = text.length>limit?protectedSpans(text):[];
 let spanIndex=0;
 for (let start=0;start<text.length;) {
  while (spanIndex<spans.length && spans[spanIndex][1]<=start) spanIndex++;
  let end=splitPoint(text,start,limit,kind);
  if(end<text.length) {
   for (let i=spanIndex;i<spans.length && spans[i][0]<end;i++) {
    const [from,to]=spans[i];
    if (end>=to || to-from>maximum) continue;
    if (from>start && (text.slice(start,from).trim().length>=5 || to-start>maximum)) end=from;
    else if(to-start<=maximum) end=to;
   }
   if (/[\uD800-\uDBFF]/.test(text[end-1]) && /[\uDC00-\uDFFF]/.test(text[end])) end--;
  }
  if (kind==='excerpt' && text.length-end<5 && text.length-start<=maximum) end=text.length;
  yield {start,end};
  start=end;
 }
}

// Repair only a displayed excerpt, never the stored result, answer, or IDs.
// Ambiguous matches, stale offsets and unknown source IDs stay untouched.
export function readingDisplayCitations(result) {
 const {output,materials=[]}=result;
 const sources=new Map(materials.map(m=>[m.id,m.text]));
 const spansBySource=new Map();
 return (output.citations||[]).map(citation=>{
  const {sourceId,quote}=citation,source=sources.get(sourceId);
  if(!source || !quote) return citation;
  let start=citation.start,end=citation.end;
  if(start===undefined && end===undefined) {
   start=source.indexOf(quote);
   if(start<0 || source.indexOf(quote,start+1)>=0) return citation;
   end=start+quote.length;
  } else if(!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start<0 || end>source.length || end-start!==quote.length || source.slice(start,end)!==quote) return citation;
  let spans=spansBySource.get(sourceId);
  if(!spans) { spans=protectedSpans(source);spansBySource.set(sourceId,spans); }
  let from=start,to=end;
  for(const [left,right] of spans) {
   if(left<start && start<right) from=Math.min(from,left);
   if(left<end && end<right) to=Math.max(to,right);
  }
  if(from===start && to===end || to-from>600) return citation;
  if(Array.isArray(output.sourceRanges) && !output.sourceRanges.some(range=>range.sourceId===sourceId && range.start<=from && range.end>=to)) return citation;
  return {...citation,start:from,end:to,quote:source.slice(from,to)};
 });
}
