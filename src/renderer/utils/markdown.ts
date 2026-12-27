import hljs from 'highlight.js';
import MarkdownIt from 'markdown-it';
import mdFootnote from 'markdown-it-footnote';
import mdGithubAlerts from 'markdown-it-github-alerts';
import mdIns from 'markdown-it-ins';
import mdMark from 'markdown-it-mark';
import mdSub from 'markdown-it-sub';
import mdSup from 'markdown-it-sup';
import mdTaskLists from 'markdown-it-task-lists';
import tocDoneRight from 'markdown-it-toc-done-right';
import { mermaidPlugin } from './mermaidPlugin';

export interface MarkdownItOptions {
  codeHighlight: boolean;
  showLineNumbers: boolean;
  taskLists: boolean;
  footnotes: boolean;
  mermaid: boolean;
  mathJax: boolean;
  mark: boolean;
  ins: boolean;
  sub: boolean;
  sup: boolean;
  githubAlerts: boolean;
  toc: boolean;
  tocDepth: number;
}

/**
 * MarkdownIt 实例类型。
 * markdown-it v15 起自带类型声明，其默认导出的 MarkdownIt 只是一个构造函数值，
 * 不能直接当作类型使用（否则报 "refers to a value, but is being used as a type"），
 * 因此这里用 InstanceType 从该构造函数值推导出实例类型，供本文件与插件复用。
 */
export type MarkdownItInstance = InstanceType<typeof MarkdownIt>;

// TODO: [P2-问题5] 缓存无清理机制，可能导致内存泄漏
// 如果用户频繁切换扩展设置，会产生大量缓存实例
// 建议：限制缓存大小或使用 LRU 策略
const mdCache = new Map<string, MarkdownItInstance>();

/**
 * 根据选项生成唯一的缓存键
 */
const getCacheKey = (options: MarkdownItOptions): string => {
  return JSON.stringify(options);
};

export const createMarkdownIt = (options: MarkdownItOptions): MarkdownItInstance => {
  const cacheKey = getCacheKey(options);
  if (mdCache.has(cacheKey)) {
    return mdCache.get(cacheKey)!;
  }

  const md = new MarkdownIt({
    html: true,
    breaks: true,
    linkify: true,
    typographer: true,
    highlight: function (str: string, lang: string): string {
      // 如果启用代码高亮
      if (options.codeHighlight && lang && hljs.getLanguage(lang)) {
        try {
          // 得到经过highlight.js之后的html代码
          const preCode: string = hljs.highlight(str, { language: lang }).value;

          // 以换行进行分割
          const lines: string[] = preCode.split(/\n/).slice(0, -1);

          // 如果启用行号（包括单行）
          if (options.showLineNumbers && lines.length > 0) {
            // 添加自定义行号
            let html: string = lines
              .map((item: string, index: number) => {
                return (
                  '<li><span class="line-num" data-line="' +
                  (index + 1) +
                  '"></span>' +
                  (item || ' ') +
                  '</li>'
                );
              })
              .join('');
            html = '<ol class="code-lines">' + html + '</ol>';
            return '<pre class="hljs"><code>' + html + '</code></pre>';
          } else {
            // 不显示行号，返回普通高亮代码
            let html: string = '<pre class="hljs"><code>' + preCode + '</code></pre>';
            // 添加代码语言标签
            if (lang) {
              html = html.replace('</code>', '</code><b class="lang-name">' + lang + '</b>');
            }
            return html;
          }
        } catch {
          /* 高亮失败时回退到转义输出 */
        }
      }

      // 未启用代码高亮或未指定语言，转义后返回
      const preCode: string = md.utils.escapeHtml(str);
      const lines: string[] = preCode.split(/\n/).slice(0, -1);

      // 如果启用行号（包括单行）
      if (options.showLineNumbers && lines.length > 0) {
        let html: string = lines
          .map((item: string, index: number) => {
            return (
              '<li><span class="line-num" data-line="' +
              (index + 1) +
              '"></span>' +
              (item || ' ') +
              '</li>'
            );
          })
          .join('');
        html = '<ol class="code-lines">' + html + '</ol>';
        return '<pre class="hljs"><code>' + html + '</code></pre>';
      }

      // 不显示行号，返回普通代码
      let html: string = '<pre class="hljs"><code>' + preCode + '</code></pre>';
      // 添加代码语言标签（如果有语言标识）
      if (lang) {
        html = html.replace('</code>', '</code><b class="lang-name">' + lang + '</b>');
      }
      return html;
    },
  });

  if (options.taskLists) {
    md.use(mdTaskLists);
  }

  if (options.footnotes) {
    md.use(mdFootnote);
  }

  if (options.mark) {
    md.use(mdMark);
  }

  if (options.ins) {
    md.use(mdIns);
  }

  if (options.sub) {
    md.use(mdSub);
  }

  if (options.sup) {
    md.use(mdSup);
  }

  if (options.githubAlerts) {
    // 使用 GitHub Alerts 插件
    md.use(mdGithubAlerts);
  }

  if (options.mermaid) {
    // 使用自定义 Mermaid 插件
    md.use(mermaidPlugin);
  }

  if (options.toc) {
    // 目录（TOC）：采用 Typora 风格的 [TOC] 占位语法（通过 placeholder 选项限定为 [TOC]）。
    // markdown-it-toc-done-right 为自包含 ESM，不深层导入 markdown-it/lib/*，与 v15 兼容；
    // 也不依赖 markdown-it-anchor。仅当文档出现 [TOC] 时生成目录；标题 id 与链接 href
    // 的中文一致性由 htmlGenerator 的 enrichToc 在渲染后统一校正。
    md.use(tocDoneRight, {
      placeholder: '\\[TOC\\]',
      level: Array.from({ length: options.tocDepth }, (_, i) => i + 1),
      containerClass: 'aimtp-toc',
      listType: 'ul',
      // 仅作为兜底；真实 id/href 由 enrichToc 重写，避免 encodeURIComponent 对中文的转写。
      slugify: (str: string) =>
        (str || '')
          .trim()
          .toLowerCase()
          .replace(/\s+/g, '-')
          .replace(/[^\w一-龥-]/g, ''),
    });
  }

  // 存入缓存
  mdCache.set(cacheKey, md);

  return md;
};
