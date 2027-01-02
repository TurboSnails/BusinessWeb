/** 本机个人数据键清单。token / 缓存不在此表，整库备份只读写这些键。 */

export type PersonalKey = { key: string; label: string }

/** 精确键：个人记录、计划、复盘、估值草稿等。不含凭据与行情缓存。 */
export const PERSONAL_DATA_KEYS: readonly PersonalKey[] = [
  { key: 'rn-candidates', label: '候选池' },
  { key: 'rn-decision-quality-v1', label: '决策质量' },
  { key: 'businessweb:return-attribution:v1', label: '收益账本' },
  { key: 'businessweb:return-attribution:benchmark', label: '收益基准偏好' },
  { key: 'businessweb:return-attribution:snapshots:v1', label: '收益账本月末快照' },
  { key: 'life-weekly-review-v1', label: '周复盘' },
  { key: 'businessweb:investment-plan:v1', label: '投资计划' },
  { key: 'businessweb:investment-plan:sync:v1', label: '投资计划同步元数据' },
  { key: 'businessweb:investment-plan:conflict:v1', label: '投资计划冲突副本' },
  { key: 'businessweb:investment-plan:imports:v1', label: '投资计划导入回执' },
  { key: 'businessweb:investment-plan:theme-caps:v1', label: '主题上限' },
  { key: 'ip-position-sizing-v1', label: '仓位测算' },
  { key: 'start:v1', label: '起步问卷' },
  { key: 'plan2026:fund-total', label: '旧计划资金总额' },
  { key: 'plan2026:fund-split', label: '旧计划资金分配' },
  { key: 'plan2026:fund-cap', label: '旧计划单只上限' },
  { key: 'plan2026:holdings', label: '旧计划持仓' },
  { key: 'plan2026:cashflow', label: '旧计划现金流' },
  { key: 'plan2026:pretrade-log', label: '旧计划交易前记录' },
  { key: 'plan2026:checks', label: '旧计划例行勾选' },
  { key: 'plan2026:review-rows', label: '旧计划年度复盘行' },
  { key: 'plan2026:review-nums', label: '旧计划年度复盘数字' },
  { key: 'plan2026:review-lessons', label: '旧计划年度复盘教训' },
  { key: 'plan2026:review-log', label: '旧计划复盘日志' },
  { key: 'businessweb.dcf.v1', label: 'DCF 记录' },
  { key: 'businessweb.valuation.v1', label: '估值报告' },
  { key: 'businessweb.comprehensive-valuation.v1', label: '综合估值草稿' },
  { key: 'businessweb.grid-trading.v1', label: '网格交易记录' },
  { key: 'businessweb.grid-trading.deleted.v1', label: '网格删除墓碑' },
  { key: 'businessweb.market-cycle.v1', label: '市场周期手记' },
  { key: 'businessweb.etf-review.v1', label: 'ETF 复盘' },
  { key: 'human3.private-draft.v1', label: '人生计划草稿' },
  { key: 'pulse_daily_reviews', label: '每日复盘' },
  { key: 'pulse_review_tombstones', label: '每日复盘墓碑' },
  { key: 'pulse_reviews_backup', label: '每日复盘上一份' },
  { key: 'pulse_important_news', label: '重要消息' },
  { key: 'pulse_news_sources', label: '消息源' },
  { key: 'theme-cards-v1', label: '主题卡片' },
  { key: 'bo-pick-v1', label: '熊市期权选择' },
  { key: 'businessweb.ai-fullstack-progress.v1', label: 'AI 学习进度' },
  { key: 'mp-equity-cap', label: '权益仓位上限' },
  { key: 'rn-candidates-cooling', label: '买入冷静期偏好' },
  { key: 'etf-uptrend-watch', label: 'ETF 趋势自选' },
  { key: 'cbond-guide:settings', label: '转债指南设置' },
  { key: 'businessweb.index-favorites.v1', label: '指数收藏' },
]

/** 动态键前缀：决策台快照、博客草稿、主题监控已读、组合上限。 */
export const PERSONAL_DATA_PREFIXES: readonly { prefix: string; label: string }[] = [
  { prefix: 'businessweb.valuation.report.v2:', label: '估值报告' },
  { prefix: 'businessweb.valuation.review.v1:', label: '估值复查笔记' },
  { prefix: 'businessweb.comprehensive-valuation.v1:', label: '公司估值草稿' },
  { prefix: 'businessweb:decision-desk:v1:', label: '决策台复盘' },
  { prefix: 'blog-draft:', label: '博客草稿' },
  { prefix: 'theme-monitor:reviewed:', label: '主题监控已读' },
  { prefix: 'portfolio-limits-v1:', label: '组合风险上限' },
]

/** 凭据：整库备份绝不导出、恢复时也拒绝写入。 */
export const FORBIDDEN_BACKUP_KEYS: readonly string[] = [
  'rn-candidates-token',
  'pulse_sync_config',
  'pulse_gist_token',
  'pulse_gist_id',
  'askLab.accessToken',
  'blog-edit-token',
  'comments-admin-token',
  'knowledge-cloud-token',
  'businessweb.grid-trading.sync.v1',
]

const EXACT = new Set(PERSONAL_DATA_KEYS.map(item => item.key))
const FORBIDDEN = new Set(FORBIDDEN_BACKUP_KEYS)

export function isForbiddenBackupKey(key: string): boolean {
  return FORBIDDEN.has(key) || /token/i.test(key)
}

export function isPersonalDataKey(key: string): boolean {
  if (isForbiddenBackupKey(key)) return false
  if (EXACT.has(key)) return true
  return PERSONAL_DATA_PREFIXES.some(item => key.startsWith(item.prefix))
}

export function labelForKey(key: string): string {
  const exact = PERSONAL_DATA_KEYS.find(item => item.key === key)
  if (exact) return exact.label
  const prefix = PERSONAL_DATA_PREFIXES.find(item => key.startsWith(item.prefix))
  return prefix ? `${prefix.label} · ${key.slice(prefix.prefix.length)}` : key
}

export function listStorageKeys(storage: Storage): string[] {
  const keys: string[] = []
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (key) keys.push(key)
  }
  return keys
}
