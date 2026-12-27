import DOMPurify from 'dompurify';
import { isErrorCode, getTranslations, type Locale } from '../../shared/i18n';
import {
  FontSettings,
  PageSettings,
  ExtensionSettings,
  HeaderFooterSettings,
  CoverSettings,
  PreviewSettings,
} from '../store/useAppStore';
import { TimeoutError } from './asyncUtils';
import { buildFinalCss, getPageWidthMm, getPageHeightMm } from './cssTemplate';
import { buildFontFaceCss, getBuiltinFontFamilies } from './fontFace';
import { parseFrontMatter, formatDate } from './frontMatter';
import type { FrontMatterData } from './frontMatter';
import { getHljsTheme, getHljsBaseStyles } from './hljsThemes';
import { escapeHtml } from './htmlUtils';
import { logger } from './logger';
import { createMarkdownIt } from './markdown';
import { renderMathInlineAsync, renderMathDisplayAsync } from './mathjaxPlugin';
import { renderMermaidToSvg } from './mermaidPlugin';
import previewCssTemplate from '../assets/preview.css?raw';

/**
 * 解析文档标题：front matter title → 正文首个 H1。
 * 标题归文档作者所有，两者都没有时返回空串，应用不编造任何兜底文案。
 */
function resolveDocumentTitle(frontMatter: FrontMatterData, markdownBody: string): string {
  const fmTitle = frontMatter.title;
  if (typeof fmTitle === 'string' && fmTitle.trim()) {
    return fmTitle.trim();
  }
  const h1Match = markdownBody.match(/^#\s+(.+)$/m);
  return h1Match ? h1Match[1].trim() : '';
}

export interface HtmlGeneratorOptions {
  markdown: string;
  page: PageSettings;
  font: FontSettings;
  extensions: ExtensionSettings;
  headerFooter: HeaderFooterSettings;
  cover: CoverSettings;
  preview: PreviewSettings;
  locale: Locale;
}

const transformFootnotesToPagedJs = (html: string): string => {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  const footnotesContainer = doc.querySelector('.footnotes');
  if (!footnotesContainer) return html;

  const footnoteItems = footnotesContainer.querySelectorAll('li[id^="fn"]');
  const footnoteMap = new Map<string, string>();

  footnoteItems.forEach((item) => {
    const id = item.id;
    const clone = item.cloneNode(true) as HTMLElement;
    const backref = clone.querySelector('.footnote-backref');
    if (backref) backref.remove();
    footnoteMap.set(id, clone.innerHTML.trim());
  });

  const refs = doc.querySelectorAll('sup.footnote-ref a');
  refs.forEach((ref) => {
    const href = ref.getAttribute('href');
    if (!href) return;
    const footnoteId = href.replace('#', '');
    const content = footnoteMap.get(footnoteId);
    if (!content) return;

    const footnoteEl = doc.createElement('div');
    footnoteEl.className = 'pagedjs-footnote';
    // Paged.js 通过 CSS float: footnote 识别脚注元素，无需 data-note 属性。
    // data-note 系列属性是 Paged.js 边注 (margin notes) 使用的，会干扰脚注处理。
    footnoteEl.setAttribute('data-break-before', 'avoid');
    // 剥掉外层 <p> 包裹，让 ::marker 与内容在同一行，避免 ::marker 额外占行导致 scrollHeight 低估实际高度
    footnoteEl.innerHTML = content.replace(/^<p>([\s\S]*)<\/p>\s*$/, '$1');

    // 插入到引用的父元素后面，而非 <sup> 内部
    // markdown-it 的 footnote-ref 结构为 <sup><a class="footnote-ref">...</a></sup>
    // 脚注内容（可能含块级元素）不应放在 <sup> 中
    const refParent = ref.parentElement; // 通常为 <sup>
    if (refParent && refParent.tagName === 'SUP') {
      refParent.after(footnoteEl);
      // 标记包含脚注的容器，Paged.js 用此判断是否需要处理脚注区域
      refParent.setAttribute('data-has-notes', 'true');
    } else {
      ref.parentNode?.appendChild(footnoteEl);
      if (ref.parentElement) {
        ref.parentElement.setAttribute('data-has-notes', 'true');
      }
    }
  });

  footnotesContainer.remove();

  const footnotesSep = doc.querySelector('.footnotes-sep');
  if (footnotesSep) footnotesSep.remove();

  return doc.body.innerHTML;
};

/**
 * 中文安全的 slug：保留字母数字、连字符与中日韩文字，去除其他字符并转小写。
 * 用于在插件（uslug）对中文标题可能转写/丢失时，提供可预测的 id 兜底。
 */
const cjkSlug = (text: string): string =>
  (text || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\w一-龥-]/g, '');

/**
 * 目录后处理（仅当文档含 [TOC]、插件已生成 .aimtp-toc 时生效）：
 * 1. 校正正文标题 id —— 保留插件生成的合法且唯一的 id，否则按 cjkSlug 补齐唯一 id；
 * 2. 按「标题文本顺序」重写 TOC 链接 href，确保中文锚点一一对应（含重复标题正确处理）；
 * 3. 在每条 TOC 链接内追加引导点（.toc-leader）与页码占位（.toc-page[data-target]），
 *    页码由 PagedJsAdapter 在分页完成后回填；
 * 4. 在目录列表前插入本地化标题（.toc-title）。
 */
const enrichToc = (html: string, locale: Locale, tocDepth: number): string => {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const toc = doc.querySelector('.aimtp-toc');
  if (!toc) return html;

  // 1. 校正标题 id 并保证全局唯一（Paged.js 分页后会把 id 改为 data-id，由 PagedJsAdapter 恢复）
  const headings = Array.from(doc.querySelectorAll('h1, h2, h3, h4, h5, h6')) as HTMLElement[];
  const usedIds = new Set<string>();
  for (const h of headings) {
    let id = h.id;
    if (!id || usedIds.has(id)) {
      const base = cjkSlug(h.textContent || '') || 'section';
      id = base;
      let n = 2;
      while (usedIds.has(id)) id = `${base}-${n++}`;
    }
    usedIds.add(id);
    h.id = id;
  }

  // 2 & 3. 按文档顺序一一配对，重写 TOC 链接 href 并追加引导点 + 页码占位。
  // 目录中的链接顺序与「同层级标题（level ≤ tocDepth）」的文档顺序一致，
  // 故按索引配对比按文本匹配更稳健（可正确处理重复标题、含内联标记的标题）。
  const tocLinks = Array.from(toc.querySelectorAll('a[href^="#"]')) as HTMLAnchorElement[];
  const tocHeadings = headings.filter((h) => {
    const lvl = parseInt(h.tagName.substring(1), 10);
    return lvl >= 1 && lvl <= tocDepth;
  });
  for (let i = 0; i < tocLinks.length; i++) {
    const target = tocHeadings[i];
    if (!target) break;
    const link = tocLinks[i];
    link.setAttribute('href', `#${target.id}`);
    const leader = doc.createElement('span');
    leader.className = 'toc-leader';
    const page = doc.createElement('span');
    page.className = 'toc-page';
    page.setAttribute('data-target', target.id);
    link.appendChild(leader);
    link.appendChild(page);
  }

  // 4. 本地化目录标题
  const titleDiv = doc.createElement('div');
  titleDiv.className = 'toc-title';
  titleDiv.textContent = getTranslations(locale).settings.extensions.tocTitle;
  toc.parentNode?.insertBefore(titleDiv, toc);

  return doc.body.innerHTML;
};

export const generateHtml = async (options: HtmlGeneratorOptions): Promise<string> => {
  const { markdown, page, font, extensions, headerFooter, cover, preview, locale } = options;

  try {
    const { data: frontMatter, content: markdownWithoutFrontMatter } = parseFrontMatter(markdown);

    const md = createMarkdownIt({
      codeHighlight: extensions.codeHighlight,
      showLineNumbers: extensions.showLineNumbers,
      taskLists: extensions.taskLists,
      footnotes: extensions.footnotes,
      mermaid: extensions.mermaid,
      mathJax: extensions.mathJax,
      mark: extensions.mark,
      ins: extensions.ins,
      sub: extensions.sub,
      sup: extensions.sup,
      githubAlerts: extensions.githubAlerts,
      toc: extensions.toc,
      tocDepth: extensions.tocDepth,
    });

    let content = markdownWithoutFrontMatter;

    if (extensions.mathJax) {
      try {
        content = await preRenderMathJax(content);
      } catch (error) {
        logger.error('MathJax pre-render error:', error);
      }
    }

    let result = md.render(content);

    logger.log(`[generateHtml] After markdown render, length: ${result.length}`);

    if (extensions.mermaid) {
      try {
        result = await preRenderMermaid(result, locale);
      } catch (error) {
        logger.error('Mermaid pre-render error:', error);
      }
    }

    try {
      const sanitized = DOMPurify.sanitize(result, {
        ADD_ATTR: [
          'target',
          'id',
          'data-processed',
          'xlink:href',
          'xmlns:xlink',
          'overflow',
          'pointer-events',
          'focusable',
          'tabindex',
          'mathvariant',
          'stretchy',
          'symmetric',
          'lspace',
          'rspace',
          'minsize',
          'maxsize',
          'largeop',
          'movablelimits',
          'display',
          'color',
          'mathcolor',
          'mathbackground',
          'fontsize',
          'data-*',
          'aria-hidden',
        ],
        ALLOWED_TAGS: [
          'h1',
          'h2',
          'h3',
          'h4',
          'h5',
          'h6',
          'p',
          'ul',
          'ol',
          'li',
          'blockquote',
          'pre',
          'code',
          'table',
          'thead',
          'tbody',
          'tr',
          'th',
          'td',
          'a',
          'strong',
          'em',
          'br',
          'hr',
          'div',
          'span',
          'img',
          'svg',
          'path',
          'g',
          'rect',
          'circle',
          'text',
          'tspan',
          'line',
          'polyline',
          'polygon',
          'input',
          'ins',
          'mark',
          'sub',
          'sup',
          'b',
          's',
          'section',
          'nav',
          'defs',
          'use',
          'clipPath',
          'symbol',
          'desc',
          'title',
          'style',
          'foreignObject',
          'marker',
          'stop',
          'linearGradient',
          'radialGradient',
          'filter',
          'feGaussianBlur',
          'feOffset',
          'feMerge',
          'feMergeNode',
          'feFlood',
          'feColorMatrix',
          'feComponentTransfer',
          'feFuncA',
          'feFuncR',
          'feFuncG',
          'feFuncB',
          'feBlend',
          'feComposite',
          'feDropShadow',
          'mask',
          'pattern',
          'image',
          'textPath',
          'animate',
          'animateTransform',
          'set',
          'math',
          'mrow',
          'mi',
          'mn',
          'mo',
          'mtext',
          'mfrac',
          'msub',
          'msup',
          'msubsup',
          'munder',
          'mover',
          'munderover',
          'mtable',
          'mtr',
          'mtd',
          'mlabeledtr',
          'mspace',
          'mphantom',
          'mpadded',
          'menclose',
          'maction',
          'mstyle',
          'ms',
          'annotation',
          'semantics',
          'switch',
          ...(extensions.kbd ? ['kbd'] : []),
        ],
        ALLOWED_ATTR: [
          'href',
          'src',
          'alt',
          'title',
          'class',
          'style',
          'target',
          'id',
          'data-processed',
          'd',
          'fill',
          'stroke',
          'stroke-width',
          'stroke-dasharray',
          'stroke-dashoffset',
          'stroke-linecap',
          'stroke-linejoin',
          'stroke-miterlimit',
          'stroke-opacity',
          'fill-opacity',
          'opacity',
          'transform',
          'x',
          'y',
          'width',
          'height',
          'cx',
          'cy',
          'r',
          'rx',
          'ry',
          'viewBox',
          'preserveAspectRatio',
          'xmlns',
          'xmlns:xlink',
          'font-family',
          'font-size',
          'font-weight',
          'font-style',
          'font-variant',
          'text-anchor',
          'dominant-baseline',
          'alignment-baseline',
          'baseline-shift',
          'letter-spacing',
          'word-spacing',
          'text-decoration',
          'textLength',
          'lengthAdjust',
          'paint-order',
          'x1',
          'y1',
          'x2',
          'y2',
          'points',
          'dy',
          'dx',
          'stdDeviation',
          'flood-opacity',
          'flood-color',
          'cursor',
          'marker-end',
          'marker-start',
          'marker-mid',
          'refX',
          'refY',
          'markerWidth',
          'markerHeight',
          'orient',
          'markerUnits',
          'clip-rule',
          'fill-rule',
          'clip-path',
          'mask',
          'stop-color',
          'stop-opacity',
          'type',
          'checked',
          'data-line',
          'data-math',
          'aria-label',
          'role',
          'rev',
          'xlink:href',
          'overflow',
          'pointer-events',
          'focusable',
          'tabindex',
          'mathvariant',
          'stretchy',
          'symmetric',
          'lspace',
          'rspace',
          'minsize',
          'maxsize',
          'largeop',
          'movablelimits',
          'display',
          'color',
          'mathcolor',
          'mathbackground',
          'fontsize',
          'aria-hidden',
          'alttext',
          'jax',
          'scriptlevel',
          'displaystyle',
          'mathsize',
          'dir',
          'mathspacing',
          'form',
          'fence',
          'separator',
          'accent',
          'accentunder',
          'align',
          'close',
          'open',
          'bevelled',
          'denomalign',
          'numalign',
          'linethickness',
          'subscriptshift',
          'superscriptshift',
          'notation',
          'depth',
          'voffset',
          'offset',
          'position',
          'columnalign',
          'rowalign',
          'columnspacing',
          'rowspacing',
          'columnlines',
          'rowlines',
          'frame',
          'framespacing',
          'equalcolumns',
          'equalrows',
          'side',
          'selection',
          'actiontype',
          'name',
          'cdgroup',
          'encoding',
          'definitionurl',
          'nth',
          'scope',
          'stackalign',
          'charalign',
          'charspacing',
          'longdivstyle',
          'color-interpolation',
          'color-interpolation-filters',
          'color-rendering',
          'shape-rendering',
          'text-rendering',
          'image-rendering',
          'data-id',
          'data-type',
        ],
        // MathJax v4 使用 mjx-* 自定义元素（Custom Elements），用 CUSTOM_ELEMENT_HANDLING 统一放行
        CUSTOM_ELEMENT_HANDLING: {
          tagNameCheck: /^mjx-/,
          attributeNameCheck: /^(mjx-|data-)/,
          allowCustomizedBuiltInElements: true,
        },
      });
      result = sanitized as unknown as string;

      if (!result || result.trim().length === 0) {
        logger.warn('DOMPurify sanitization resulted in empty content');
      } else {
        logger.log(`DOMPurify sanitization completed, content length: ${result.length}`);
      }
    } catch (e) {
      // fail-closed：净化失败时绝不把未净化的 HTML 送入预览 iframe
      logger.error('DOMPurify sanitization failed:', e);
      throw new Error('errors.sanitizationFailed', { cause: e });
    }

    if (extensions.footnotes && extensions.footnoteMode === 'page-bottom') {
      try {
        result = transformFootnotesToPagedJs(result);
      } catch (error) {
        logger.error('Footnote transformation error:', error);
      }
    }

    // 处理 HTML 节点（图片缓存刷新、分页标记等）
    const parser = new DOMParser();
    const doc = parser.parseFromString(result, 'text/html');

    // 1. 处理图片缓存刷新 (Cache Busting)
    const images = doc.querySelectorAll('img');
    const timestamp = Date.now();
    images.forEach((img) => {
      const src = img.getAttribute('src');
      if (src && !src.startsWith('data:')) {
        try {
          const url = new URL(src, window.location.origin);
          url.searchParams.set('t', timestamp.toString());
          img.setAttribute('src', url.toString());
        } catch {
          // 无效 URL 保持原样
        }
      }
    });

    // 2. 处理分页标记
    if (extensions.h1PageBreak) {
      const h1Elements = doc.querySelectorAll('h1');
      h1Elements.forEach((el, index) => {
        if (index === 0) return;
        el.classList.add('aimtp-page-break-before');
        el.setAttribute('data-break-before', 'page');
      });
    }
    if (extensions.h2PageBreak) {
      const h2Elements = doc.querySelectorAll('h2');
      h2Elements.forEach((el, index) => {
        if (index === 0) return;
        el.classList.add('aimtp-page-break-before');
        el.setAttribute('data-break-before', 'page');
      });
    }
    result = doc.body.innerHTML;

    // 目录（TOC）后处理：仅当文档含 [TOC]（插件已生成 .aimtp-toc）时生效。
    // 校正标题 id 与 TOC 链接 href 的中文一致性，并追加页码占位（分页后回填）。
    if (extensions.toc) {
      result = enrichToc(result, locale, extensions.tocDepth);
    }

    const hljsTheme = extensions.codeTheme || 'github';

    const hljsStyles = extensions.codeHighlight
      ? `<style>${getHljsBaseStyles(font.baseSize * 0.8)}${getHljsTheme(hljsTheme)}</style>`
      : '';

    const fontsCssWithRealPath = buildFontFaceCss(getBuiltinFontFamilies());

    const titleText = resolveDocumentTitle(frontMatter, markdownWithoutFrontMatter);

    // 封面（标题/日期）与页眉页脚「标题」都依赖文档自身提供的字段。
    // 缺失时只抛错误码，由渲染层按界面语言翻译后提示用户，这里不兜底、不编造文案。
    if (cover.enabled && !titleText) {
      throw new Error('errors.coverTitleMissing');
    }
    if (
      headerFooter.enabled &&
      (headerFooter.header.content === 'title' || headerFooter.footer.content === 'title') &&
      !titleText
    ) {
      throw new Error('errors.headerFooterTitleMissing');
    }
    if (cover.enabled && !frontMatter.date) {
      throw new Error('errors.coverDateMissing');
    }

    const finalCss = buildFinalCss(previewCssTemplate, {
      page,
      font,
      cover,
      headerFooter,
      preview,
    });

    const processedCss =
      headerFooter.enabled &&
      (headerFooter.header.content === 'title' || headerFooter.footer.content === 'title')
        ? finalCss.replace(
            /content:\s*"title"/g,
            `content: "${titleText.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`,
          )
        : finalCss;

    logger.debug(
      '[htmlGenerator] headerFooter config:',
      JSON.stringify({
        enabled: headerFooter.enabled,
        headerContent: headerFooter.header.content,
        footerContent: headerFooter.footer.content,
      }),
    );
    const hasAtPage = processedCss.includes('@page');
    const hasBottomCenter =
      processedCss.includes('@bottom-center') ||
      processedCss.includes('@bottom-left') ||
      processedCss.includes('@bottom-right');
    const hasContentCounter = processedCss.includes('counter(page)');
    logger.debug('[htmlGenerator] CSS check:', { hasAtPage, hasBottomCenter, hasContentCounter });

    const finalHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
<style>${fontsCssWithRealPath}</style>${hljsStyles}
  <style data-aimtp-css>
  /* --paper-height-mm 供 PagedJsAdapter 计算图片 max-height：分页前需要知道
     内容区可用高度，而 @page 的 size 只写纸张名（A4 / A3）不含毫米数，
     从 CSSOM 读这个变量最简单可靠。 */
  :root { --paper-width-mm: ${getPageWidthMm(page)}mm; --paper-height-mm: ${getPageHeightMm(page)}mm; }
  .cover-page { width: calc(var(--paper-width-mm) - (${page.margins.left}mm + ${page.margins.right}mm)); margin: 0 auto; }
    ${processedCss}
  </style>
</head>
<body>
  ${
    cover.enabled
      ? `
    <div class="cover-page">
      <div class="cover-content">
          <h1>${DOMPurify.sanitize(String(titleText))}</h1>
          ${frontMatter.author ? `<p class="cover-author">${DOMPurify.sanitize(frontMatter.author)}</p>` : ''}
          ${frontMatter.date ? `<p class="cover-date">${DOMPurify.sanitize(formatDate(frontMatter.date))}</p>` : ''}
      </div>
    </div>
  `
      : ''
  }
  ${result}
</body>
</html>`.trim();

    logger.log(`[generateHtml] Final HTML length: ${finalHtml.length}`);
    return finalHtml;
  } catch (error) {
    logger.error('HTML generation error:', error);
    // 文档字段缺失等「文档侧」错误以错误码形式继续向上抛，由渲染层翻译后提示用户
    if (error instanceof Error && isErrorCode(error.message)) {
      throw error;
    }
    const message = escapeHtml(error instanceof Error ? error.message : String(error));
    return `<html><body><h1>Error generating HTML</h1><p>${message}</p></body></html>`;
  }
};

const MERMAID_DOC_TIMEOUT = 30000;
const MERMAID_SINGLE_TIMEOUT = 8000;

const createMermaidErrorNode = (doc: Document, message: string): HTMLElement => {
  const el = doc.createElement('div');
  el.className = 'mermaid-error';
  el.textContent = message;
  return el;
};

/** 检查 CSS 值中的括号是否配对，避免写入被截断的 rgb()/color-mix() 声明 */
const hasBalancedParens = (value: string): boolean => {
  let depth = 0;
  for (const char of value) {
    if (char === '(') depth++;
    else if (char === ')') depth--;
    if (depth < 0) return false;
  }
  return depth === 0;
};

/**
 * Mermaid 13 SVG 最小兼容修补：
 * 1. v13 render(id) 已设置根 <svg id>，仅当缺失时从 data-id 兜底同步；
 * 2. Paged.js 克隆可能剥离 SVG 内 <style> 或改写 id，因此把 <style> 中的
 *    stroke/fill 静态值（output.cssVariables:false）写入 inline style；
 *    跳过实心箭头（fill 有颜色且 stroke=none），避免给箭头多余描边。
 * v12 的外部 <style class="mermaid-fallback-css"> 复制已移除，避免多图表 class 串色。
 */
const applyV13SvgCompat = (svgEl: SVGElement): void => {
  if (!svgEl.id && svgEl.getAttribute('data-id')) {
    svgEl.id = svgEl.getAttribute('data-id')!;
  }

  const styleEl = svgEl.querySelector('style');
  if (!styleEl?.textContent) return;

  const propsByClass = new Map<string, Map<string, string>>();
  const ruleRegex = /\.([a-zA-Z0-9_-]+)\s*\{([^}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = ruleRegex.exec(styleEl.textContent)) !== null) {
    const className = match[1];
    if (propsByClass.has(className)) continue;
    const props = new Map<string, string>();
    for (const prop of ['stroke', 'fill'] as const) {
      const propMatch = match[2].match(new RegExp(`(?:^|[;{])\\s*${prop}\\s*:\\s*([^;}]+)`));
      const value = propMatch?.[1]?.trim();
      if (value && value !== 'none' && !value.includes('var(') && hasBalancedParens(value)) {
        props.set(prop, value);
      }
    }
    if (props.size > 0) propsByClass.set(className, props);
  }
  if (propsByClass.size === 0) return;

  for (const el of svgEl.querySelectorAll('*')) {
    for (const [className, props] of propsByClass) {
      if (!el.classList.contains(className)) continue;
      for (const [prop, value] of props) {
        if (el.getAttribute(prop) !== 'none') continue;
        if (prop === 'stroke' && el.getAttribute('fill') && el.getAttribute('fill') !== 'none')
          continue;
        if (el instanceof SVGElement) el.style.setProperty(prop, value);
      }
    }
  }
};

/**
 * Mermaid 13 DOM 化预渲染：
 * - 直接读取 <pre>.textContent，不再做正则抓取与实体解码；
 * - 用节点替换彻底消除 String.replace 的 $& / $` / $' 展开问题；
 * - 单图 8s / 全文 30s 超时，失败或超时仅替换当前图，不中断全文。
 */
const preRenderMermaid = async (html: string, locale: Locale): Promise<string> => {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const pres = Array.from(doc.querySelectorAll('pre.mermaid'));
  if (pres.length === 0) return html;

  const errors = getTranslations(locale).errors;
  const deadline = Date.now() + MERMAID_DOC_TIMEOUT;
  logger.log(`Pre-rendering ${pres.length} Mermaid v13 diagram(s)...`);

  for (const [index, pre] of pres.entries()) {
    const id = pre.id || `mermaid-${index + 1}`;
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      logger.error(`[Mermaid] Document timeout reached, skipping ${id}`);
      pre.replaceWith(createMermaidErrorNode(doc, errors.mermaidTimeout));
      continue;
    }

    try {
      const { svg } = await renderMermaidToSvg(
        pre.textContent ?? '',
        id,
        Math.min(MERMAID_SINGLE_TIMEOUT, remaining),
      );
      const svgDoc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      if (svgDoc.querySelector('parsererror')) {
        throw new Error('Invalid SVG returned by Mermaid');
      }
      const imported = doc.importNode(svgDoc.documentElement, true);
      if (!(imported instanceof SVGElement)) {
        throw new Error('Imported Mermaid root is not an SVGElement');
      }
      imported.classList.add('aimtp-mermaid-svg');
      applyV13SvgCompat(imported);
      pre.replaceWith(imported);
    } catch (error) {
      logger.error(`[Mermaid] Failed to render ${id}:`, error);
      const isTimeout = error instanceof TimeoutError;
      const fallback = isTimeout ? errors.mermaidTimeout : errors.mermaidRenderFailed;
      // v13 MermaidError.shortMessage 为单行摘要；error.message 是多行代码框，不适合直接展示
      const rawShortMessage =
        !isTimeout && error && typeof error === 'object' && 'shortMessage' in error
          ? (error as { shortMessage?: unknown }).shortMessage
          : undefined;
      const shortMessage = typeof rawShortMessage === 'string' ? rawShortMessage.slice(0, 200) : '';
      const node = createMermaidErrorNode(
        doc,
        shortMessage ? `${fallback}: ${shortMessage}` : fallback,
      );
      if (shortMessage) node.setAttribute('title', shortMessage);
      pre.replaceWith(node);
    }
  }

  return doc.body.innerHTML;
};

const preRenderMathJax = async (markdown: string): Promise<string> => {
  const isLikelyMath = (s: string): boolean => {
    const trimmed = s.trim();
    if (!trimmed) return false;
    return /[a-zA-Z\\{}^_]/.test(trimmed);
  };

  // 用占位符保护代码块内容，避免代码块中的 $...$ 被误当作数学公式渲染
  // 使用纯文本占位符（§§AIMTP_CB_N§§），不含特殊字符：
  // - 不会被 markdown-it 吞掉（不像 \x00 null 字节）
  // - 不会被 DOMPurify 删除（不像 HTML 注释 <!--->）
  // - 不含 $ 符号，不会被数学正则匹配
  const codeBlockPlaceholders: string[] = [];
  const cbPlaceholder = (idx: number) => `§§AIMTP_CB_${idx}§§`;

  const protectCodeBlocks = (text: string): string => {
    // 保护围栏代码块 ```...```（要求开闭标记在行首，最多3空格缩进，与 markdown-it/CommonMark 一致）
    let result = text.replace(/^ {0,3}`{3,}[^\n]*\n[\s\S]*?^ {0,3}`{3,}[ \t]*$/gm, (match) => {
      const placeholder = cbPlaceholder(codeBlockPlaceholders.length);
      codeBlockPlaceholders.push(match);
      return placeholder;
    });
    // 保护行内代码 `...` 和 ``...``（使用反向引用匹配相同数量的反引号，避免双反引号导致悬空反引号跨行吞噬）
    result = result.replace(/(`+)([\s\S]*?)\1/g, (match) => {
      const placeholder = cbPlaceholder(codeBlockPlaceholders.length);
      codeBlockPlaceholders.push(match);
      return placeholder;
    });
    return result;
  };

  const restoreCodeBlocks = (text: string): string => {
    return text.replace(/§§AIMTP_CB_(\d+)§§/g, (_, idx) => {
      return codeBlockPlaceholders[parseInt(idx)] || '';
    });
  };

  const replaceMathAsync = async (
    text: string,
    regex: RegExp,
    display: boolean,
  ): Promise<string> => {
    const matches = [...text.matchAll(regex)];
    if (matches.length === 0) return text;

    logger.log(`Pre-rendering ${matches.length} MathJax formula(s)...`);

    let result = '';
    let lastIndex = 0;

    for (const match of matches) {
      result += text.slice(lastIndex, match.index);
      const math = match[1].trim();
      const fullMatchLen = match[0].length;

      if (isLikelyMath(math)) {
        try {
          const svg = display
            ? await renderMathDisplayAsync(math)
            : await renderMathInlineAsync(math);
          result += svg;
        } catch (error) {
          logger.error(`Failed to render math:`, error);
          result += match[0];
        }
      } else {
        result += match[0];
      }

      lastIndex = match.index! + fullMatchLen;
    }

    result += text.slice(lastIndex);
    return result;
  };

  // 1. 先保护代码块
  const protectedText = protectCodeBlocks(markdown);
  // 2. 在受保护文本上替换数学公式（占位符不含 $，不会被误匹配）
  let result = await replaceMathAsync(protectedText, /(?<!\\)\$\$([\s\S]*?)\$\$/g, true);
  result = await replaceMathAsync(result, /(?<!\\)\$([^$\n\r]+?)\$/g, false);
  // 3. 恢复代码块
  return restoreCodeBlocks(result);
};
