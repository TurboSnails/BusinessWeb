// 保留事件，而非每天把“仍在价格线下”当成新信号。基准变更时从新底稿重新开始。
const validDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().startsWith(d)
const riskHeadline = /\b(bankrupt(?:cy)?|recalls?|investigation|probe|sanctions?|delisting|fraud|clinical hold|export ban|(?:cuts?|lowers?|slashes?|withdraws?) (?:\w+ ){0,2}(guidance|outlook|forecast))\b/i

function marketKey(code, currency) {
  if (currency === 'HKD') return 'HK.' + code.split('.')[0].padStart(5, '0')
  if (currency === 'CNY') return 'CN.' + (/^[56]/.test(code) ? 'SH.' : 'SZ.') + code
  return (currency === 'USD' ? 'US.' : 'JP.') + code
}

export function reportKey(market, code) {
  if (market === 'hk') return 'HK.' + String(code).padStart(5, '0')
  if (market === 'cn') return marketKey(code, 'CNY')
  if (['us','adr','ndx'].includes(market)) return 'US.' + code
}

export function priceBand(value, { bear, base, threshold }) {
  if (value <= bear) return 'bear'
  if (bear / value >= 0.95) return 'fragile'
  if (value >= base) return 'base'
  return value <= threshold ? 'met' : 'between'
}

const labels = {
  bear: '触及或跌破悲观价', fragile: '接近悲观价', base: '达到或超过基准价',
  met: '进入 2∶1 区间', between: '回到 2∶1 线与基准价之间',
}

export function monitor({ day, baseline, records, deadlines, previous, prices, earnings, disclosures, actions, news }) {
  const recent = d => validDay(d) && d <= day && Date.parse(day) - Date.parse(d) <= 90 * 86400000
  const after = d => recent(d) && d >= baseline
  const old = previous?.baseline === baseline ? previous : null
  const alerts = new Map()
  const quotes = {}
  const missing = new Set()
  const add = (item, key) => {
    const id = [baseline, item.topic, item.code, item.kind, key].join(':')
    alerts.set(id, { id, ...item })
  }
  for (const item of old?.alerts ?? []) {
    if (recent(item.day) && !['policy','model','st','deadline','split'].includes(item.rule)) alerts.set(item.id, item)
  }
  let models = 0
  for (const { topic, code, item: { primary: q, others, model, reason, group } } of records) {
    if (!q) continue
    const emit = (kind, rule, date, title, detail, source, key = date) =>
      add({ topic, code, kind, rule, day: date, title, detail, source }, rule + ':' + key)
    const security = marketKey(q.code, q.currency)
    const listings = [security, ...others.map(x => marketKey(x.code, x.currency))]
    if (group === 'unrated') emit('risk', 'policy', baseline, '原评级等待证据', reason, '')
    if (model) {
      models++
      const prior = old?.quotes?.[q.code] ?? { day: q.date, value: q.value, source: q.source }
      const next = prices[q.code]
      const good = next && next.currency === q.currency && Number.isFinite(next.value) && next.value > 0 &&
        validDay(next.day) && next.day >= prior.day && next.day <= day
      if (!good || !recent(next.day) || Date.parse(day) - Date.parse(next.day) > 4 * 86400000) missing.add(q.code)
      const latest = good && next.day > prior.day ? { day: next.day, value: next.value, source: next.source } : prior
      quotes[q.code] = latest
      const split = actions.securities[security]?.s?.find(([d]) => validDay(d) && d > q.date && d <= day)
      if (split) {
        emit('risk', 'split', split[0], '拆并股 · 暂停价格比较', '先统一每股口径，再更新情景价。', 'corporate-actions.json')
        for (const [id, a] of alerts) if (a.topic === topic && a.code === code && a.kind === 'price') alerts.delete(id)
      } else {
        const band = priceBand(latest.value, model)
        const line = q.currency + ' ' + latest.value + ' · 悲观 ' + model.bear + ' / 2∶1 线 ' + Number(model.threshold.toFixed(3)) + ' / 基准 ' + model.base
        if (band === 'bear' || band === 'fragile') {
          const since = old?.alerts.find(a => a.rule === 'model' && a.code === code && a.topic === topic && a.title === labels[band])?.day ?? latest.day
          emit('risk', 'model', since, labels[band], latest.day + ' ' + line + '。盈亏比失去参考价值，先重估下行情景。', q.url)
        } else if (priceBand(prior.value, model) !== band) {
          emit('price', 'cross', latest.day, labels[band],
            prior.day + ' ' + prior.value + ' → ' + line + '。核对盈利假设与最新经营数据。', q.url)
        }
      }
    }
    for (const e of earnings.events) {
      const r = e.result
      if (!listings.includes(reportKey(e.market, e.code)) || !r || !after(e.date) || !after(r.asOf) || r.asOf < e.date ||
          ![r.epsActual, r.revenueActual].some(Number.isFinite)) continue
      const figures = [Number.isFinite(r.epsActual) && '每股收益 ' + r.epsActual,
        Number.isFinite(r.revenueActual) && '营收 ' + r.revenueActual.toLocaleString('en-US')].filter(Boolean)
      const period = e.period || e.periodEnd || e.date
      emit('report', 'actual', e.date, period + ' 财报有实绩',
        e.code + ' · ' + figures.join(' · ') + ' ' + (r.currency ?? '') + '。核对利润质量与原估值。', 'earnings-track.json', period)
    }
    // 财报台账有实绩后，替代同日的披露预警页记录。
    for (const [id, a] of alerts) {
      if (a.rule === 'cn' && a.topic === topic && a.code === code &&
          [...alerts.values()].some(x => x.topic === topic && x.code === code && x.rule === 'actual' && x.day === a.day)) alerts.delete(id)
    }
    for (const e of disclosures.disclosure.items) {
      if (!listings.includes(reportKey('cn', e.code)) || !after(e.notice)) continue
      if (e.kind === 'report' && [e.eps,e.revenue,e.profit].some(Number.isFinite)) {
        if (![...alerts.values()].some(a => a.topic === topic && a.code === code && a.kind === 'report' && a.day === e.notice)) {
          emit('report', 'cn', e.notice, e.period + ' 定期报告', e.code + ' · 核实营收、利润和现金流变化。', 'kpl-disclosure.json')
        }
      } else if (['forecast','express'].includes(e.kind) && (e.yoy <= -30 || /亏|预减/.test(e.type))) {
        emit('risk','warning',e.notice, e.kind === 'forecast' ? '业绩预告预警' : '业绩快报预警',
          e.code + ' · ' + e.period + ' ' + (e.type ?? '') + (Number.isFinite(e.yoy) ? ' · 利润同比 ' + e.yoy + '%' : '') + '。需等正式财报确认。','kpl-disclosure.json')
      }
    }
    const st = disclosures.risk.st.list.find(e => listings.includes(reportKey('cn', e.code)))
    if (st && after(disclosures.risk.date)) emit('risk', 'st', disclosures.risk.date, '交易风险警示', st.name + ' · 核查公告及持续经营风险。', 'kpl-disclosure.json', st.name)
    for (const n of news.items) {
      const d = n.time.slice(0,10)
      if (after(d) && n.tickers.some(t => listings.includes('US.' + t)) && riskHeadline.test(n.title) && /^https:\/\//.test(n.url)) {
        emit('risk', 'news', d, '新闻线索待核实', n.title + ' · ' + n.publisher + '。核实是否涉及该公司。', n.url, n.id)
      }
    }
  }
  for (const { topic, index, date, event } of deadlines) {
    if (recent(date) && Date.parse(date) >= Date.parse(baseline) - 7 * 86400000) {
      add({ topic, code: '', index, kind: 'event', rule: 'deadline', day: date, title: event.what,
        detail: '计划日期已到，结果待确认。' + event.watch, source: '' }, date + ':' + index)
    }
  }
  return { baseline, day, models, missing: [...missing], quotes,
    sources: { earnings: earnings.asOf, disclosures: disclosures.asOf, news: news.asOf, actions: actions.asOf },
    alerts: [...alerts.values()].sort((a,b) => Number(b.kind === 'risk') - Number(a.kind === 'risk') || b.day.localeCompare(a.day) || a.id.localeCompare(b.id)) }
}
