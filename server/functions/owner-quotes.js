// 固定的公开模拟组合与基准。请求方不能传入代码或上游地址。
const symbols = ['AVGO', 'MRVL', 'CBRS', 'TSM', 'NTRA', 'AXP', 'GOOG', 'MSFT', 'RKLB', 'SLV', 'QQQ', 'SPY']

export function parseQuotes(text, expected = symbols) {
  const prices = {}
  const previousClose = {}
  const times = []
  for (const [, code, row] of text.matchAll(/v_us([A-Z]+)="([^"]+)"/g)) {
    const fields = row.split('~')
    const price = Number(fields[3])
    const stamp = fields[30]
    if (!expected.includes(code) || code in prices || fields[2]?.split('.')[0] !== code ||
        fields[35] !== 'USD' || !Number.isFinite(price) || price <= 0 ||
        !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(stamp)) throw new Error('Invalid ' + code)
    prices[code] = Math.round(price * 100) / 100
    const previous = Number(fields[4])
    if (Number.isFinite(previous) && previous > 0) previousClose[code] = Math.round(previous * 100) / 100
    times.push(stamp)
  }
  times.sort()
  const asOf = times.at(-1)
  const seconds = stamp => Date.parse(stamp.replace(' ', 'T') + 'Z') / 1000
  // 收盘后纳斯达克报价停在 16:00:02，纽交所（TSM、AXP）的收盘集合竞价停在 16:05 后，同批相差约 6 分钟；
  // 15 分钟足以容纳，仍能挡住某只停在更早时刻的报价。
  if (times.length !== expected.length || !(seconds(asOf) - seconds(times[0]) <= 900) ||
      times[0].slice(0, 10) !== asOf.slice(0, 10)) throw new Error('Incomplete quote batch')
  return { asOf, prices, previousClose }
}

export async function loadQuotes() {
  const response = await fetch('https://qt.gtimg.cn/q=' + symbols.map(code => 'us' + code).join(','), {
    signal: AbortSignal.timeout(7000), headers: { Referer: 'https://gu.qq.com/' },
  })
  if (!response.ok) throw new Error('Quote provider unavailable')
  // 行情中的代码、币种、价格与美东时间均为 ASCII。
  return parseQuotes(await response.text())
}

export default async function ownerQuotes(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  if (req.method !== 'GET') return res.status(405).json({ error: '仅支持 GET' })
  try {
    const batch = await loadQuotes()
    res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=45, stale-while-revalidate=60')
    return res.status(200).json(batch)
  } catch {
    return res.status(503).json({ error: '暂未取得完整报价' })
  }
}
