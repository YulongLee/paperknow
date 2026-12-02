import {esc} from './ui.mjs';

const abstractHeading = /^(?:abstract|摘\s*要)\s*[:：]?$/i;
const genericSection = /^(?:introduction|background|model architecture|method(?:ology|s)?|materials and methods|results|discussion|conclusions?|experiments?|引言|背景|研究背景|方法|研究方法|模型架构|实验|结果|讨论|结论)$/i;
const backMatter = /^(?:references|bibliography|acknowledg(?:e)?ments?|参考文献|致谢)$/i;
const headingLine = /^#{1,6}\s+([^\n]{1,160})$/;
const captionLine = /^(?:Figure|Fig\.|Table|图|表)\s*\d+(?:[.\-]\d+)*\s*[:：.、]\s*\S/i;

function shorten(value, limit) {
  const characters = Array.from(value);
  return characters.length <= limit ? value : characters.slice(0, limit - 1).join('').trimEnd() + '…';
}

export function readerIntroduction(paper, parts) {
  const sections = [];
  let caption = '';
  let abstract = paper.scope === 'abstract' ? paper.text : paper.abstract;
  let collectingAbstract = false;
  const abstractParts = [];
  for (const {text} of parts) {
    const heading = headingLine.exec(text)?.[1] || (abstractHeading.test(text) ? text : '');
    if (heading) {
      const label = heading.replace(/^\d+(?:\.\d+)*[.、]?\s+/, '').trim();
      if (collectingAbstract && abstractParts.length) abstract = abstractParts.join(' ');
      if (backMatter.test(label)) break;
      collectingAbstract = !abstract && abstractHeading.test(label);
      if (!abstractHeading.test(label) && label.toLowerCase() !== paper.title?.toLowerCase()) sections.push(label);
    } else {
      if (collectingAbstract) abstractParts.push(text);
      const line = text.split('\n', 1)[0].trim();
      if (!caption && captionLine.test(line)) caption = line;
    }
  }
  const excerpt = String(abstract || abstractParts[0] || '').replace(/^(?:#{1,6}\s*)?(?:abstract|摘\s*要)(?:\s*[:：]\s*|\s*\n+)/i, '').replace(/\s+/g, ' ').trim();
  const keyword = Array.isArray(paper.keywords) && paper.keywords.find(word => typeof word === 'string' && word.trim() && word.trim().length <= 50);
  const topic = keyword || sections.find(s => s.length <= 50 && !genericSection.test(s));
  const subject = topic ? '“' + topic.trim() + '”' : '《' + shorten(paper.title || '本文', 46) + '》';
  const questions = [topic ? '文中如何解释' + subject + '？' : subject + '主要研究什么问题？'];
  if (caption && paper.scope === 'full') {
    const label = caption.match(/^(?:Figure|Fig\.|Table|图|表)\s*\d+(?:[.\-]\d+)*/i)[0];
    const description = caption.slice(label.length).replace(/^[\s:：.、]+|[.。]+$/g, '').trim();
    const detail = description && description.length <= 64 ? '（' + description + '）' : '';
    questions.push(label + detail + '展示了什么？请结合原文解释。');
  } else {
    questions.push(paper.scope === 'abstract' ? '摘要中提到了哪些发现和适用条件？' : '关于' + subject + '，作者给出了哪些证据？');
  }
  return {excerpt, preview:shorten(excerpt, 320), sections:[...new Set(sections)].slice(0,3), questions};
}

export function readerIntroductionMarkup(intro) {
  const head = intro.excerpt || intro.sections.length ? '<strong>本文速览</strong>' : '<strong>从这篇文献开始提问</strong>';
  let body = '';
  if (intro.excerpt) {
    body = intro.preview === intro.excerpt ? '<p>' + esc(intro.excerpt) + '</p>'
      : '<details><summary aria-label="展开或收起原文摘要"><span class="lit-intro-preview">' + esc(intro.preview) + '</span><span class="lit-intro-open">展开摘要</span><span class="lit-intro-close">收起摘要</span></summary><p>' + esc(intro.excerpt) + '</p></details>';
    body = '<span class="lit-intro-source">原文摘要</span>' + body;
  } else if (intro.sections.length) {
    body = '<span class="lit-intro-source">原文章节</span><p>' + intro.sections.map(esc).join(' · ') + '</p>';
  }
  return '<div class="lit-ai-empty lit-reader-intro">' + head + body + '</div>';
}
