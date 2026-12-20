import {classroomExcerpt} from './public-docx-samples.mjs';

function download(name, label) {
  return `<a download href="/samples/${name}">${label}<span aria-hidden="true">↓</span></a>`;
}
function row(...links) {
  return `<div class="example-files">${links.join('')}</div>`;
}
const outline = download('paper-outline.txt', '五章提纲 · TXT');
const draft = download('classroom-draft.docx', '原文样章 · DOCX');
const formatted = download('classroom-formatted.docx', '排版副本 · DOCX');
const template = download('classroom-template.docx', '示范模板 · DOCX');

function writingSample(guide) {
  const preview = guide
    ? `<div class="example-outline">
        <b>第三章　研究方法与材料</b>
        <div><strong>3.1</strong><span>研究对象与材料来源<small>教学日志、考勤汇总和课堂回应记录</small></span></div>
        <div><strong>3.2</strong><span>数据收集与分析计划<small>按课次去重，再核对参加课堂的人数</small></span></div>
      </div>`
    : `<div class="example-page"><small>课堂反馈方式的研究设计　/　第三章</small>
        <h3>3.1　研究对象与材料来源</h3>
        <p>${classroomExcerpt}</p>
        <small>样章还包含 3.2 节及表 3-1《课堂反馈观察记录规则》。</small>
      </div>`;
  return {
    title: guide ? '把第三章提纲写成一页 Word 样章' : '先读一段研究方法样章',
    action: guide ? '下载提纲和样章' : '查看 Word 样章',
    body: `<p>用《课堂反馈方式的研究设计》对照提纲和正文。这份自制样章只演示研究设计，不含实测结果。</p>
      ${preview}${row(outline,draft)}
      <a class="example-next" href="${guide ? '/features/ai-writing/' : '/features/format/#example'}">${guide ? '了解如何用自己的材料生成初稿' : '看看这一页套用模板后的变化'} →</a>`
  };
}

function formatSample(guide) {
  const preview = guide
    ? `<dl class="example-checks">
        <div><dt>标题</dt><dd>第三章用 16 磅黑体，3.1 节用 14 磅黑体。</dd></div>
        <div><dt>段落</dt><dd>正文为 12 磅宋体，首行缩进两字符，行距为 1.5 倍。</dd></div>
        <div><dt>页面</dt><dd>四边页边距均为 2.5 厘米。对照原文检查表 3-1 的三列和记录规则。</dd></div>
      </dl>`
    : `<div class="example-pair">
        <div><small>原文 · 10.5 磅，单倍行距</small>
          <div class="example-sheet"><h3>3.1　研究对象与材料来源</h3><p>${classroomExcerpt}</p></div></div>
        <div><small>排版后 · 12 磅，1.5 倍行距</small>
          <div class="example-sheet example-after"><h3>3.1　研究对象与材料来源</h3><p>${classroomExcerpt}</p></div></div>
      </div>`;
  return {
    title: guide ? '用同一份原文检查排版结果' : '同一段文字，排版前后有什么变化？',
    action: guide ? '下载练习文件' : '查看排版对比',
    body: `<p>${guide ? '先用下面的模板和原文练习，打开副本时逐项对照这份清单。实际提交请使用所在学校或期刊的模板。' : '我们把《课堂反馈方式的研究设计》的第三章套用自制模板。下面是网页节选，完整副本由 PaperKnow 排版工具生成，保留原文和表格。'}</p>
      ${preview}
      ${row(template,draft,formatted)}
      <a class="example-next" href="${guide ? '/features/format/' : '/guides/docx-format/'}">${guide ? '了解上传模板和原文的步骤' : '查看目录、页码和跨页表格的核对方法'} →</a>`
  };
}

const detection = {
  title: '从报告中的标红句回到原文',
  action: '查看报告示例',
  body: `<p>以下为自制演示，数字和句子用于说明如何阅读报告。疑似比例不能证明作者身份或写作方式。</p>
    <div class="example-report">
      <div class="example-score"><strong>15%</strong><span>疑似 AI 片段字符占比<small>有效检测 8,000 字符，其中疑似片段 1,200 字符</small></span></div>
      <div class="example-columns">
        <div><h3>原文 · 结果讨论</h3><p>本次记录包括举手回答和匿名投票。<mark>由此可见，该方法全面提升了学习效果。</mark></p></div>
        <div><h3>修改建议</h3><p>课堂回应记录能反映参与情况。要讨论学习效果，还需要作业、测验等证据。先把结论限定在已有记录范围内。</p></div>
      </div>
    </div>
    <details><summary>查看一种有依据的改写</summary><p>两种反馈方式的课堂参与情况可以按课次比较。由于没有配套测验记录，本次分析无法判断学习成绩是否提高。</p></details>
    <details><summary>如果有部分段落未判定呢？</summary><p>单独核对报告里的检测范围和未判定内容。不要把未判定部分当成 0%，也不要把局部比例当成整篇结论。</p></details>`
};

const translation = {
  title: '对照表格脚注，读准英文论文的结论',
  action: '查看双语示例',
  body: `<p>下面是自制的论文节选。两侧高亮处都是解释结果时需要保留的条件。</p>
    <div class="example-columns example-language">
      <div lang="en"><h3>Table 2 · Participation</h3><p>The difference was <mark>not significant</mark> after adjustment.</p><small>Adjusted for <mark>class size</mark>.</small></div>
      <div><h3>表 2 · 课堂参与情况</h3><p>调整后，差异<mark>无统计学意义</mark>。</p><small>已对<mark>班级人数</mark>进行调整。</small></div>
    </div>
    <details><summary>这句话可以写成“两组没有差异”吗？</summary><p>这句话只说明调整后的检验没有达到显著性标准。记录时保留调整条件，再查看原表中的效应大小和区间估计。</p></details>`
};

function defenseSample(guide) {
  return {
    title: guide ? '按这张时间表排练一遍' : '先看一份可以修改的答辩 PPT',
    action: guide ? '下载排练用 PPT' : '查看答辩样例',
    body: `<p>这份自制的 8 页 PPTX 以课堂反馈为例，每页都附有讲稿和计时提示。文字、表格和流程图可在演示软件中修改。结果页演示如何整理数据，不含实测结果。</p>
      ${guide ? '' : `<div class="example-slide"><small>毕业答辩教学示例　 /　 5 分钟</small>
        <h3>课堂反馈方式的研究设计</h3>
        <p>口头提问和匿名投票，怎样比较课堂参与情况？</p>
        <small>01　/　08　　封面 · 15 秒</small></div>`}${row(download('classroom-defense.pptx','8 页答辩示例 · PPTX'))}
      <a class="example-next" href="${guide ? '/features/ppt/' : '/guides/research-ppt/'}">${guide ? '用自己的论文制作演示文稿' : '查看每一页的讲述要点和用时'} →</a>`
  };
}

const examples = new Map([
  ['/features/ppt/', defenseSample(false)],
  ['/guides/research-ppt/', defenseSample(true)],
  ['/features/ai-writing/', writingSample(false)],
  ['/guides/paper-outline/', writingSample(true)],
  ['/features/format/', formatSample(false)],
  ['/guides/docx-format/', formatSample(true)],
  ['/features/ai-detection/', detection],
  ['/features/pdf-translation/', translation]
]);

export function publicExample(slug) {
  const sample = examples.get(slug);
  if (!sample) return null;
  return {
    action: sample.action,
    html: `<section class="public-section public-example" id="example" aria-labelledby="example-title"><h2 id="example-title">${sample.title}</h2>${sample.body}</section>`
  };
}
