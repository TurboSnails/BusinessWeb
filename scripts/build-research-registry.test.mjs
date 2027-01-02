import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { buildRegistry, classifyVerdict, inferMarket, parseMarker } from './lib/research-registry.mjs'
import { generate } from './build-research-registry.mjs'

const v = (text, group) => classifyVerdict(text, { group })

test('否定写法一律不能归成通过类', () => {
  for (const text of [
    '确认不通过', '没有通过', '未通过', '两条都没有完整通过（RESULTS）：T1 扣费后 −0.69%', '**不通过**（2026-12-16）',
    '**旧史不通过**（2026-11-27）', '**C1、C2 都「证伪：不通过」**（2026-11-30）', '历史不通过，继续研究中', 'K1 没能通过',
  ]) assert.equal(v(text), '不通过', text)
})

test('常见结论写法', () => {
  assert.equal(v('无预测力（个别未证实）'), '不通过')
  assert.equal(v('p 约 0.05，未达显著'), '不通过')
  assert.equal(v('不采用'), '不通过')
  assert.equal(v('0/2。低 β 五国全期年化 11.41%。'), '不通过')
  assert.equal(v('10/14 国夏普更高'), '未能归类')
  assert.equal(v('**C1「通过（历史）」**（2026-11-29）：年化 13.37%'), '通过类')
  assert.equal(v('**C1、C2 都「历史未证伪」**（2026-11-30）'), '通过类')
  assert.equal(v('都「通过」：对等权 ΔS +0.093'), '通过类')
  assert.equal(v('部分通过（回撤 14/15，年化 9/15）'), '部分成立')
  assert.equal(v('**部分确认（同仓位下回撤改善成立，收益代价未确认）**'), '部分成立')
  assert.equal(v('**方向一致、证据不足**（2026-12-24 确认一次）'), '样本不足')
  assert.equal(v('**历史占优，待确认**（见 `x/RESULTS.md`）：12 个窗口'), '线索')
  for (const text of ['待算', '待预注册', '待定', '**前推中**：满 36 个月判定，否则前推不成立', '记录中**（2026-12-01 冻结）']) assert.equal(v(text), '进行中', text)
  for (const text of ['**描述，不判定**（2026-11-29）：回撤', '**撤回**：样本已看过', '**探索，不判定**（见 X）。部分成立', '采用制造业周工时等', '结论不变（核对性质）', '通过检验页的两项按日复核']) {
    assert.equal(v(text), '未能归类', text)
  }
})

test('多个等级时不取更好的', () => {
  assert.equal(v('**C1「历史未证伪」、C2「不通过」**（2026-12-01）'), '部分成立')
  assert.equal(v('**C1、C2 都「部分成立（历史）」，未过 R1**（2026-11-30）'), '部分成立')
  assert.equal(v('C1「通过」：两段都过；C2「不通过」'), '部分成立')
  assert.equal(v('**K1、K2「方向一致、证据不足」，K3「不通过」撤下**'), '未能归类')
  assert.equal(v('**C1「不稳定」、C2「不通过」**'), '未能归类')
  assert.equal(v('都「不稳定」：T1 ΔS +0.113'), '未能归类')
  // 原文最后明写归「不通过」的，以它为准
  assert.equal(v('**C1「证伪：不通过」、C2「历史未证伪（强）」→ 页面均为不通过**（2026-11-29）'), '不通过')
  assert.equal(v('**预注册等级 C1、C2 都「不稳定」；按用户要求归「不通过」，不建立前推记录**'), '不通过')
  assert.equal(v('**探索，不判定；页面归研究中 / 不通过**（见 X）'), '不通过')
  assert.equal(v('**按门槛读数「历史未证伪」，最终标签「超预算 · 只按探索」**'), '线索')
})

test('明确写作线索的结论能归类，否定及普通提及不算线索', () => {
  for (const text of ['线索。', '防守线索。完整观察周期还没结束', '**「历史线索」**']) assert.equal(v(text), '线索', text)
  for (const text of ['并无防守线索', '不构成历史线索', '仍在寻找防守线索']) assert.equal(v(text), '未能归类', text)
  assert.equal(v('不通过：没有形成防守线索'), '不通过')
})

test('短线明细表的组别结论：未过线与亏损是不通过；观察中最高只到线索', () => {
  assert.equal(v('维持原分级', '亏损或落后'), '不通过')
  assert.equal(v('10 万元 226 笔', '有收益但未过线'), '不通过')
  assert.equal(v('维持观察。两日较差情景', '观察中'), '线索')
  assert.equal(v('0/2 观察。404 条持仓信号', '观察中'), '不通过')
  assert.equal(v('待算', '观察中'), '进行中')
  assert.equal(v('**C1「通过（历史）」**', '亏损或落后'), '未能归类')
})

test('没做新检验的复核 / 审计行不继承组别结论，自己写了没过才算不通过', () => {
  const audit = (text, group) => classifyVerdict(text, { group, noNewTest: true })
  assert.equal(audit('按未来重复分组会压低首笔收益', '有收益但未过线'), '未能归类')
  assert.equal(audit('维持观察。每券申购 100 万元', '观察中'), '未能归类')
  assert.equal(audit('筛选未过线组比普通组多 2 个百分点。', '有收益但未过线'), '未能归类')
  assert.equal(audit('筛选未过线组的执行门槛未过。', '有收益但未过线'), '不通过')
  assert.equal(audit('三条均未过。', '亏损或落后'), '不通过')
  const csv = '"研究编号","市场","组别结论","登记口径"\n"L-001","可转债","亏损或落后","0 确认，0 新探索，机制核查"\n'
  const out = buildRegistry(ledger('| L-001 | 2026-11-15 | 题 | — | x | 0 | 换回原值仍入选 |'), csv, { fileExists: () => false })
  assert.equal(out.rows[0].verdict, '未能归类')
})

test('登记口径写「新增交易」探索为 0 的也是复核：不继承组别结论', () => {
  const csv = scope => `"研究编号","市场","组别结论","登记口径"\n"L-001","可转债","观察中","${scope}"\n`
  for (const scope of ['0 确认，0 项新增交易探索，资金审计', '0 确认，0 新交易探索，成交审计', '0 确认，0 新规则，机制审计']) {
    const out = buildRegistry(ledger('| L-001 | 2026-11-15 | 题 | — | x | 0 | 36.10% 账户仅中一只 |'), csv(scope), { fileExists: () => false })
    assert.equal(out.rows[0].verdict, '未能归类', scope)
  }
})

test('描述审计可附事后对照，新探索或明确失败仍照原规则判定', () => {
  const audit = '描述审计，0 确认，另 4 格事后节假日对照'
  const explore = audit + '，1 项新探索'
  const verdict = (candidates, scope, conclusion) => {
    const csv = `"研究编号","组别结论","登记口径"\n"L-001","有收益但未过线","${scope}"\n`
    const text = ledger(`| L-001 | 2026-11-15 | 题 | — | x | ${candidates} | ${conclusion} |`)
    return buildRegistry(text, csv, { fileExists: () => false }).rows[0].verdict
  }
  assert.equal(verdict(audit, audit, '复核原价格。'), '未能归类')
  assert.equal(verdict(audit, audit, '该规则未过线。'), '不通过')
  assert.equal(verdict(explore, audit, '复核原价格。'), '不通过')
  assert.equal(verdict(audit, explore, '复核原价格。'), '不通过')
  const scope = '0 确认，0 新候选，事后归因'
  const text = ledger(`| L-001 | 2026-11-15 | 题 | — | x | ${scope} | 筛选未过线组为参照。 |`)
  assert.equal(buildRegistry(text, '', { fileExists: () => false }).rows[0].verdict, '未能归类')
})

test('观察中的行：全文任何地方写了未过 / 未复现 / 未采用，就不给线索', () => {
  // 整条都没过
  assert.equal(v('BTC 十日净均 +0.149%。两条均未复现 L-300 观察门槛，未采用', '观察中'), '不通过')
  assert.equal(v('89 天 10 万元。同时晚五分钟两市均负，两项未过观察线。', '观察中'), '不通过')
  // 有几项进了观察、又有没过或没采用的：不猜
  assert.equal(v('6/8 达执行观察线。跨所择高两项未过', '观察中'), '未能归类')
  assert.equal(v('1/6 历史观察。Holm p 0.0003，不采用', '观察中'), '未能归类')
  assert.equal(v('十日净均 +0.265%，同组历史观察。未采用', '观察中'), '未能归类')
  assert.equal(v('1/1 进入观察。11 次 9 胜', '观察中'), '线索')
})

test('观察中的行：后段或扣成本后亏损，就不给线索', () => {
  assert.equal(v('2/2 历史观察。2023 年起限量扣占款后均亏，2025 年起各触发一天', '观察中'), '未能归类')
  assert.equal(v('1/4 观察。后段每次计时 1 元后模拟净亏 45.52%', '观察中'), '未能归类')
  // 单纯写了亏损概率或个别情形的不受影响
  assert.equal(v('维持观察。全年未中，另有 6.9% 净亏', '观察中'), '线索')
})

test('「通过率」不是通过', () => {
  assert.equal(v('通过率 0/3'), '不通过')
  assert.equal(v('通过率 2/3，其余未测'), '未能归类')
})

test('写了通过、但锁箱确认里有一条幅度不足的，只算部分成立', () => {
  assert.equal(v('**R1、R2 都「通过」**：主窗口夏普 0.340。锁箱确认：R2「锁箱确认」，R1「方向一致，幅度不足」'), '部分成立')
})

test('市场推断：单一市场、跨市场、写不出就未注明', () => {
  assert.equal(inferMarket('A 股 ETF 择时加成交量 15 个中证全收益指数'), 'A股')
  assert.equal(inferMarket('估值指标 美国 1985–2026'), '美股')
  assert.equal(inferMarket('恒指趋势 Yahoo ^HSI'), '港股')
  assert.equal(inferMarket('BTC 高资金费时买现货 Binance'), '其他市场')
  assert.equal(inferMarket('美股隔夜冲击与港股、A 股开盘'), '跨市场')
  assert.equal(inferMarket('某项核查 各研究已有结果'), '未注明')
  assert.equal(inferMarket('首日卖出', '可转债'), 'A股')
  assert.equal(inferMarket('月末最后三日', '海外市场'), '其他市场')
})

test('市场推断关注投资标的，数据来源不单独构成跨市场', () => {
  assert.equal(inferMarket('港元现金对照恒指，另用 FRED 联邦基金目标利率'), '港股')
  assert.equal(inferMarket('中证官网：中证港股通高股息指数对照恒指'), '港股')
  assert.equal(inferMarket('中证港股通高股息指数对照中证红利指数'), '跨市场')
  assert.equal(inferMarket('SPY 与恒指比较，使用 FRED 利率'), '跨市场')
  assert.equal(inferMarket('可转债与恒指比较', '可转债'), '跨市场')
  assert.equal(inferMarket('海外最小波动指数覆盖五区域，现金利率取 FRED'), '跨市场')
  assert.equal(inferMarket('512890 与四宽基各半'), 'A股')
  assert.equal(inferMarket('账户余额 5128906 元'), '未注明')
})

test('机读标记优先于推断', () => {
  assert.deepEqual(parseMarker('美国数据 〔市场=CN；方法=macro-timing；确认=0；探索=1〕'), { market: 'A股', method: 'macro-timing', confirm: 0, explore: 1 })
  assert.equal(parseMarker('美国 1973–2026'), null)
  const text = ledger('| L-001 | 2027-01-01 | 恒指与 SPY | — | FRED 利率 〔市场=HK；方法=timing；确认=1；探索=0〕 | 1 | 待算 |')
  assert.equal(buildRegistry(text, '', { fileExists: () => false }).rows[0].market, '港股')
})

test('首次计算的机读标记保留在登记数据中', () => {
  const text = ledger('| L-001 | 2027-01-01 | 新数据确认 | — | 美股 〔市场=US；方法=new-source；确认=1；探索=0；已用数据=否〕 | 1 | 待算 |')
  const [row] = buildRegistry(text, '', { fileExists: () => true }).rows
  assert.equal(row.confirm, 1)
  assert.equal(row.seenData, false)
})

test('只有探索的机读研究最高为线索，其他结论保持原分类', () => {
  const cases = [
    ['通过', '线索'], ['部分成立', '线索'], ['防守线索', '线索'], ['未过线', '不通过'],
    ['证据不足', '样本不足'], ['仅作说明', '未能归类'], ['待算', '进行中'],
  ]
  const lines = cases.map(([conclusion], index) =>
    `| L-00${index + 1} | 2027-01-01 | 新研究 | — | 美股 〔市场=US；方法=event；确认=0；探索=1〕 | 1 | ${conclusion} |`)
  lines.push(
    '| L-008 | 2027-01-01 | 含确认研究 | — | 美股 〔市场=US；方法=event；确认=1；探索=1〕 | 2 | 通过 |',
    '| L-009 | 2027-01-01 | 历史写法 | — | 美股 | 0 确认，1 项探索 | 通过 |',
  )
  const out = buildRegistry(ledger(...lines), '', { fileExists: () => false })
  assert.deepEqual(out.rows.map(row => row.verdict), [...cases.map(([, expected]) => expected), '通过类', '通过类'])
})

const HEAD = [
  '# 研究登记簿', '',
  '| 编号 | 数据 | 状态 | 说明 |', '|---|---|---|---|', '| B-1 | x | y | z |', '',
  '| 编号 | 日期 | 研究 | 预注册 | 数据 | 候选数 | 结论 |', '|---|---|---|---|---|---:|---|',
]
const ledger = (...rows) => [...HEAD, ...rows, '', '合计：约 79 个。', ''].join('\n')
const CSV = '﻿"研究编号","市场","组别结论","方案路径","报告路径"\n"L-003","可转债","亏损或落后","c/PLAN.md","c/RESULTS.md"\n'

test('登记时逐份解析内存里的登记簿和对应短线明细，只返回冷却核对所需的不通过记录', () => {
  const marked = '| L-002 | 2026-12-29 | 新研究 | — | x 〔市场=HK；方法=event；确认=1；探索=0〕 | 1 | '
  const old = '| L-003 | 2026-12-01 | [双低](c/PLAN.md) | — | 美股 | 2 | 观察记录 |'
  const input = JSON.stringify([
    { ledger: ledger(marked + '待算 |', old), studies: CSV },
    { ledger: ledger(marked + '确认不通过 |', old), studies: '' },
  ])
  const script = fileURLToPath(new URL('./read-research-rejections.mjs', import.meta.url))
  const rejected = JSON.parse(execFileSync(process.execPath, [script], { input, encoding: 'utf8' }))
  assert.deepEqual(rejected.map(r => [r.id, r.title, r.structured, r.method, r.verdict]), [
    ['L-003', '双低', false, null, '不通过'],
    ['L-002', '新研究', true, 'event', '不通过'],
  ])
  assert.equal(rejected[1].market, '港股')
})

test('登记逐行核对完整判定、沿用的数据和本行明细，不受无关追加影响', () => {
  const text = ledger(
    '| L-001 | 2026-11-15 | 研究甲 | — | 日频 | 1 | 不通过 |',
    '| L-003 | 2026-11-16 | 研究乙 | — | 同上 | 1 | 描述' + '甲'.repeat(200) + '结尾 |',
  )
  const read = (input = text, csv = CSV) => buildRegistry(input, csv, { fileExists: () => true }).rows[1]
  const base = read()
  assert.match(base.sourceSha256, /^[0-9a-f]{64}$/)
  const edited = read(text.replace('结尾', '撤回'))
  assert.equal(edited.conclusion, base.conclusion)
  assert.notEqual(edited.sourceSha256, base.sourceSha256)
  assert.notEqual(read(text.replace('日频', '周频')).sourceSha256, base.sourceSha256)
  assert.notEqual(read(text, CSV.replace('亏损或落后', '观察中')).sourceSha256, base.sourceSha256)
  assert.equal(read('\n' + text, CSV + '"L-999","港股","观察中","",""\n').sourceSha256, base.sourceSha256)
})

test('解析行：多一列、编号重复、待算行、登记行数与 `| L-` 行数一致', () => {
  const text = ledger(
    '| L-001 | 2026-11-15 | 标普仓位 | e246 | 美国 1935–2026 | 4 | 不通过 |',
    '| L-002 | 2026-11-30 | 记录 | `a/SPEC.md` | 同上 | 1 | 满 36 个月判定 | 前推中 |',
    '| L-003 | 2026-12-01 | [双低](c/RESULTS.md) | [PLAN](c/PLAN.md) | factorlab cn | 0 确认，2 项探索 | 0/2。全部\\|未过 |',
    '| L-001 前推 | 2026-12-02 | 又一行 | — | 恒生指数 | 约 12 | 不通过 |',
    '| L-004 | 2026-12-29 | 新研究 | — | x 〔市场=HK；方法=event；确认=1；探索=0〕 | 1 | 待算 |',
  )
  const out = buildRegistry(text, CSV, { fileExists: () => true })
  assert.equal(out.rows.length, text.split('\n').filter(l => l.startsWith('| L-')).length)
  assert.deepEqual(out.rows.map(r => r.key), ['L-001', 'L-002', 'L-003', 'L-001#2', 'L-004'])
  const [a, wide, csv, dup, marked] = out.rows
  assert.equal(a.verdict, '不通过')
  assert.equal(a.line, HEAD.length + 1)
  assert.deepEqual([a.market, a.structured, a.confirm, a.explore], ['美股', false, null, null])
  assert.equal(wide.verdict, '未能归类')
  assert.match(wide.warnings[0], /第 \d+ 行.*8 列/)
  assert.equal(wide.market, '美股') // 「同上」沿用上一行的数据说明
  assert.equal(csv.verdict, '不通过')
  assert.deepEqual([csv.title, csv.market, csv.confirm, csv.explore], ['双低', 'A股', 0, 2])
  assert.deepEqual(csv.links.map(l => l.label), ['报告', '方案'])
  assert.match(csv.links[0].path, /^docs\/research\/c\/RESULTS\.md$/)
  assert.match(out.texts['L-003'], /全部\|未过/)
  assert.equal(dup.id, 'L-001')
  assert.equal(dup.verdict, '未能归类')
  assert.match(dup.warnings[0], /重复/)
  assert.deepEqual([marked.verdict, marked.market, marked.structured, marked.method, marked.confirm, marked.explore], ['进行中', '港股', true, 'event', 1, 0])
  assert.equal(out.warnings.length, 2)
})

test('结论列表截到 160 字，全文另放且不带 Markdown 记号', () => {
  const long = `**不通过**：${'很长的说明'.repeat(60)}`
  const out = buildRegistry(ledger(`| L-009 | 2026-11-24 | 题 | — | 美国 | 6 | ${long} |`), '', { fileExists: () => false })
  assert.ok(out.rows[0].conclusion.length <= 160)
  assert.ok(out.rows[0].conclusion.endsWith('…'))
  assert.ok(!out.texts['L-009'].includes('**'))
  assert.ok(out.texts['L-009'].length > 160)
})

test('前推八列表必须符合原格式，普通同号仍报告重复', () => {
  const forward = (id, { date = '2026-11-30', start = '2026-12-01', title = '前推记录', criteria = '满 36 个月判定', status = '前推中' } = {}) =>
    `| L-${id} | ${date} | ${title} | — | 前推 ${start} 起 | 1 | ${criteria} | ${status} |`
  const out = buildRegistry(ledger(
    forward('001'),
    forward('002', { date: '2026-02-30' }),
    forward('003', { start: '2026-00-01' }),
    forward('004', { title: '历史回测' }),
    forward('005', { criteria: '满 36 个月不判定' }),
    forward('006', { status: '通过' }),
    forward('001'),
    '| L-093 | 2026-11-30 | 双低历史检验 | — | A 股 | 1 | 部分成立 |',
    forward('093 前推'),
    forward('093 前推'),
  ), '', { fileExists: () => false })
  assert.deepEqual(out.rows.map(row => row.verdict), [
    '进行中', '未能归类', '未能归类', '未能归类', '未能归类', '未能归类', '未能归类', '部分成立', '未能归类', '未能归类',
  ])
  assert.equal(out.texts['L-001'], '前推中。满 36 个月判定')
  assert.match(out.rows[6].warnings[0], /重复/)
  assert.match(out.rows[8].warnings[0], /重复/)
  assert.match(out.rows[9].warnings[0], /重复/)
  const orphan = buildRegistry(ledger(forward('093 前推')), '', { fileExists: () => false }).rows[0]
  assert.equal(orphan.verdict, '未能归类')
  assert.match(orphan.warnings[0], /缺少前置历史登记/)
})

test('只有预注册指定的 L-093 前推可沿用历史编号，孤立、冒用和再次重复仍警告', () => {
  const history = '| L-093 | 2026-11-30 | 双低 | `cbond-double-low-2026-11-30/SPEC.md` | A 股 | 2 | 部分成立 |'
  const forward = '| L-093 前推 | 2026-11-30 | 双低前推记录 | `cbond-forward-2026-11-30/SPEC.md` | 前推 2026-11-30 起 | 1 | 前推中。满 36 个月判定 |'
  const parse = (...lines) => buildRegistry(ledger(...lines), '', { fileExists: () => true })
  const pair = parse(history, forward)
  assert.deepEqual(pair.warnings, [])
  assert.deepEqual(pair.rows.map(r => [r.key, r.verdict]), [['L-093', '部分成立'], ['L-093#2', '进行中']])
  assert.equal(pair.texts['L-093#2'], '前推中。满 36 个月判定')
  const old = forward.replace('前推中。满 36 个月判定', '满 36 个月判定 | 前推中')
  assert.deepEqual(parse(history, old), pair)
  assert.deepEqual(parse(history.replace('cbond-', './cbond-'), forward.replace('cbond-', 'docs/research/cbond-')), pair)
  assert.match(parse(forward).warnings[0], /缺少前置历史登记/)
  for (const rows of [
    [history, history], [history, forward, forward], [history, forward.replace(' 前推 |', ' |')],
    [history, forward.replace('2026-11-30', '2026-12-01')],
    [history.replace('cbond-double-low', 'other'), forward], [history, forward.replace('cbond-forward', 'other')],
    [history.replace('cbond-double-low', 'other'), old], [history, old.replace('cbond-forward', 'other')],
    [history, old.replace('2026-11-30', '2026-12-01')],
  ]) {
    const last = parse(...rows).rows.at(-1)
    assert.match(last.warnings.join(), /重复/)
    assert.equal(last.verdict, '未能归类')
  }
})

test('缺列只警告；不存在的链接不给出', () => {
  const out = buildRegistry(ledger('| L-010 | 2026-11-25 | 少一列 | — | 美国 | 不通过 |', '| L-011 | 2026-11-25 | 题 | `no/RESULTS.md` | 美国 | 1 | 不通过 |'), '', { fileExists: () => false })
  assert.equal(out.rows[0].verdict, '未能归类')
  assert.match(out.rows[0].warnings[0], /6 列/)
  assert.deepEqual(out.rows[1].links, [])
})

function sandbox(ledgerText) {
  const root = mkdtempSync(join(tmpdir(), 'research-registry-'))
  mkdirSync(join(root, 'docs/research'), { recursive: true })
  if (ledgerText != null) writeFileSync(join(root, 'docs/research/LEDGER.md'), ledgerText)
  return root
}

test('generate：写两份带外壳的产物，含登记簿 sha256；单行问题不失败', () => {
  const root = sandbox(ledger('| L-001 | 2026-11-15 | 题 | — | 美国 | 4 | 不通过 |', '| L-002 | 坏行 |'))
  try {
    const out = generate(root, { log() {}, warn() {} })
    assert.equal(out.rows.length, 2)
    const list = JSON.parse(readFileSync(join(root, 'public/data/research-registry.json'), 'utf8'))
    const full = JSON.parse(readFileSync(join(root, 'public/data/research-registry-text.json'), 'utf8'))
    assert.match(list.ledgerSha256, /^[0-9a-f]{64}$/)
    assert.equal(list.registryVersion, 3)
    assert.equal(full.registryVersion, list.registryVersion)
    assert.equal(full.ledgerSha256, list.ledgerSha256)
    assert.equal(list.studiesSha256, null)
    assert.equal(full.studiesSha256, null)
    assert.equal(list.schemaVersion, 1)
    assert.equal(list.asOf, '2026-11-15')
    assert.equal(list.rows.length, 2)
    assert.equal(full.data['L-001'], '不通过')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('generate：两份产物都带短线明细表的哈希，只改明细表也会重写', () => {
  const root = sandbox(ledger('| L-001 | 2026-11-15 | 题 | — | 美国 | 4 | 不通过 |'))
  const csv = join(root, 'docs/research/short-term-studies.csv')
  const read = name => JSON.parse(readFileSync(join(root, 'public/data', name), 'utf8'))
  const hashes = () => ['research-registry.json', 'research-registry-text.json'].map(n => read(n).studiesSha256)
  try {
    for (const group of ['观察中', '亏损或落后']) {
      const text = `"研究编号","组别结论"\n"L-999","${group}"\n`
      writeFileSync(csv, text)
      generate(root, { log() {}, warn() {} })
      const sha = createHash('sha256').update(text).digest('hex')
      assert.deepEqual(hashes(), [sha, sha])
    }
    const list = read('research-registry.json')
    const full = read('research-registry-text.json')
    assert.equal(full.registryVersion, list.registryVersion)
    assert.equal(full.ledgerSha256, list.ledgerSha256)
    assert.deepEqual(Object.keys(full.data), list.rows.map(row => row.key))
    assert.equal(full.data['L-001'], '不通过')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('generate：登记簿缺失或解析到 0 行才失败', () => {
  for (const text of [null, '# 空\n']) {
    const root = sandbox(text)
    try {
      assert.throws(() => generate(root, { log() {}, warn() {} }), /LEDGER/)
      assert.ok(!existsSync(join(root, 'public/data/research-registry.json')))
    } finally { rmSync(root, { recursive: true, force: true }) }
  }
})

test('真实登记簿：行数对得上，列表压缩后低于 150 KB，且没有「不通过」归成通过类', () => {
  const root = new URL('..', import.meta.url).pathname
  const text = readFileSync(join(root, 'docs/research/LEDGER.md'), 'utf8')
  const out = buildRegistry(text, readFileSync(join(root, 'docs/research/short-term-studies.csv'), 'utf8'), { fileExists: () => true })
  assert.equal(out.rows.length, text.split('\n').filter(l => l.startsWith('| L-')).length)
  assert.ok(gzipSync(JSON.stringify(out.rows)).length < 150_000)
  assert.equal(new Set(out.rows.map(r => r.key)).size, out.rows.length)
  for (const r of out.rows) {
    if (r.verdict === '通过类') assert.ok(!/不通过|未通过|没有通过/.test(out.texts[r.key].split(/[：。]/)[0]), r.key)
  }
  const byKey = new Map(out.rows.map(row => [row.key, row]))
  for (const key of ['L-093#2', 'L-110', 'L-139', 'L-140']) {
    assert.equal(byKey.get(key)?.verdict, '进行中', key)
    assert.deepEqual(byKey.get(key).warnings, [], key)
    assert.match(out.texts[key], /^前推中。满 36 个月.*判定/u, key)
  }
  assert.equal(byKey.get('L-093').verdict, '部分成立')
  assert.equal(byKey.get('L-413')?.verdict, '线索')
  for (const key of ['L-163', 'L-191', 'L-208']) assert.equal(byKey.get(key)?.verdict, '未能归类', key)
  for (const key of ['L-056', 'L-057', 'L-207']) assert.equal(byKey.get(key)?.verdict, '不通过', key)
  for (const [key, market] of [['L-083', '港股'], ['L-098', '港股'], ['L-127', '跨市场'], ['L-129', '跨市场'], ['L-152', 'A股']]) {
    assert.equal(byKey.get(key)?.market, market, key)
  }
})

test('生成脚本能直接运行', () => {
  const root = sandbox(ledger('| L-001 | 2026-11-15 | 题 | — | 美国 | 4 | 不通过 |'))
  try {
    const scripts = join(root, 'scripts')
    const entry = join(scripts, 'build-research-registry.mjs')
    mkdirSync(scripts)
    copyFileSync(new URL('./build-research-registry.mjs', import.meta.url), entry)
    symlinkSync(new URL('./lib', import.meta.url), join(scripts, 'lib'), 'dir')
    const out = execFileSync(process.execPath, [realpathSync(entry)], { encoding: 'utf8' })
    assert.match(out, /行数 1/)
    assert.equal(JSON.parse(readFileSync(join(root, 'public/data/research-registry.json'))).registryVersion, 3)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
