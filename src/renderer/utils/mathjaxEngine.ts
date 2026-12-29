/**
 * MathJax 4.1.3 离线定制引擎（Custom MathJax Build / 直接 ES 模块导入）。
 *
 * 设计约束：
 * - 不引入 loader / startup / autoload / require / ui / a11y，产物零 CDN 引用；
 * - 14 个 TeX 扩展与 4 个字体扩展在构建期静态打包，运行时零动态组件加载；
 * - 唯一运行时动态资源为本地字体字符分片，经白名单约束的 mathjax.asyncLoad 加载；
 * - 仅通过 convertPromise 处理动态字体 retry，输出自包含 SVG（fontCache: 'local'）。
 */
import { mathjax } from '@mathjax/src/js/mathjax.js';
import { browserAdaptor } from '@mathjax/src/js/adaptors/browserAdaptor.js';
import { RegisterHTMLHandler } from '@mathjax/src/js/handlers/html.js';
import { TeX } from '@mathjax/src/js/input/tex.js';
import { SVG } from '@mathjax/src/js/output/svg.js';

// TeX 扩展白名单：核心 8 包 + 技术文档常用 6 包（A+B）
import '@mathjax/src/js/input/tex/base/BaseConfiguration.js';
import '@mathjax/src/js/input/tex/ams/AmsConfiguration.js';
import '@mathjax/src/js/input/tex/newcommand/NewcommandConfiguration.js';
import '@mathjax/src/js/input/tex/noundefined/NoUndefinedConfiguration.js';
import '@mathjax/src/js/input/tex/configmacros/ConfigMacrosConfiguration.js';
import '@mathjax/src/js/input/tex/textmacros/TextMacrosConfiguration.js';
import '@mathjax/src/js/input/tex/tagformat/TagFormatConfiguration.js';
import '@mathjax/src/js/input/tex/mathtools/MathtoolsConfiguration.js';
import '@mathjax/src/js/input/tex/units/UnitsConfiguration.js';
import '@mathjax/src/js/input/tex/mhchem/MhchemConfiguration.js';
import '@mathjax/src/js/input/tex/dsfont/DsfontConfiguration.js';
import '@mathjax/src/js/input/tex/bbm/BbmConfiguration.js';
import '@mathjax/src/js/input/tex/bboldx/BboldxConfiguration.js';
import '@mathjax/src/js/input/tex/begingroup/BegingroupConfiguration.js';

import { MathJaxNewcmFont } from '@mathjax/mathjax-newcm-font/js/svg.js';
import { MathJaxBbmFontExtension } from '@mathjax/mathjax-bbm-font-extension/js/svg.js';
import { MathJaxBboldxFontExtension } from '@mathjax/mathjax-bboldx-font-extension/js/svg.js';
import { MathJaxDsfontFontExtension } from '@mathjax/mathjax-dsfont-font-extension/js/svg.js';
import { MathJaxMhchemFontExtension } from '@mathjax/mathjax-mhchem-font-extension/js/svg.js';

import { withTimeout } from './asyncUtils';
import { logger } from './logger';

const FONT_DYNAMIC_PREFIX = './vendor/mathjax-newcm-font/svg/dynamic';
const LOCAL_DYNAMIC_FILE =
  /^\.\/vendor\/(?:mathjax-newcm-font|mathjax-(?:mhchem|dsfont|bbm|bboldx)-font-extension)\/svg\/dynamic\/[A-Za-z0-9_-]+\.js$/;

const DYNAMIC_LOAD_TIMEOUT = 10000;
const MATHJAX_RENDER_TIMEOUT = 8000;
const MAX_CACHE_SIZE = 256;
const MAX_CONCURRENT_CONVERSIONS = 4;

// 字体扩展必须显式给出本地 prefix，否则默认前缀形如 [xxx-extension]/svg/dynamic，
// 在 custom build（无 loader）下无法解析并可能回退 CDN。
MathJaxNewcmFont.addExtension(
  MathJaxMhchemFontExtension,
  './vendor/mathjax-mhchem-font-extension/svg/dynamic',
);
MathJaxNewcmFont.addExtension(
  MathJaxDsfontFontExtension,
  './vendor/mathjax-dsfont-font-extension/svg/dynamic',
);
MathJaxNewcmFont.addExtension(
  MathJaxBbmFontExtension,
  './vendor/mathjax-bbm-font-extension/svg/dynamic',
);
MathJaxNewcmFont.addExtension(
  MathJaxBboldxFontExtension,
  './vendor/mathjax-bboldx-font-extension/svg/dynamic',
);

const loadingFiles = new Map<string, Promise<void>>();

/**
 * 仅允许加载本地白名单内的字体分片；任何非本地 URL 直接拒绝。
 * 动态分片是普通 JS 脚本，通过 <script> 加载（避免 file:// 下 import() 的 CORS 限制），
 * 执行后由 MathJax 的 dynamicSetup 注册字符数据，promise resolve 后即可继续排版。
 */
const loadLocalDynamicFile = (file: string): Promise<void> => {
  if (!LOCAL_DYNAMIC_FILE.test(file)) {
    logger.error('[MathJax] Blocked non-local dynamic file:', file);
    return Promise.reject(new Error(`[MathJax] Blocked non-local dynamic file: ${file}`));
  }

  const pending = loadingFiles.get(file);
  if (pending) return pending;

  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    const timer = setTimeout(() => {
      script.remove();
      loadingFiles.delete(file);
      reject(new Error(`[MathJax] Dynamic font load timeout: ${file}`));
    }, DYNAMIC_LOAD_TIMEOUT);

    script.src = file;
    script.async = true;
    script.addEventListener('load', () => {
      clearTimeout(timer);
      resolve();
    });
    script.addEventListener('error', () => {
      clearTimeout(timer);
      script.remove();
      loadingFiles.delete(file);
      reject(new Error(`[MathJax] Failed to load dynamic font: ${file}`));
    });
    document.head.appendChild(script);
  });

  loadingFiles.set(file, promise);
  return promise;
};

// FontData.ts 通过 util/AsyncLoad.ts 调用 mathjax.asyncLoad。
// mathjax.asyncLoad 非公开类型字段，此处做类型收窄后注入离线加载器。
(mathjax as unknown as { asyncLoad: (file: string) => Promise<void> }).asyncLoad =
  loadLocalDynamicFile;

const adaptor = browserAdaptor();
RegisterHTMLHandler(adaptor);

const tex = new TeX({
  packages: [
    'base',
    'ams',
    'newcommand',
    'noundefined',
    'configmacros',
    'textmacros',
    'tagformat',
    'mathtools',
    'units',
    'mhchem',
    'dsfont',
    'bbm',
    'bboldx',
    'begingroup',
  ],
  tagAlign: 'center',
});

const svg = new SVG({
  fontData: MathJaxNewcmFont,
  dynamicPrefix: FONT_DYNAMIC_PREFIX,
  fontCache: 'local',
  displayOverflow: 'linebreak',
  linebreaks: {
    inline: false,
    width: '100%',
    lineleading: 0.2,
  },
});

const html = mathjax.document('', { InputJax: tex, OutputJax: svg });

const cache = new Map<string, string>();
let activeConversions = 0;
const waitQueue: Array<() => void> = [];

const acquire = async (): Promise<void> => {
  if (activeConversions < MAX_CONCURRENT_CONVERSIONS) {
    activeConversions++;
    return;
  }
  await new Promise<void>((resolve) => waitQueue.push(resolve));
  activeConversions++;
};

const release = (): void => {
  activeConversions--;
  waitQueue.shift()?.();
};

export interface ConvertMathOptions {
  display: boolean;
  /** 版心宽度（px），用于 display 公式按实际纸张宽度断行 */
  containerWidth: number;
}

/** 按版心宽度与显示模式将 TeX 转换为自包含 SVG 字符串 */
export const convertMath = async (
  math: string,
  { display, containerWidth }: ConvertMathOptions,
): Promise<string> => {
  const key = `${display ? '1' : '0'}|${containerWidth}|${math}`;
  const cached = cache.get(key);
  if (cached !== undefined) {
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }

  await acquire();
  try {
    const node = await withTimeout(
      html.convertPromise(math, { format: 'TeX', display, containerWidth }),
      MATHJAX_RENDER_TIMEOUT,
      'MathJax convert',
    );
    // direct build 中 MathDocument 返回泛型节点；实际由 browserAdaptor 序列化为 DOM outerHTML。
    const output = adaptor.outerHTML(node as never);
    if (!output) {
      throw new Error('[MathJax] Empty SVG output');
    }
    cache.set(key, output);
    if (cache.size > MAX_CACHE_SIZE) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    return output;
  } finally {
    release();
  }
};

export const clearMathCache = (): void => {
  cache.clear();
};

export const isMathJaxEngineReady = (): boolean => true;
