const availability = status => status === 'ready' || status === 'undated' ? 2 : status === 'partial' ? 1 : 0
const partialSize = (snapshot, id) => id === 'indices' ? snapshot.indices.length : id === 'amountRank' ? snapshot.rankings.amount.length : id === 'turnoverRank' ? snapshot.rankings.turnover.length : 0

// 同交易日保留整份快照及原采集时间，任何已成功的来源都不能因另一来源恢复而被清空。
// 已收盘快照不可被同日的 previous/intraday 覆盖：休市或开盘前的实时接口会把未标注日期的资金流等挂到上一交易日。
export function canReplaceSnapshot(previous, next) {
  if (next.fetchedAt <= previous.fetchedAt) return false
  if (previous.session === 'closed' && next.session !== 'closed') return false
  return previous.sources.every(source => {
    const replacement = next.sources.find(candidate => candidate.id === source.id)
    const before = availability(source.status), after = availability(replacement?.status)
    return after > before || (after === before && (source.status !== 'partial' || partialSize(next, source.id) >= partialSize(previous, source.id)))
  })
}
