// The public example runs in its own Node worker. Browser XML globals required by
// the production formatter must not leak into the site builder or its callers.
import {Worker, parentPort, workerData} from 'node:worker_threads';
import {once} from 'node:events';
import {DOMParser, XMLSerializer} from '@xmldom/xmldom';
import JSZip from 'jszip';
import {applyDocx, parseDocx} from '../src/format-document.js';
import {checkFormatting, cmToTwips, rulesFromTemplate} from '../dist/workspace/format-model.mjs';

const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const r = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const date = new Date('2026-12-20T00:00:00Z');
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const text = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

export const classroomExcerpt = '同一门课采用口头提问或匿名投票时，有多少学生至少回应一次？本研究以课次为分析单位。每节课只采用一种反馈方式，在相同教学环节提出难度相近的问题，留给学生相同的作答时间。';

const chapter = [
  [1, '第三章 研究方法与材料'],
  [2, '3.1 研究对象与材料来源'],
  [0, classroomExcerpt],
  [0, '学生在课前随机领取当堂编号。口头提问时，观察员记录回答者出示的编号。匿名投票时，学生随选项提交编号。两种记录均不含姓名，编号仅在当堂有效。'],
  [2, '3.2 数据收集与分析计划'],
  [0, '观察员先按课次整理记录，再按匿名编号去重。举手但未作答、提交空白选项均不计入回应。同一名学生在同一节课回答三次，回应人数只增加一人。'],
  ['caption', '表 3-1  课堂反馈观察记录规则'],
  ['table', [
    ['记录项', '材料来源', '核对规则'],
    ['课次', '教学日志', '每节课使用唯一编号，注明反馈方式'],
    ['回应人数', '观察表或投票记录', '按课次统计至少有效回应一次的人数'],
    ['实到人数', '考勤汇总表', '按课次匹配，缺失值与零分开记录']
  ]],
  [0, '每节课的参与率＝该节课回应人数÷实到人数×100%。缺少实到人数时只列回应人数。若实到人数为零或回应人数超过实到人数，先核对原始记录，无法核实的课次不参与比较。'],
  [0, '按反馈方式分别报告有效课次的参与率中位数，列出排除的课次及原因。讨论差异时，还需考虑教学内容和上课时段的影响，不能仅据两组中位数推断因果关系。']
];

const template = [
  [1, '第三章 研究方法与材料'],
  [2, '3.1 研究对象与材料来源'],
  [0, '本模板用课堂反馈研究演示文稿排版。一级标题采用 16 磅黑体，二级标题采用 14 磅黑体。正文采用 12 磅宋体，首行缩进两个字符，行距为 1.5 倍。'],
  [2, '3.2 数据收集与分析计划'],
  [3, '3.2.1 记录与核对'],
  [0, '三级标题采用 12 磅黑体。纸张为 A4，四边页边距均为 2.5 厘米。表格沿用原文的列宽和单元格内容。'],
  [3, '3.2.2 使用方法'],
  [0, '进入格式排版，先上传本模板，再上传配套原文。完成后打开排版副本，核对标题、首行缩进、正文行距和页边距。'],
  [0, '用于实际提交时，请将本文件换成学校或期刊提供的 Word 模板，并按相应要求检查文稿。']
];

function run(value, {font='宋体', size=10.5, bold=false, color='202A35'}={}) {
  return `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}"/>${bold?'<w:b/>':''}<w:color w:val="${color}"/><w:sz w:val="${size*2}"/></w:rPr><w:t xml:space="preserve">${text(value)}</w:t></w:r>`;
}

function paragraph(level, value, sampleTemplate) {
  const heading = level > 0, caption = level === 'caption';
  const size = (sampleTemplate ? [12,16,14,12] : [10.5,12,10.5])[level] ?? 10.5;
  const props = [
    heading ? `<w:pStyle w:val="Heading${level}"/>` : '',
    heading || caption ? '<w:keepNext/>' : '',
    `<w:spacing w:before="${heading&&level!==1?140:0}" w:after="${heading?120:80}" w:line="${!heading&&sampleTemplate?360:240}" w:lineRule="auto"/>`,
    `<w:ind w:firstLineChars="${!heading&&sampleTemplate?200:0}"/>`,
    `<w:jc w:val="${level===1||caption?'center':heading?'left':'both'}"/>`
  ];
  return `<w:p><w:pPr>${props.join('')}</w:pPr>${run(value,{font:heading&&sampleTemplate?'黑体':'宋体',size,bold:heading})}</w:p>`;
}

function table(rows) {
  const widths = [1500,2300,5200];
  const border = side => `<w:${side} w:val="single" w:sz="8" w:color="375363"/>`;
  const props = `<w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:jc w:val="center"/><w:tblBorders>${border('top')}${border('bottom')}<w:insideH w:val="single" w:sz="4" w:color="CCD6DD"/></w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>`;
  const grid = widths.map(width=>`<w:gridCol w:w="${width}"/>`).join('');
  const body = rows.map((row,i)=>{
    const cells = row.map((value,k)=>`<w:tc><w:tcPr><w:tcW w:w="${widths[k]}" w:type="dxa"/>${i?'':'<w:shd w:val="clear" w:fill="E9F0F5"/>'}</w:tcPr><w:p><w:pPr><w:spacing w:before="75" w:after="75" w:line="265" w:lineRule="auto"/></w:pPr>${run(value,{bold:!i})}</w:p></w:tc>`).join('');
    return `<w:tr><w:trPr><w:cantSplit/>${i?'':'<w:tblHeader/>'}</w:trPr>${cells}</w:tr>`;
  }).join('');
  return `<w:tbl>${props}<w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>`;
}

function relationships(items){
  return '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    items.map(([type,target])=>`<Relationship Id="${type}" Type="${r}/${type}" Target="${target}"/>`).join('')+'</Relationships>';
}

function buildFile(sampleTemplate) {
  const zip = new JSZip();
  const add = (path,body)=>zip.file(path,xml+body,{date,createFolders:false});
  const parts = [['styles','styles.xml'],['header','header1.xml'],['footer','footer1.xml']];
  const types = [['document.main','document.xml'],...parts].map(([type,name])=>`<Override PartName="/word/${name}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${type}+xml"/>`).join('');
  add('[Content_Types].xml',`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types}</Types>`);
  add('_rels/.rels',relationships([['officeDocument','word/document.xml']]));
  add('word/_rels/document.xml.rels',relationships(parts));
  const headings = [1,2,3].map(i=>`<w:style w:type="paragraph" w:styleId="Heading${i}"><w:name w:val="heading ${i}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:outlineLvl w:val="${i-1}"/></w:pPr></w:style>`).join('');
  add('word/styles.xml',`<w:styles xmlns:w="${w}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${headings}</w:styles>`);
  const muted = {color:'425E72',size:9};
  const header = 'PaperKnow     /     课堂反馈方式的研究设计     ·     '+(sampleTemplate?'排版示范模板':'研究方法样章');
  add('word/header1.xml',`<w:hdr xmlns:w="${w}"><w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="5" w:space="5" w:color="B5C9D5"/></w:pBdr></w:pPr>${run(header,muted)}</w:p></w:hdr>`);
  add('word/footer1.xml',`<w:ftr xmlns:w="${w}"><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${run(sampleTemplate?'自制排版示例，实际格式以学校或期刊的要求为准。':'自制教学案例，仅演示研究设计，不含真实学生数据。',muted)}</w:p></w:ftr>`);
  const margin = cmToTwips(sampleTemplate ? 2.5 : 2);
  const body = (sampleTemplate ? template : chapter).map(([level,content])=>level==='table'?table(content):paragraph(level,content,sampleTemplate)).join('');
  const section = `<w:sectPr><w:headerReference w:type="default" r:id="header"/><w:footerReference w:type="default" r:id="footer"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${margin}" w:bottom="${margin}" w:left="${margin}" w:right="${margin}" w:header="550" w:footer="550" w:gutter="0"/></w:sectPr>`;
  add('word/document.xml',`<w:document xmlns:w="${w}" xmlns:r="${r}"><w:body>${body}${section}</w:body></w:document>`);
  return zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
}

export async function buildClassroomSamples() {
  const worker = new Worker(new URL(import.meta.url),{execArgv:[],workerData:'build-classroom-samples'});
  const [files] = await once(worker,'message');
  return files;
}

if(parentPort && workerData==='build-classroom-samples'){
  globalThis.DOMParser=DOMParser;
  globalThis.XMLSerializer=XMLSerializer;
  const draft=await buildFile(false), model=await buildFile(true);
  const {rules,unresolved}=rulesFromTemplate(await parseDocx(model));
  if(unresolved.length)throw new Error('Incomplete public template: '+unresolved.join(', '));
  const original=await parseDocx(draft);
  const result=await applyDocx(draft,original,rules);
  if(!checkFormatting(original,rules).length || checkFormatting(await parseDocx(result),rules).length){
    throw new Error('Public DOCX comparison no longer demonstrates successful formatting');
  }
  // applyDocx rewrites document.xml with a current ZIP timestamp. Normalize only
  // the container dates so identical releases have byte-for-byte identical files.
  const zip=await JSZip.loadAsync(result);
  zip.forEach((_,entry)=>{entry.date=date;});
  const formatted=await zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
  parentPort.postMessage({'classroom-template.docx':model,'classroom-draft.docx':draft,'classroom-formatted.docx':formatted});
}
