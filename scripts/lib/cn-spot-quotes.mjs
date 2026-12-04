import { toTencentSymbol } from './security-id.mjs'

export const SINA_MARKET = 'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.'
export const TENCENT_QUOTES = 'https://qt.gtimg.cn/'
const sinaHeaders = { referer: 'https://finance.sina.com.cn/' }
const validStock = r => /^\d{6}$/.test(r?.code) && /^(sh|sz|bj)\d{6}$/.test(r?.symbol) && r.symbol.slice(2) === r.code && typeof r.name === 'string' && r.name.trim()
const num = x => (x === null || x === undefined || String(x).trim() === '' || !Number.isFinite(Number(x)) ? null : Number(x))

async function pages(count, concurrency, read) {
  const out = Array(count)
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(count, concurrency) }, async () => {
    while (cursor < count) {
      const p = cursor++
      out[p] = await read(p)
    }
  }))
  return out
}

/** symbol 区分沪深京；trade 是现价（元），changepercent 是涨跌幅（%），amount 是成交额（元）。 */
export async function loadSinaMarket(get, { node = 'hs_a', min = 4000 } = {}) {
  const count = async () => Number(String(await get(`${SINA_MARKET}getHQNodeStockCount?node=${node}`, { kind: 'text', headers: sinaHeaders })).trim().replace(/^"(\d+)"$/, '$1'))
  const total = await count()
  if (!Number.isInteger(total) || total < min || total > 9000) throw new Error(`新浪 ${node} 总数异常：${total}`)
  const rows = (await pages(Math.ceil(total / 100), 6, async p => {
    const query = new URLSearchParams({ node, sort: 'symbol', asc: '1', num: '100', page: String(p + 1) })
    const body = await get(`${SINA_MARKET}getHQNodeData?${query}`, { headers: sinaHeaders })
    if (!Array.isArray(body) || body.length !== Math.min(100, total - p * 100) || !body.every(validStock)) throw new Error(`新浪 ${node} 第 ${p + 1} 页不完整`)
    return body.map(r => ({ ...r, market: r.symbol.startsWith('sh') ? 1 : 0 }))
  })).flat()
  if (new Set(rows.map(r => r.code)).size !== total || await count() !== total) throw new Error(`新浪 ${node} 总数变化或证券重复`)
  return rows
}

/** 新浪板块代码与东财不同。成分股行情按代码关联，涨幅取有成交成分的等权均值。 */
export async function loadSinaBoards(get, market, kinds) {
  const tree = await get(`${SINA_MARKET}getHQNodes`, { headers: sinaHeaders })
  const groups = tree?.[1]?.find?.(r => r[0] === 'A股')?.[1]
  if (!Array.isArray(groups)) throw new Error('新浪板块目录无效')
  const nodes = Object.entries(kinds).flatMap(([kind, label]) => {
    const list = groups.find(r => r[0] === label)?.[1]
    if (!Array.isArray(list) || !list.length) throw new Error(`新浪${label}目录不可用`)
    return list.map(([name, , code]) => {
      if (typeof name !== 'string' || !/^[a-z][\w-]+$/i.test(code ?? '')) throw new Error(`新浪${label}板块目录格式异常`)
      return { kind, code, name }
    })
  })
  const out = Object.fromEntries(Object.keys(kinds).map(k => [k, []]))
  const boards = await pages(nodes.length, 8, async i => {
    const { kind, code, name } = nodes[i]
    const query = new URLSearchParams({ node: code, num: '3000', sort: 'symbol', asc: '1', _s_r_a: 'setlen' })
    const rows = await get(`${SINA_MARKET}getHQNodeDataSimple?${query}`, { headers: sinaHeaders })
    if (!Array.isArray(rows) || rows.length >= 3000 || !rows.every(validStock)) throw new Error(`新浪板块成分不完整：${name}`)
    const codes = [...new Set(rows.map(r => r.code))]
    if (codes.length !== rows.length) throw new Error(`新浪板块成分重复：${name}`)
    const matched = codes.map(c => market.get(c)).filter(Boolean)
    const active = matched.length >= codes.length * 0.9
      ? matched.filter(r => num(r.amount) > 0 && num(r.changepercent) !== null)
      : []
    const change = active.reduce((sum, r) => sum + Number(r.changepercent), 0)
    const leader = active.reduce((best, r) => !best || Number(r.changepercent) > Number(best.changepercent) ? r : best, null)
    return { kind, code, name, codes, members: codes.length,
      pct: active.length ? Math.round(change / active.length * 100) / 100 : null,
      amount: active.length ? Math.round(active.reduce((sum, r) => sum + Number(r.amount), 0) / 1e7) / 10 : null,
      up: active.length ? active.filter(r => Number(r.changepercent) > 0).length : null,
      down: active.length ? active.filter(r => Number(r.changepercent) < 0).length : null,
      leader: leader ? { code: leader.code, name: leader.name, pct: Number(leader.changepercent) } : null,
      mainNet: null, mainNetPct: null }
  })
  for (const { kind, ...row } of boards) out[kind].push(row)
  return out
}

/** 腾讯字段 3 现价（元）、30 北京日期时间、32 涨跌幅（%）。单股无有效盘后行情时不填值。 */
export async function loadTencentQuotes(codes, date, get) {
  const out = new Map()
  const symbols = [...new Set(codes)].map(code => toTencentSymbol({ market: 'cn', code })).filter(Boolean)
  const requested = new Set(symbols)
  for (let i = 0; i < symbols.length; i += 80) {
    const body = await get(`${TENCENT_QUOTES}q=${symbols.slice(i, i + 80).join(',')}`, { kind: 'gbk', headers: { referer: 'https://gu.qq.com/' } })
    for (const [, symbol, value] of body.matchAll(/\bv_((?:sh|sz|bj)\d{6})="([^"\r\n]*)"/g)) {
      const fields = value.split('~')
      const [, name, code, price] = fields
      const stamp = fields[30] ?? ''
      if (!requested.has(symbol) || symbol.slice(2) !== code || !/^\d{14}$/.test(stamp) || !stamp.startsWith(date.replaceAll('-', '')) || stamp.slice(8) < '150000') continue
      out.set(code, { name: name?.trim() || null, price: num(price), pct: num(fields[32]) })
    }
  }
  return out
}
