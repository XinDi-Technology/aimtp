/**
 * MathJax 渲染适配层：保留既有对外接口，实际渲染由 mathjaxEngine 承担。
 * 引擎通过构建期静态打包完成初始化，不再有运行时脚本注入、全量字体预载或三级回退链。
 */
import { convertMath } from './mathjaxEngine';
import { logger } from './logger';

const DEFAULT_CONTAINER_WIDTH = 640;

export const renderMathInlineAsync = async (
  math: string,
  containerWidth = DEFAULT_CONTAINER_WIDTH,
): Promise<string> => {
  try {
    return await convertMath(math, { display: false, containerWidth });
  } catch (error) {
    logger.error('[MathJax] Inline render error:', error);
    return `\\(${math}\\)`;
  }
};

export const renderMathDisplayAsync = async (
  math: string,
  containerWidth = DEFAULT_CONTAINER_WIDTH,
): Promise<string> => {
  try {
    const html = await convertMath(math, { display: true, containerWidth });
    return `<div class="math-display">${html}</div>`;
  } catch (error) {
    logger.error('[MathJax] Display render error:', error);
    return `<div class="math-display">\\[${math}\\]</div>`;
  }
};

export const isMathJaxReady = (): boolean => true;

export const initializeMathJax = async (): Promise<void> => {
  // 引擎在模块导入时已完成静态初始化，此处保留接口以兼容既有调用方。
};
