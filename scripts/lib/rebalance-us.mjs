// E2 输入审查。保留记录日和派付日，不从任一日期推算交易资金何时可用。
export const SIGNAL_FROM = '2004-12-01'
const dateOk = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d

// 从 E2 研究优先级文档记录的来源保留相互冲突的日期。
const SPY_CONFLICT = {
  exOn: '2006-06-16',
  issuer: {
    source: 'https://www.ssga.com/library-content/products/fund-data/etfs/us/spdr-etf-historical-distributions.xlsx',
    recordOn: '2006-06-20',
    payOn: '2006-06-16',
  },
  comparison: {
    source: 'https://stockscan.io/stocks/SPY/dividend-history',
    payOn: '2006-07-31',
  },
}

export function spyPaymentConflicts(archivedPayDates, sessions) {
  const { exOn, issuer, comparison } = SPY_CONFLICT
  if (!sessions.includes(exOn)) return []
  if (archivedPayDates[exOn] !== issuer.payOn) throw new Error('SPY 存档派付日与已核对的发行人日期不符 ' + exOn)
  return [{
    exOn,
    status: 'unresolved',
    reasons: ['issuer-pay-before-record', 'sources-disagree-on-pay-date'],
    observations: [{ ...issuer }, { ...comparison }],
    resolvedPayOn: null,
    cashAvailableAt: null,
  }]
}

export function verifyQuotes(ticker, data, sessions) {
  if (data.unit !== 'USD' || data.zone !== 'America/New_York') throw new Error(ticker + ' 币种或时区错误')
  if (data.events?.splits?.length || data.events?.capitalGains?.length)
    throw new Error(ticker + ' 存在尚未核对的拆分或资本利得')
  const dates = new Set(sessions)
  for (const d of sessions) {
    const row = data.rows[d]
    if (!Array.isArray(row) || row.length < 5 || row.slice(0, 5).some(v => !Number.isFinite(v) || v <= 0))
      throw new Error(ticker + ' 行情不完整 ' + d)
    const [open, close, high, low] = row
    if (low > Math.min(open, close) || high < Math.max(open, close))
      throw new Error(ticker + ' 开收盘价超出高低价区间 ' + d)
  }
  for (const [d, row] of Object.entries(data.rows)) {
    if (d >= sessions[0] && d <= sessions.at(-1) && row[4] && !dates.has(d))
      throw new Error(ticker + ' 非交易日有成交量 ' + d)
  }
}

export function verifyPayments(ticker, cash, events, sessions) {
  const dates = new Set(sessions)
  const inWindow = d => d >= sessions[0] && d <= sessions.at(-1)
  const remaining = new Set(Object.keys(cash).filter(inWindow))
  const count = remaining.size
  if (!count) throw new Error(ticker + ' 无分红记录')
  const sameDay = [], nonSession = [], afterWindow = []
  for (const [ex, record, pay, amount] of events) {
    if (!dateOk(ex)) throw new Error(ticker + ' 除息日无效')
    if (!inWindow(ex)) continue
    if (!dates.has(ex) || !remaining.delete(ex)) throw new Error(ticker + ' 多余或重复除息日 ' + ex)
    if (!Number.isFinite(cash[ex]) || cash[ex] <= 0 || (ticker === 'IEF' && amount !== cash[ex]))
      throw new Error(ticker + ' 派息金额不符 ' + ex)
    if (!dateOk(pay) || pay < ex ||
        ((ticker === 'IEF' || record != null) && (!dateOk(record) || record < ex || record > pay)))
      throw new Error(ticker + ' 派付日期顺序异常 ' + ex)
    if (pay === ex) sameDay.push(ex)
    if (pay > sessions.at(-1)) afterWindow.push(pay)
    else if (!dates.has(pay)) nonSession.push(pay)
  }
  if (remaining.size) throw new Error(ticker + ' 缺少派付日 ' + [...remaining][0])
  return { count, sameDay, nonSession, afterWindow, cashAvailableAt: null }
}
