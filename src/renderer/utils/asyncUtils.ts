/**
 * 超时错误：用于区分「渲染超时」与「语法/运行时错误」，
 * 由调用方映射到对应的本地化错误码。
 */
export class TimeoutError extends Error {
  constructor(
    public readonly label: string,
    public readonly ms: number,
  ) {
    super(`${label} timeout after ${ms}ms`);
    this.name = 'TimeoutError';
  }
}

/**
 * 带超时的 Promise 包装器。
 * - 无论成功或失败都会清理定时器，避免定时器悬挂；
 * - Promise.race 已为底层 promise 挂上 rejection 处理器，
 *   因此超时后底层 promise 再失败也不会触发全局 unhandledrejection。
 */
export const withTimeout = <T>(promise: Promise<T>, ms: number, label: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(label, ms)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
};
