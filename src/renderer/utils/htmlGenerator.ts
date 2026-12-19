import { createMarkdownIt } from './markdown';
import { buildFontFaceCss, getBuiltinFontFamilies } from './fontFace';
import { FontSettings, PageSettings, ExtensionSettings, HeaderFooterSettings, CoverSettings, PreviewSettings } from '../store/useAppStore';
import { logger } from './logger';
import DOMPurify from 'dompurify';
import { getHljsTheme, getHljsBaseStyles } from './hljsThemes';
import { parseFrontMatter, formatDate } from './frontMatter';
import type { FrontMatterData } from './frontMatter';
import { isErrorCode, getTranslations, type Locale } from '../../shared/i18n';
import { renderMermaidSync } from './mermaidPlugin';
import { renderMathInlineAsync, renderMathDisplayAsync } from './mathjaxPlugin';
import { buildFinalCss, getPageWidthMm, getPageHeightMm } from './cssTemplate';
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
        result = await preRenderMermaid(result);
      } catch (error) {
        logger.error('Mermaid pre-render error:', error);
      }
    }

    try {
      const sanitized = DOMPurify.sanitize(result, {
        ADD_ATTR: ['target', 'id', 'data-processed', 'xlink:href', 'xmlns:xlink', 'overflow', 'pointer-events', 'focusable', 'tabindex', 'mathvariant', 'stretchy', 'symmetric', 'lspace', 'rspace', 'minsize', 'maxsize', 'largeop', 'movablelimits', 'display', 'color', 'mathcolor', 'mathbackground', 'fontsize', 'data-*', 'aria-hidden'],
        ALLOWED_TAGS: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'a', 'strong', 'em', 'br', 'hr', 'div', 'span', 'img', 'svg', 'path', 'g', 'rect', 'circle', 'text', 'tspan', 'line', 'polyline', 'polygon', 'input', 'ins', 'mark', 'sub', 'sup', 'b', 's', 'section', 'nav', 'defs', 'use', 'clipPath', 'symbol', 'desc', 'title', 'style', 'foreignObject', 'marker', 'stop', 'linearGradient', 'radialGradient', 'filter', 'feGaussianBlur', 'feOffset', 'feMerge', 'feMergeNode', 'feFlood', 'feColorMatrix', 'feComponentTransfer', 'feFuncA', 'feFuncR', 'feFuncG', 'feFuncB', 'feBlend', 'feComposite', 'feDropShadow', 'mask', 'pattern', 'image', 'textPath', 'animate', 'animateTransform', 'set', 'math', 'mrow', 'mi', 'mn', 'mo', 'mtext', 'mfrac', 'msub', 'msup', 'msubsup', 'munder', 'mover', 'munderover', 'mtable', 'mtr', 'mtd', 'mlabeledtr', 'mspace', 'mphantom', 'mpadded', 'menclose', 'maction', 'mstyle', 'ms', 'annotation', 'semantics', 'switch', ...(extensions.kbd ? ['kbd'] : [])],
        ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'class', 'style', 'target', 'id', 'data-processed', 'd', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'fill-opacity', 'opacity', 'transform', 'x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'viewBox', 'preserveAspectRatio', 'xmlns', 'xmlns:xlink', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant', 'text-anchor', 'dominant-baseline', 'alignment-baseline', 'baseline-shift', 'letter-spacing', 'word-spacing', 'text-decoration', 'textLength', 'lengthAdjust', 'paint-order', 'x1', 'y1', 'x2', 'y2', 'points', 'dy', 'dx', 'stdDeviation', 'flood-opacity', 'flood-color', 'cursor', 'marker-end', 'marker-start', 'marker-mid', 'refX', 'refY', 'markerWidth', 'markerHeight', 'orient', 'markerUnits', 'clip-rule', 'fill-rule', 'clip-path', 'mask', 'stop-color', 'stop-opacity', 'type', 'checked', 'data-line', 'data-math', 'aria-label', 'role', 'rev', 'xlink:href', 'overflow', 'pointer-events', 'focusable', 'tabindex', 'mathvariant', 'stretchy', 'symmetric', 'lspace', 'rspace', 'minsize', 'maxsize', 'largeop', 'movablelimits', 'display', 'color', 'mathcolor', 'mathbackground', 'fontsize', 'aria-hidden', 'alttext', 'jax', 'scriptlevel', 'displaystyle', 'mathsize', 'dir', 'mathspacing', 'form', 'fence', 'separator', 'accent', 'accentunder', 'align', 'close', 'open', 'bevelled', 'denomalign', 'numalign', 'linethickness', 'subscriptshift', 'superscriptshift', 'notation', 'depth', 'voffset', 'offset', 'position', 'columnalign', 'rowalign', 'columnspacing', 'rowspacing', 'columnlines', 'rowlines', 'frame', 'framespacing', 'equalcolumns', 'equalrows', 'side', 'selection', 'actiontype', 'name', 'cdgroup', 'encoding', 'definitionurl', 'nth', 'scope', 'stackalign', 'charalign', 'charspacing', 'longdivstyle', 'color-interpolation', 'color-interpolation-filters', 'color-rendering', 'shape-rendering', 'text-rendering', 'image-rendering', 'data-id', 'data-type'],
        // MathJax v4 使用 mjx-* 自定义元素（Custom Elements），用 CUSTOM_ELEMENT_HANDLING 统一放行
        CUSTOM_ELEMENT_HANDLING: {
          tagNameCheck: /^mjx-/,
          attributeNameCheck: /^(mjx-|data-)/,
          allowCustomizedBuiltInElements: true,
        },
      });
      result = (sanitized as unknown) as string;

      if (!result || result.trim().length === 0) {
        logger.warn('DOMPurify sanitization resulted in empty content');
      } else {
        logger.log(`DOMPurify sanitization completed, content length: ${result.length}`);
      }
    } catch (e) {
      logger.warn('DOMPurify sanitization failed:', e);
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
      headerFooter.enabled
      && (headerFooter.header.content === 'title' || headerFooter.footer.content === 'title')
      && !titleText
    ) {
      throw new Error('errors.headerFooterTitleMissing');
    }
    if (cover.enabled && !frontMatter.date) {
      throw new Error('errors.coverDateMissing');
    }

    const finalCss = buildFinalCss(previewCssTemplate, { page, font, cover, headerFooter, preview });

    const processedCss = (headerFooter.enabled && (headerFooter.header.content === 'title' || headerFooter.footer.content === 'title'))
      ? finalCss.replace(/content:\s*"title"/g, `content: "${titleText.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`)
      : finalCss;

    logger.debug('[htmlGenerator] headerFooter config:', JSON.stringify({ enabled: headerFooter.enabled, headerContent: headerFooter.header.content, footerContent: headerFooter.footer.content }));
    const hasAtPage = processedCss.includes('@page');
    const hasBottomCenter = processedCss.includes('@bottom-center') || processedCss.includes('@bottom-left') || processedCss.includes('@bottom-right');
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
  ${cover.enabled ? `
    <div class="cover-page">
      <div class="cover-content">
          <h1>${DOMPurify.sanitize(String(titleText))}</h1>
          ${frontMatter.author ? `<p class="cover-author">${DOMPurify.sanitize(frontMatter.author)}</p>` : ''}
          ${frontMatter.date ? `<p class="cover-date">${formatDate(frontMatter.date)}</p>` : ''}
      </div>
    </div>
  ` : ''}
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
    return `<html><body><h1>Error generating HTML</h1><p>${(error as Error).message}</p></body></html>`;
  }
};

const decodeHtmlEntities = (text: string): string => {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#x2F;/g, '/');
};

const preRenderMermaid = async (html: string): Promise<string> => {
  const mermaidRegex = /<pre class="mermaid"[^>]*>([\s\S]*?)<\/pre>/g;
  const matches = [...html.matchAll(mermaidRegex)];

  if (matches.length === 0) {
    return html;
  }

  logger.log(`Pre-rendering ${matches.length} Mermaid diagram(s)...`);

  for (const match of matches) {
    const fullMatch = match[0];
    const code = decodeHtmlEntities(match[1].trim());

    try {
      let svg = await renderMermaidSync(code);

      // 修复：Mermaid 11 生成的 SVG 根元素有 data-id 但没有 id，
      // 导致内部 CSS 选择器 #mermaid-xxx 无法命中，消息线等样式失效。
      // 这里将 data-id 同步为 id，使内部样式表生效。
      const dataIdMatch = svg.match(/<svg[^>]*?\sdata-id="([^"]+)"/);
      if (dataIdMatch && !/<svg[^>]*?\sid=/.test(svg)) {
        svg = svg.replace('<svg', `<svg id="${dataIdMatch[1]}"`);
      }

      // 修复：将 CSS 中的 stroke 值直接写入元素 inline style。
      // Mermaid 在 <line> 等元素上设置 stroke="none"，依赖 CSS
      // #mermaid-xxx .className { stroke: color } 来覆盖。但 Paged.js
      // 可能删除 SVG 的 id 属性（存储为 data-id），导致 CSS 选择器
      // 失效，线条不可见。将 stroke 值直接写入 inline style 可绕过
      // 此问题，因为 inline style 特异性最高，不依赖 CSS 选择器。
      svg = applyMermaidStrokeInline(svg);

      // Extract CSS from SVG's <style> and inject it outside the SVG as a
      // fallback, in case the rendering environment (e.g. Paged.js) strips
      // <style> elements nested inside SVG. This ensures Mermaid's
      // class-based styles (e.g. .messageLine0 { stroke: signalColor })
      // still apply — otherwise <line> elements with stroke="none" would
      // remain invisible.
      const cssMatch = svg.match(/<style[^>]*>([\s\S]*?)<\/style>/);
      const svgWithFallback = cssMatch
        ? svg + `<style class="mermaid-fallback-css">${cssMatch[1]}</style>`
        : svg;
      html = html.replace(fullMatch, svgWithFallback);
    } catch (error) {
      logger.error(`Failed to render Mermaid diagram:`, error);
      html = html.replace(
        fullMatch,
        `<div class="mermaid-error" style="color: #d4462a; padding: 12px; background: #fff8f8; border: 1px solid #ffc1aa; border-radius: 6px;">Mermaid 渲染失败: ${(error as Error).message}</div>`
      );
    }
  }

  return html;
};

/**
 * 从 Mermaid SVG 的 <style> 中提取 stroke/fill 声明，直接写入元素 inline style。
 * 这样即使 Paged.js 删除了 SVG 的 id 属性导致 CSS 选择器失效，
 * 值仍能通过 inline style 生效（inline style 特异性最高）。
 */
function applyMermaidStrokeInline(svg: string): string {
  const cssMatch = svg.match(/<style[^>]*>([\s\S]*?)<\/style>/);
  if (!cssMatch) return svg;

  const cssText = cssMatch[1];
  // className → { prop: value }  (e.g. { stroke: '#999', fill: '#e8e8e8' })
  const propsByClass = new Map<string, Map<string, string>>();

  // 解析 CSS 规则，提取每个 class 的 stroke/fill 值
  // 规则格式：#mermaid-xxx .className { stroke: color; fill: color; ... }
  const ruleRegex = /\.([a-zA-Z0-9_-]+)\s*\{([^}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = ruleRegex.exec(cssText)) !== null) {
    const className = m[1];
    const declarations = m[2];
    const props = new Map<string, string>();

    for (const prop of ['stroke', 'fill'] as const) {
      const propMatch = declarations.match(
        new RegExp(`(?:^|[;{])\\s*${prop}\\s*:\\s*([^;}\\s]+)`)
      );
      if (propMatch && propMatch[1] !== 'none') {
        props.set(prop, propMatch[1]);
      }
    }

    if (props.size > 0 && !propsByClass.has(className)) {
      propsByClass.set(className, props);
    }
  }

  if (propsByClass.size === 0) return svg;

  // 使用 DOMParser 解析 SVG，将 stroke/fill 值写入元素 inline style
  try {
    const parser = new DOMParser();
    const svgDoc = parser.parseFromString(svg, 'image/svg+xml');
    if (svgDoc.querySelector('parsererror')) return svg;

    for (const [className, props] of propsByClass) {
      const elements = svgDoc.querySelectorAll(`.${className}`);
      for (const el of elements) {
        const overrides: string[] = [];
        for (const [prop, value] of props) {
          if (el.getAttribute(prop) === 'none') {
            overrides.push(`${prop}: ${value}`);
          }
        }
        if (overrides.length > 0) {
          const currentStyle = el.getAttribute('style') || '';
          el.setAttribute('style', `${overrides.join('; ')}; ${currentStyle}`);
        }
      }
    }

    return new XMLSerializer().serializeToString(svgDoc.documentElement);
  } catch {
    return svg;
  }
}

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

  const replaceMathAsync = async (text: string, regex: RegExp, display: boolean): Promise<string> => {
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
