// 「估值模型」「研究笔记」两页只有主人或本机开发用得上：普通访客点进去是死路，按钮不给他们看。
import { editTokenKey } from '../../features/company-notes/api'
import { bridgeRemembered } from '../../services/localBridge'

function has(store: () => Storage, key: string): boolean {
  try { return !!store().getItem(key) } catch { return false }
}

/** 本机开发，或这台设备填过主人口令 */
export function isOwnerHere(): boolean {
  return ['localhost', '127.0.0.1'].includes(window.location.hostname)
    || has(() => localStorage, 'blog-owner-device')
    || [editTokenKey, 'blog-edit-token', 'comments-admin-token'].some(key => has(() => sessionStorage, key))
}

/** 估值模型页要靠本机服务：连上过服务的浏览器也算 */
export const canUseValuationPage = (): boolean => isOwnerHere() || bridgeRemembered()
