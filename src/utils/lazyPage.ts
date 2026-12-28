import { lazy as reactLazy, type ComponentType, type LazyExoticComponent } from 'react'

// 与 React.lazy 的签名一致：页面的参数各不相同，这里不限定
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyPage = ComponentType<any>
type Load<T> = () => Promise<{ default: T }>
export type LazyPage<T extends AnyPage> = LazyExoticComponent<T> & { preload: () => Promise<unknown> }

let warming = 0
/** 正在提前取别的页面。这时文件读不到不用管，眼前这一页还好好的；真点过去再按「网站更新了」处理 */
export const isWarming = (): boolean => warming > 0

/** 同 React.lazy，多一个 preload：手指或指针碰到链接时先把那一页取回来。读失败不记，下次重新取 */
export function lazy<T extends AnyPage>(load: Load<T>): LazyPage<T> {
  let page: ReturnType<Load<T>> | undefined
  const once: Load<T> = () => (page ??= load().catch(e => { page = undefined; throw e }))
  return Object.assign(reactLazy(once), {
    preload: () => {
      warming += 1
      return once().catch(() => {}).finally(() => { warming -= 1 })
    },
  })
}
