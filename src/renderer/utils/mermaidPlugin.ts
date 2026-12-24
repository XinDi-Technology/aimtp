/**
 * Mermaid 13 集成（标准包，无可选插件）
 *
 * 链路：
 * 1. markdown-it 插件将 ```mermaid 代码块转为 <pre class="mermaid" id="...">（不加载 mermaid）；
 * 2. htmlGenerator 的 preRenderMermaid 以 DOM 方式取出源码，按需动态 import mermaid；
 * 3. 首次渲染前一次性 initialize()，配置随后被 v13 冻结；
 * 4. mermaid.render(id, code) 返回 { svg, warnings }，由 htmlGenerator 替换 <pre> 节点。
 *
 * 官方文档：https://mermaid.js.org/config/migration
 */

import type { InitializeConfig, Mermaid, RenderResult } from 'mermaid';
import { withTimeout } from './asyncUtils';
import { escapeHtml } from './htmlUtils';
import { logger } from './logger';
// 仅类型导入，编译后会被擦除，不会与 markdown.ts 形成运行时循环依赖
import type { MarkdownItInstance } from './markdown';

// ============================================================================
// 超时与配置（v13 在 initialize() 后冻结配置）
// ============================================================================

const MERMAID_LOAD_TIMEOUT = 15000;
const MERMAID_RENDER_TIMEOUT = 8000;

/** v13 原生配置：新外观、静态色值、严格安全级别、默认 maxEdges=5000 */
const MERMAID_CONFIG: InitializeConfig = {
  startOnLoad: false,
  theme: 'default',
  securityLevel: 'strict',
  limits: {
    maxSourceLength: 50000,
  },
  fontFamily: '"GWM Sans UI", "JetBrains Mono", Arimo, Arial, sans-serif',
  output: {
    cssVariables: false,
  },
  flowchart: {
    curve: 'rounded',
    padding: 15,
    useMaxWidth: true,
  },
};

// ============================================================================
// 懒加载与幂等初始化
// ============================================================================

type MermaidModule = typeof import('mermaid');

let mermaidModulePromise: Promise<MermaidModule> | null = null;
let initPromise: Promise<Mermaid> | null = null;

const loadMermaid = (): Promise<Mermaid> =>
  withTimeout(
    (mermaidModulePromise ??= import('mermaid')).then((mod) => mod.default),
    MERMAID_LOAD_TIMEOUT,
    'Mermaid load',
  );

const ensureMermaid = async (): Promise<Mermaid> => {
  if (!initPromise) {
    initPromise = (async () => {
      const mermaid = await loadMermaid();
      mermaid.initialize(MERMAID_CONFIG);
      logger.log('[Mermaid] Initialized with v13 config:', MERMAID_CONFIG);
      return mermaid;
    })();
  }

  try {
    return await initPromise;
  } catch (error) {
    // 初始化失败时清除缓存，允许下次渲染重试
    initPromise = null;
    mermaidModulePromise = null;
    throw error;
  }
};

/**
 * 渲染单个 Mermaid 图表，返回 v13 的 RenderResult（包含 warnings）。
 * 单图超时由 withTimeout 控制，超时后底层 promise 的迟到 rejection 不会触发全局错误页。
 */
export const renderMermaidToSvg = async (
  code: string,
  id: string,
  timeoutMs: number = MERMAID_RENDER_TIMEOUT,
): Promise<RenderResult> => {
  const mermaid = await ensureMermaid();
  const result = await withTimeout(
    mermaid.render(id, code),
    timeoutMs,
    `Mermaid render ${id}`,
  );

  for (const warning of result.warnings) {
    logger.warn(`[Mermaid] warning for ${id}:`, warning);
  }

  return result;
};

// ============================================================================
// Markdown-it 插件
// ============================================================================

/** 唯一 ID 计数器，用于生成 <pre class="mermaid"> 的 id */
let mermaidIdCounter = 0;

const generateMermaidId = (): string => `mermaid-${++mermaidIdCounter}-${Date.now()}`;

const MERMAID_TYPE_ALIASES: Record<string, string | null> = {
  sequence: 'sequenceDiagram',
  flowchart: null,
  flow: null,
  graph: null,
  class: 'classDiagram',
  state: 'stateDiagram-v2',
  statediagram: 'stateDiagram-v2',
  er: 'erDiagram',
  erdiagram: 'erDiagram',
  journey: 'journey',
  userjourney: 'journey',
  requirement: 'requirementDiagram',
  requirementdiagram: 'requirementDiagram',
  req: 'requirementDiagram',
  zenuml: null,
  sankey: null,
  xychart: null,
  xy: null,
  block: null,
  packet: null,
};

const MERMAID_TYPE_RE = /^(sequenceDiagram|classDiagram|stateDiagram-v2|stateDiagram|erDiagram|gantt|pie|journey|gitgraph|mindmap|timeline|quadrantChart|requirementDiagram|zenuml|sankey|xyChart|xychart|block|packet|C4Context|C4Container|C4Component|C4Deployment|flowchart|graph)\b/i;

const normalizeMermaidCode = (info: string, content: string): string => {
  const lowerInfo = info.toLowerCase();
  if (lowerInfo === 'mermaid') return content;
  const typeDecl = MERMAID_TYPE_ALIASES[lowerInfo];
  if (typeDecl && !MERMAID_TYPE_RE.test(content)) {
    return `${typeDecl}\n${content}`;
  }
  return content;
};

/**
 * 将 mermaid 围栏代码块转为 <pre class="mermaid">，
 * 实际 SVG 渲染由 htmlGenerator.preRenderMermaid 在 DOM 阶段完成。
 */
export const mermaidPlugin = (md: MarkdownItInstance): void => {
  const defaultFenceRender = md.renderer.rules.fence;

  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const info = token.info.trim().toLowerCase();
    const content = token.content.trim();

    if (info === 'mermaid' || info in MERMAID_TYPE_ALIASES) {
      const chartId = generateMermaidId();
      const normalized = normalizeMermaidCode(info, content);
      return `<pre class="mermaid" id="${chartId}">${escapeHtml(normalized)}</pre>`;
    }

    return defaultFenceRender
      ? defaultFenceRender(tokens, idx, options, env, self)
      : self.renderToken(tokens, idx, options);
  };
};
