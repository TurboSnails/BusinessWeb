import type { NavigateFunction } from 'react-router-dom'
import { isAbsoluteUrl, isNotesPath, isStaticToolPath, withBase } from '../../data/notesLinks'

/** 不属于前端路由、必须整页加载的地址：静态工具页、notes 站点、外链，或索引标了 f */
export const needsFullLoad = (path: string, full?: boolean): boolean =>
  !!full || isStaticToolPath(path) || isNotesPath(path) || isAbsoluteUrl(path)

/** 打开站内地址：整页加载时补上部署 base（GitHub Pages 是 /BusinessWeb/），其余走 SPA */
export function openSitePath(navigate: NavigateFunction, path: string, full?: boolean): void {
  if (needsFullLoad(path, full)) {
    window.location.assign(isAbsoluteUrl(path) ? path : withBase(path))
    return
  }
  navigate(path)
}
