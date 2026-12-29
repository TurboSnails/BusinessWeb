// 电脑上内容默认铺开；读者自己收起或打开过的块记在本机，下次照旧。

export const FOLDS_KEY = 'live.folds.v1'
/** 只留最近动过的这么多块，防止越存越大 */
const LIMIT = 200

type Saved = Record<string, 0 | 1>

function read(): Saved {
  try {
    const body: unknown = JSON.parse(localStorage.getItem(FOLDS_KEY) ?? '{}')
    return body && typeof body === 'object' && !Array.isArray(body) ? body as Saved : {}
  } catch {
    return {}
  }
}

/** 读者上次把这一块收起（false）还是打开（true）；没动过返回 null */
export function savedFold(key: string): boolean | null {
  const v = read()[key]
  return v === 1 ? true : v === 0 ? false : null
}

export function saveFold(key: string, open: boolean): void {
  const { [key]: _old, ...rest } = read()
  try {
    localStorage.setItem(FOLDS_KEY, JSON.stringify(Object.fromEntries([...Object.entries(rest), [key, open ? 1 : 0]].slice(-LIMIT))))
  } catch {
    // 存不了就只在这次打开时有效
  }
}

/** 同一个 id 在不同页面是不同的块 */
export const foldKey = (id: string): string => `${typeof location === 'undefined' ? '' : location.pathname}#${id}`
