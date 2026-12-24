// 网站更新后旧页面读不到文件时，换掉坏缓存并重新打开。实现写在 index.html 里（入口文件自己也可能读坏），这里只负责调用。
declare global {
  interface Window {
    /** 已安排重新打开返回 true；一分钟内试满三次返回 false。manual 表示用户点了按钮，不受次数限制 */
    __reopen?: (failed: string[], manual?: boolean) => boolean
    /** 应用已经启动：再有文件读坏由页面自己提示 */
    __started?: boolean
  }
}

const text = (error: unknown): string => String((error as { message?: string } | null)?.message ?? error)

/** 各浏览器对「页面文件读不到」的说法；Safari 读到网页内容时报 MIME 类型不对 */
export const isChunkLoadError = (error: unknown): boolean =>
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk .* failed|Unable to preload CSS|not a valid JavaScript MIME type/i.test(text(error))

export function reopen(error?: unknown, manual = false): boolean {
  const failed = text(error).match(/(?:https?:\/)?\/[^\s'"]+\.(?:js|css)/g) ?? []
  return window.__reopen?.(failed.map(url => new URL(url, window.location.href).href), manual) ?? false
}
