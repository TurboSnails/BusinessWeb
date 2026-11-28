// 【本站改动】朋友原文只有一行固定地址。本站做成可切换的两个数据源，默认用我们自己部署的一份
// （同一份 Worker 源码：notes-site/workers/grid-trading-sync），页头可切到朋友的线上 Worker。
// 切换写入 localStorage，刷新后生效；同步密钥两边通用，但数据各存各的库。
export type DataSource = 'ours' | 'friend';

export const FRIEND_ENDPOINT = 'https://grid-trading-sync.danielmoore-b0c.workers.dev';
/** 我们自己的 Worker 地址，构建时由 PUBLIC_TRAIN_SYNC_ENDPOINT 注入；没部署时为空串。 */
export const OUR_ENDPOINT = String(import.meta.env.PUBLIC_TRAIN_SYNC_ENDPOINT ?? '').replace(/\/+$/, '');
export const DATA_SOURCE_KEY = 'train-data-source-v1';

export function currentDataSource(): DataSource {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(DATA_SOURCE_KEY) === 'friend' ? 'friend' : 'ours';
  } catch {
    return 'ours';
  }
}

export function setDataSource(source: DataSource): void {
  try { localStorage.setItem(DATA_SOURCE_KEY, source); } catch { /* 隐私模式写不进去时保持默认 */ }
}

/** 选「我们的」但还没部署时，请求会落到不存在的地址并按各页原有的失败提示处理。 */
export const OUR_ENDPOINT_MISSING = !OUR_ENDPOINT;

export const SYNC_ENDPOINT = currentDataSource() === 'friend' ? FRIEND_ENDPOINT : (OUR_ENDPOINT || 'https://train-sync.invalid');
