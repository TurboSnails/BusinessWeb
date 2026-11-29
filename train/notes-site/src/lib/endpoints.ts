// 【本站改动】朋友原文只有一行固定地址。本站做成可切换的两个数据源：构建时配了 PUBLIC_TRAIN_SYNC_ENDPOINT
// 就默认用我们自己部署的一份（同一份 Worker 源码：notes-site/workers/grid-trading-sync），没配就默认朋友的线上 Worker，
// 且不会向任何占位地址发请求。页头可手动切换，写入 localStorage，刷新后生效；同步密钥两边通用，但数据各存各的库。
export type DataSource = 'ours' | 'friend';

export const FRIEND_ENDPOINT = 'https://grid-trading-sync.danielmoore-b0c.workers.dev';
/** 我们自己的 Worker 地址，构建时由 PUBLIC_TRAIN_SYNC_ENDPOINT 注入；没部署时为空串。 */
export const OUR_ENDPOINT = String(import.meta.env.PUBLIC_TRAIN_SYNC_ENDPOINT ?? '').replace(/\/+$/, '');
export const DATA_SOURCE_KEY = 'train-data-source-v1';

/** 「我们的」还没部署（构建时没配 PUBLIC_TRAIN_SYNC_ENDPOINT）：只能用朋友的。 */
export const OUR_ENDPOINT_MISSING = !OUR_ENDPOINT;

export function currentDataSource(): DataSource {
  if (OUR_ENDPOINT_MISSING) return 'friend';
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(DATA_SOURCE_KEY) === 'friend' ? 'friend' : 'ours';
  } catch {
    return 'ours';
  }
}

export function setDataSource(source: DataSource): void {
  try { localStorage.setItem(DATA_SOURCE_KEY, source); } catch { /* 隐私模式写不进去时保持默认 */ }
}

export const SYNC_ENDPOINT = currentDataSource() === 'friend' ? FRIEND_ENDPOINT : OUR_ENDPOINT;
