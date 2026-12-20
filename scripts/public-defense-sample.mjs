import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';
import {guidePages} from '../src/public-feature-content.mjs';

const schedule = guidePages.find(page=>page.slug==='/guides/research-ppt/').sections[0].table.rows;
const navy='112E43', teal='007765', mint='75E6C3', gray='475F6C', paper='F8FAF9', fontFace='Microsoft YaHei';
const width=11.84, left=.75;
const clock = seconds => Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');

function drawPage(slide,index,elapsed) {
  const [section,duration,cue] = schedule[index], dark=index===0||index===7;
  const ink=dark?'FFFFFF':navy, accent=dark?mint:teal, muted=dark?'C3D8DF':gray;
  const text=(str,x,y,w,h,size,style={})=>slide.addText(str,{
    x,y,w,h,fontFace,fontSize:size,color:ink,margin:0,valign:'middle',paraSpaceAfter:0,
    lang:'zh-CN',...style
  });
  const box=(x,y,w,h,color)=>slide.addShape('rect',{x,y,w,h,fill:{color},line:{transparency:100}});
  const title=str=>text(str,left,1.08,width,.72,31,{bold:true});
  const note=str=>slide.addNotes([section+'　'+duration+'　累计 '+clock(elapsed),cue,str].join('\n'));
  const hint=str=>{
    box(left,5.87,.055,.47,accent);
    text(str,left+.22,5.82,width-.24,.55,16,{color:muted});
  };
  const table=(rows,cols)=>slide.addTable(rows.map((row,i)=>row.map((value,j)=>({
    text:value,options:{bold:!i||!j,fill:!i?navy:i%2?'E6F2EF':'FFFFFF',color:!i?'FFFFFF':!j?teal:navy}
  }))),{x:left,y:2.22,w:width,h:3.05,colW:cols,rowH:.76,fontFace,fontSize:16,
    valign:'middle',align:'left',margin:[.09,.19,.09,.19],border:{type:'none'},autoPage:false});

  slide.background={color:dark?navy:paper};
  text('PaperKnow     /     毕业答辩教学示例',left,.32,6,.35,13,{color:muted});
  text(section+'     /     '+duration,8.5,.32,4.09,.35,14,{color:accent,bold:true,align:'right'});
  box(left,6.92,width,.035,dark?'37586D':'D9E5E4');
  box(left,6.92,width*elapsed/300,.035,accent);
  text(clock(elapsed)+'  /  5:00',10.6,6.49,1.99,.32,12,{color:muted,align:'right'});

  switch(index) {
    case 0:
      text('课堂反馈方式的研究设计',left,2.07,width,.92,40,{bold:true});
      text('口头提问和匿名投票，怎样比较课堂参与情况？',left,3.28,width,.62,23,{color:mint});
      text('5 分钟  ·  8 页  ·  逐页讲稿见演讲者备注',left,5.2,width,.45,17,{color:muted});
      text('本例展示研究设计与汇报方法，不含实测结果。',left,5.86,width,.38,14,{color:muted});
      note('大家好，我是本次汇报人。今天以一门课为例，讲解如何比较口头提问和匿名投票两种课堂反馈方式下的参与情况。正式汇报时请补充姓名。');
      break;
    case 1:
      title('一节课里，有多少学生至少回应一次？');
      for(const [i,method,action,record] of [
        [0,'口头提问','学生当堂回答问题','观察员记录回答者的匿名编号。'],
        [1,'匿名投票','学生当堂提交选项','投票表记录选项和匿名编号。']
      ]){
        const x=left+i*6.12;
        box(x,2.22,5.72,2.94,i?'E2F2ED':'E7EEF3');
        text(method,x+.34,2.56,5,.48,21,{bold:true,color:teal});
        text(action,x+.34,3.36,5,.52,20,{bold:true});
        text(record,x+.34,4.09,5,.49,16,{color:gray});
      }
      hint('两种方式都按人计数。同一学生回答三次，回应人数只增加一人。');
      note('先说明为什么要区分人数和次数。假如总是同一位同学发言，课堂看起来活跃，却未必有更多人参与。两种方式都以课次为单位，统计至少有效回应一次的学生人数。');
      break;
    case 2:
      title('每个统计量都能追溯到一份记录');
      table([['记录项','材料来源','核对规则'],['课次','教学日志','注明班级、日期和当堂反馈方式'],
        ['回应人数','观察表或投票记录','只记录当堂有效回应者的匿名编号'],
        ['实到人数','考勤汇总表','按课次匹配，缺失值与零分开记录']],[2.25,3.64,5.95]);
      hint('汇报时说明实际班级、观察起止时间、纳入课次和排除原因。');
      note('先交代实际观察范围，再介绍三份材料如何相互核验。每节课只采用一种反馈方式。匿名编号仅在当堂有效，展示结果时使用汇总人数，不在幻灯片中展示学生身份。');
      break;
    case 3:
      title('先按课次去重，再匹配考勤');
      for(const [i,label,detail] of [
        [0,'筛选有效回应','排除举手未作答和空白投票'],
        [1,'按匿名编号去重','同一课次内每人只计一次'],
        [2,'按课次匹配考勤','核对实到人数能否作为分母']
      ]){
        const x=left+i*4.13;
        box(x,2.16,3.58,2.32,'E4F2EE');
        text('0'+(i+1),x+.24,2.36,2,.39,15,{color:teal,bold:true});
        text(label,x+.24,2.95,3.2,.48,19,{bold:true});
        text(detail,x+.24,3.54,3.14,.58,14,{color:gray});
        if(i<2)slide.addShape('line',{x:x+3.65,y:3.31,w:.39,h:0,line:{color:teal,width:2,endArrowType:'triangle'}});
      }
      text('当堂参与率 ＝ 去重后的回应人数 ÷ 实到人数 × 100%',left,4.93,width,.57,22,{bold:true,color:teal});
      hint('实到人数缺失或为零时，不计算参与率。回应人数大于实到人数时，先复核记录。');
      note('同一个编号只在一节课内去重，跨课次重新统计。以课次为键匹配考勤，遇到异常先查漏记、重复或错配。无法核实的课次不参与比较。讲完这页应接近两分钟。');
      break;
    case 4:
      title('各课次的回应人数如何变化？');
      text('回应人数（人）',left,2.09,5,.4,15,{color:gray});
      box(1.02,2.67,.023,2.32,gray);
      box(1.02,4.97,5.83,.023,gray);
      text('图表位置示例',1.28,3.31,5.3,.43,18,{align:'center',bold:true,color:teal});
      text('用已核对的课次数据插入柱形图',1.28,3.9,5.3,.4,15,{align:'center',color:gray});
      text('课次',5.42,5.08,1.43,.36,14,{align:'right',color:gray});
      text('讲图顺序',7.54,2.35,4.9,.5,20,{bold:true,color:teal});
      ['按授课顺序排列课次','区分口头提问与匿名投票','指出变化发生在哪两节课'].forEach((line,i)=>text(line,7.54,3.1+.64*i,5,.44,17));
      hint('数据来自观察表或投票记录。本例未填入实测值，空白不代表无人回应。');
      note('使用时请将左侧示意区替换成实际图表，标明课次、人数、反馈方式和材料来源。选择一处有证据的变化，分别报告两节课的回应人数和相差人数。若缺少原始记录，改讲资料获取计划。');
      break;
    case 5:
      title('两种方式的参与率相差多少？');
      table([['反馈方式','可比较的课次','汇报指标'],['口头提问','考勤与观察表能对应','各有效课次参与率的中位数'],
        ['匿名投票','考勤与投票记录能对应','各有效课次参与率的中位数'],
        ['两组差异','两组均有有效课次','匿名投票减口头提问，单位为百分点']],[2.44,3.84,5.56]);
      hint('先逐课计算，再分别取中位数。缺少考勤时，仅展示回应人数和记录核对过程。');
      note('填入各组有效课次数和对应中位数，再说明差值的方向与大小。两组中位数相减得到百分点差。此页只示范比较方法，不预设哪组更高。讲完后应还剩一分十秒。');
      break;
    case 6:
      title('课堂条件会影响对差异的解释');
      table([['可能的影响','先检查什么','怎样报告'],['教学内容','两节课的问题难度是否相近','说明题目与教学环节的差异'],
        ['出勤情况','实到人数是否波动或缺失','同时给出分母和排除课次'],
        ['观察机会','两种方式的作答时间是否一致','说明等待时间和发言机会']],[2.62,4.62,4.6]);
      hint('只凭参与率差异，无法确定反馈方式是否直接导致了变化。');
      note('举一个可能的解释。例如，口头提问受课堂时间限制，即使有更多学生愿意发言，也可能只有少数人获得机会。若无法控制这种差异，就需要在结论中保留这一限制。');
      break;
    case 7:
      title('如何回答最初的研究问题？');
      text('回应人数说明参与规模。',left,2.42,width,.73,31,{color:mint,bold:true});
      text('比较参与率，还要核实每节课的实到人数。',left,3.36,width,.73,30,{bold:true});
      text('正式答辩时，用自己的数据补充两组差异、观察范围和局限。',left,5.19,width,.52,18,{color:muted});
      note('回到每节课有多少学生参与这一问题。实际有数据时，用一句话概括所观察班级、有效课次和组间差异，并限定适用范围。没有核实数据时，只能说明研究方法。感谢各位老师。');
  }
}

export async function buildDefenseSample(){
  const pptx=new PptxGenJS();
  pptx.layout='LAYOUT_WIDE';
  pptx.author='PaperKnow';
  pptx.title='课堂反馈方式的研究设计';
  pptx.subject='五分钟毕业答辩教学示例';
  pptx.theme={headFontFace:fontFace,bodyFontFace:fontFace,lang:'zh-CN'};
  let elapsed=0;
  schedule.forEach(([,duration],index)=>{
    elapsed+=parseInt(duration,10);
    drawPage(pptx.addSlide(),index,elapsed);
  });
  if(schedule.length!==8 || elapsed!==300)throw Error('Update defense sample for the revised schedule');
  // PptxGenJS adds current times to both the package and its core properties.
  const zip=await JSZip.loadAsync(await pptx.write({outputType:'nodebuffer'}));
  const date='2026-12-20T00:00:00Z';
  const props=await zip.file('docProps/core.xml').async('string');
  zip.file('docProps/core.xml',props.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g,date));
  zip.forEach((_,entry)=>{entry.date=new Date(date);});
  return zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
}
