import assert from 'node:assert/strict'
import test from 'node:test'
import { ALIASES, HISTORY_LIMIT, mergeSnapshot, parseCdx, parseDramExchange, parseLastUpdate, validateLive } from './memory-prices.mjs'

globalThis.fetch = async () => { throw new Error('Network forbidden in offline tests') }

const row = (name, cells, change) => `<tr><td class="tab_tr_gray2"><a original-title="x" href="/Price/Dram_Spot"><img src="/chip.gif"> ${name} </a></td>${cells.map(value => `<td class="tab_tr_gray">${value}</td>`).join('')}<td class="tab_tr_font9"><img src="/down.gif"><br>${change}</td><td><img onclick="OpenChart('//chart.dramexchange.com/chart.php?class=spot&amp;item=dram&amp;type=475&amp;days=30')"></td></tr>`
const header = range => `<tr><td class="tab_title">Item</td><td class="tab_title">${range} High</td><td class="tab_title">${range} Low</td><td>Session High</td><td>Session Low</td><td>Session Average</td><td>Session Change</td><td>History</td></tr>`
const section = (path, title, updated, rows, range = 'Daily') => `
  <a href="/Price/${path}" rel="nofollow"><font face="Arial">${title}</font><img src="/more2.gif"></a>
  <td class="title_right"><span class="tab_time">Last Update: ${updated} (GMT+8) <a href="/Service/Spot_Price_Notice">&lt;Price Notice&gt;</a></span></td>
  <table><tbody id="tb_X">${header(range)}${rows.join('')}</tbody></table>`

const PAGE = `<html><body>
${section('Dram_Spot', 'DRAM Spot Price', 'Nov.27 2026    18:10', [
    row('DDR5 16Gb (2Gx8) 4800/5600', ['71.45', '45.00', '71.40', '45.00', '60.333'], '-0.71 %'),
    row('DDR4 16Gb (2Gx8) 3200', ['107.00', '42.50', '106.00', '42.50', '76.625'], '-1.13 %'),
    row('DDR4 8Gb (1Gx8) eTT', ['5.60', '5.05', '5.60', '5.05', '5.310'], '0.42 %'),
    row('Broken item', ['-', '-', '-', '-', '-'], '0 %'),
  ])}
${section('Module_Spot', 'Module Spot Price', 'Nov.16 2026    14:40', [row('DDR5 RDIMM 32GB 4800/5600', ['2,000.00', '1,750.00', '2000.00', '1750.00', '1,865.000'], '-4.36 %')], 'Weekly')}
${section('LPDDR_Spot', 'LPDDR Spot Price', 'Nov.16 2026    14:40', [])}
<table><tbody id="tb_LPDDRSpotPrice"><tr><td>LPDDR 3 32Gb</td><td>LPDDR 3 16Gb</td></tr></tbody></table>
${section('Wafer_Spot', 'Wafer Spot Price', 'Nov.16 2026    14:40', [row('512Gb TLC', ['19.00', '12.00', '19.00', '12.00', '14.238'], '-0.20 %')], 'Weekly')}
</body></html>`

test('parseLastUpdate reads the month-abbreviation date the source prints', () => {
  assert.deepEqual(parseLastUpdate('Nov.27 2026    18:10 (GMT+8)'), { date: '2026-11-27', time: '18:10' })
  assert.deepEqual(parseLastUpdate('Sep.7 2026    14:40'), { date: '2026-09-07', time: '14:40' })
  assert.equal(parseLastUpdate('Feb.30 2026'), null)
  assert.equal(parseLastUpdate('loading'), null)
})

test('parseDramExchange maps title anchors to sections, uses each table’s own date, skips unpriced rows', () => {
  const sections = parseDramExchange(PAGE)
  assert.deepEqual(sections.map(s => [s.id, s.date, s.highLabel, s.items.length]), [
    ['dram', '2026-11-27', 'daily', 3], ['module', '2026-11-16', 'weekly', 1], ['wafer', '2026-11-16', 'weekly', 1],
  ])
  assert.deepEqual(sections[0].items[0], { name: 'DDR5 16Gb (2Gx8) 4800/5600', high: 71.45, low: 45, avg: 60.333, change: -0.71 })
  assert.equal(sections[1].items[0].avg, 1865)
})

test('mergeSnapshot appends by source date, overwrites same-day values and keeps latest at the newest date', () => {
  const day1 = parseDramExchange(PAGE)
  let data = mergeSnapshot(null, day1, { fetchedAt: '2026-11-27T11:00:00Z' })
  assert.equal(data.items.length, 5)
  assert.deepEqual(data.groups.map(g => g.id), ['dram', 'module', 'wafer'])
  const ddr5 = id => data.items.find(item => item.id === id)
  assert.deepEqual(ddr5('dram:ddr5-16gb-2gx8-4800-5600').history, [['2026-11-27', 60.333]])

  const next = structuredClone(day1)
  next[0].date = '2026-11-30'
  next[0].items[0].avg = 61
  data = mergeSnapshot(data, next)
  assert.deepEqual(ddr5('dram:ddr5-16gb-2gx8-4800-5600').history, [['2026-11-27', 60.333], ['2026-11-30', 61]])
  assert.equal(ddr5('dram:ddr5-16gb-2gx8-4800-5600').latest.date, '2026-11-30')
  // 周表日期没变：同日覆盖，不重复追加
  assert.equal(ddr5('module:ddr5-rdimm-32gb-4800-5600').history.length, 1)

  // 补历史（更早的快照）只插入历史，不改 latest 与分组日期
  const older = structuredClone(day1)
  older[0].date = '2026-11-20'
  older[0].items[0].avg = 58
  data = mergeSnapshot(data, older)
  assert.deepEqual(ddr5('dram:ddr5-16gb-2gx8-4800-5600').history.map(p => p[0]), ['2026-11-20', '2026-11-27', '2026-11-30'])
  assert.equal(ddr5('dram:ddr5-16gb-2gx8-4800-5600').latest.avg, 61)
  assert.equal(data.groups[0].date, '2026-11-30')
})

test('mergeSnapshot caps history length', () => {
  const sections = parseDramExchange(PAGE).slice(0, 1)
  let data = null
  const start = Date.UTC(2025, 0, 1)
  for (let i = 0; i < HISTORY_LIMIT + 5; i++) {
    const copy = structuredClone(sections)
    copy[0].date = new Date(start + i * 86_400_000).toISOString().slice(0, 10)
    data = mergeSnapshot(data, copy)
  }
  assert.equal(data.items[0].history.length, HISTORY_LIMIT)
  assert.equal(data.items[0].history.at(-1)[0], new Date(start + (HISTORY_LIMIT + 4) * 86_400_000).toISOString().slice(0, 10))
})

test('validateLive rejects a page without the DRAM table or with an implausible date', () => {
  const sections = parseDramExchange(PAGE)
  assert.equal(validateLive(sections, new Date('2026-11-29T00:00:00Z')), sections)
  assert.throws(() => validateLive(sections.slice(1), new Date('2026-11-29T00:00:00Z')), /DRAM/)
  assert.throws(() => validateLive(sections, new Date('2027-03-01T00:00:00Z')), /相差过大/)
})

test('parseCdx keeps 14-digit timestamps only', () => {
  assert.deepEqual(parseCdx([['urlkey', 'timestamp', 'original'], ['k', '20260803031352', 'u'], ['k', 'bad', 'u']]), ['20260803031352'])
  assert.deepEqual(parseCdx([]), [])
})

test('renamed items are merged into one id, including histories stored under the old id', () => {
  const [from, to] = Object.entries(ALIASES)[0]
  const previous = { schemaVersion: 1, groups: [], items: [
    { id: from, group: 'dram', name: 'DDR5 16G (2Gx8) 4800/5600', latest: { date: '2026-01-26', avg: 36.667 }, history: [['2026-01-02', 30], ['2026-01-26', 36.667]] },
    { id: to, group: 'dram', name: 'DDR5 16Gb (2Gx8) 4800/5600', latest: { date: '2026-02-02', avg: 38 }, history: [['2026-02-02', 38]] },
  ] }
  const data = mergeSnapshot(previous, [])
  assert.deepEqual(data.items.map(i => i.id), [to])
  assert.deepEqual(data.items[0].history, [['2026-01-02', 30], ['2026-01-26', 36.667], ['2026-02-02', 38]])
  assert.equal(data.items[0].latest.avg, 38)
  // 新抓到旧写法也归到新 id
  const sections = parseDramExchange(PAGE.replace('DDR5 16Gb (2Gx8) 4800/5600', 'DDR5 16G (2Gx8) 4800/5600'))
  assert.ok(mergeSnapshot(null, sections).items.some(i => i.id === to))
})
