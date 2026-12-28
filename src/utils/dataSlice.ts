// 先读构建时切出的小文件（vite-plugins/publicSlices.mjs），没有这个文件或内容不对再读完整文件。
// 切片只删页面用不到的部分，算出来的结果与完整文件一致。
import { isAbortError, loadDataJson, type LoadDataJsonOptions } from './dataJson'

/** 断网或超时：完整文件一样读不到，直接按读取失败处理，不让用户多等一轮 */
export const isOfflineError = (error: unknown): boolean =>
  error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError')

/** accept 认不出切片内容时（比如服务器拿别的东西顶替了缺失的文件）读完整文件 */
export async function loadDataSlice<T = unknown>(
  slice: string, full: string, accept: (body: Record<string, unknown>) => boolean, options: LoadDataJsonOptions = {},
): Promise<T> {
  try {
    const body = await loadDataJson<unknown>(slice, options)
    if (body && typeof body === 'object' && accept(body as Record<string, unknown>)) return body as T
  } catch (error) {
    if (isAbortError(error) || isOfflineError(error) || options.signal?.aborted) throw error
  }
  return loadDataJson<T>(full, options)
}
