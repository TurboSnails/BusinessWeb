import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  WORKFLOW_OUTPUTS, checkWorkflowOutputs, judgeOutput, parseFailedScripts, renderMarkdown,
} from './lib/workflow-outputs.mjs'
import { annotations, parseArgs } from './check-workflow-outputs.mjs'

const REPO = fileURLToPath(new URL('..', import.meta.url))
const SCRIPT = fileURLToPath(new URL('./check-workflow-outputs.mjs', import.meta.url))

// 北京时间 = UTC + 8
const bj = text => new Date(`${text}+08:00`)
/** 用内存里的文件跑检查：files 只覆盖给出的路径，其余按 fallback 生成 */
function run(name, now, files = {}, { fallback, failedScripts } = {}) {
  const read = file => {
    if (file in files) {
      if (files[file] instanceof Error) throw files[file]
      return files[file]
    }
    if (fallback) return fallback(file)
    throw new Error(`ENOENT ${file}`)
  }
  return checkWorkflowOutputs(name, { now, read, failedScripts })
}
/** 按清单给每个文件造一份「观测日 = day」的内容 */
const freshFor = (name, day) => {
  const out = {}
  for (const f of WORKFLOW_OUTPUTS[name].files) {
    if (f.file.endsWith('cn-market-data.json')) out[f.file] = { series: Object.fromEntries(['cnAmount', 'cnLimitUp', 'cnMarginBalance'].map(k => [k, { history: [['2026-01-02', 1], [day, 2]] }])) }
    else if (f.file.endsWith('cn-market-slices.json')) out[f.file] = { slices: [{ history: [[day, 1]] }, { history: [[day, 2]] }] }
    else if (f.file.endsWith('etf-flow.json')) out[f.file] = { series: [{ date: day }] }
    else out[f.file] = { asOf: day, date: day, to: day, latest: { asOf: day } }
  }
  return out
}

test('港股休市、A 股照常：港股产物停在上一个港股交易日不算没更新；港股开市后再停就判失败', () => {
  for (const [name, file] of [['jixing-tabs', 'jixing-global.json'], ['ths-tabs', 'ths-tab-hk.json']]) {
    const files = freshFor(name, '2026-12-25')
    files[`public/data/${file}`] = { asOf: '2026-12-24' } // 12-25 港股圣诞休市
    assert.equal(run(name, bj('2026-12-26T02:18'), files).failed, false)
    const later = freshFor(name, '2026-12-28')
    later[`public/data/${file}`] = { asOf: '2026-12-24' }
    const r = run(name, bj('2026-12-29T01:00'), later)
    assert.deepEqual(r.items.filter(it => it.status === 'stale').map(it => [it.label, it.lag]), [[file, 1]])
  }
})

test('交易日北京 readyAfter 之前：只要求上一交易日，数据停在上一交易日不判失败', () => {
  // 2026-11-30 周一 16:47（kpl-tabs readyAfter 18:30）
  const r = run('kpl-tabs', bj('2026-11-30T16:47'), freshFor('kpl-tabs', '2026-11-27'))
  assert.equal(r.expected, '2026-11-27')
  assert.equal(r.failed, false)
  assert.ok(r.items.every(it => it.status === 'ok'))
})

test('readyAfter 之后（含排程迟到到次日凌晨）：当天数据没写就判失败，复现 2026-11-30 四个文件停在 11-27', () => {
  const files = freshFor('kpl-tabs', '2026-11-30')
  for (const f of ['kpl-plates', 'kpl-funds', 'kpl-auction', 'kpl-stock']) files[`public/data/${f}.json`] = { asOf: '2026-11-27' }
  files['public/data/kpl-holders.json'] = { asOf: '2026-11-27' } // 两融 T+1，允许落后 1
  for (const now of [bj('2026-11-30T19:00'), bj('2026-12-01T03:33')]) {
    const r = run('kpl-tabs', now, files)
    assert.equal(r.expected, '2026-11-30')
    assert.equal(r.failed, true)
    assert.deepEqual(r.items.filter(it => it.status === 'stale').map(it => it.label).sort(),
      ['kpl-auction.json', 'kpl-funds.json', 'kpl-plates.json', 'kpl-stock.json'])
    assert.equal(r.items.find(it => it.label === 'kpl-holders.json').status, 'ok')
  }
})

test('周末与长假的运行回退到最近交易日，不误判', () => {
  assert.equal(run('market-mood', bj('2026-11-29T12:00'), freshFor('market-mood', '2026-11-27')).failed, false)
  const holiday = run('ths-mood', bj('2026-10-05T20:00'), freshFor('ths-mood', '2026-09-30'))
  assert.equal(holiday.expected, '2026-09-30')
  assert.equal(holiday.failed, false)
})

test('status: partial、缺日期、读不到、日期在未来都判失败', () => {
  const base = freshFor('ths-mood', '2026-11-30')
  const now = bj('2026-11-30T20:00')
  assert.equal(run('ths-mood', now, { 'public/data/ths-mood.json': { asOf: '2026-11-30', status: 'partial' } }).items[0].status, 'partial')
  assert.equal(run('ths-mood', now, { 'public/data/ths-mood.json': { asOf: '' } }).items[0].status, 'error')
  assert.equal(run('ths-mood', now, { 'public/data/ths-mood.json': new Error('ENOENT') }).items[0].status, 'error')
  assert.equal(run('ths-mood', now, { 'public/data/ths-mood.json': { asOf: '2026-12-09' } }).items[0].status, 'error')
  assert.equal(run('ths-mood', now, base).failed, false)
})

test('脚本失败但产物已是新的只提示；产物没更新时说明里带上脚本退出码', () => {
  const now = bj('2026-11-30T20:00')
  const failedScripts = parseFailedScripts('scripts/kpl-funds.mjs 1\nscripts/kpl-lhb.mjs 124\nscripts/kpl-unknown.mjs 1\n')
  const files = freshFor('kpl-tabs', '2026-11-30')
  files['public/data/kpl-funds.json'] = { asOf: '2026-11-27' }
  const r = run('kpl-tabs', now, files, { failedScripts })
  const funds = r.items.find(it => it.label === 'kpl-funds.json')
  const lhb = r.items.find(it => it.label === 'kpl-lhb.json')
  assert.equal(funds.status, 'stale')
  assert.match(funds.detail, /退出码 1/)
  assert.equal(lhb.status, 'warn')
  assert.match(lhb.detail, /退出码 124.*2026-11-30/)
  assert.deepEqual(r.orphanFailures, ['scripts/kpl-unknown.mjs（退出码 1）'])
  const md = renderMarkdown(r, now)
  assert.match(md, /任务判失败/)
  assert.match(md, /kpl-unknown/)
  const notes = annotations(r)
  assert.ok(notes.some(n => n.startsWith('::error file=public/data/kpl-funds.json::')))
  assert.ok(notes.some(n => n.startsWith('::warning file=public/data/kpl-lhb.json::')))
})

test('已知降级（深交所份额不可达）只提示不判失败', () => {
  const files = freshFor('ths-tabs', '2026-11-30')
  files['public/data/ths-tab-etf.json'] = { asOf: '2026-11-30', exchanges: { szse: { status: 'unavailable', reason: '深交所站点不可达' } } }
  const r = run('ths-tabs', bj('2026-12-01T01:00'), files)
  assert.equal(r.failed, false)
  assert.equal(r.items.find(it => it.label === 'ths-tab-etf.json').status, 'warn')
})

test('切片取最旧一条：任一指数没更新即判失败', () => {
  const files = freshFor('cn-market', '2026-11-30')
  files['public/data/cn-market-slices.json'] = { slices: [{ history: [['2026-11-30', 1]] }, { history: [['2026-11-27', 1]] }] }
  const r = run('cn-market', bj('2026-11-30T19:00'), files)
  assert.equal(r.items.find(it => it.file.endsWith('slices.json')).status, 'stale')
  assert.equal(judgeOutput(WORKFLOW_OUTPUTS['cn-market'].files[3], { json: { slices: [] }, expected: '2026-11-30', market: 'cn' }).status, 'error')
})

test('清单里的文件与脚本都在仓库里，日期取值器在真实文件上能取到日期', () => {
  for (const [name, spec] of Object.entries(WORKFLOW_OUTPUTS)) {
    for (const f of spec.files) {
      const json = JSON.parse(readFileSync(join(REPO, f.file), 'utf8'))
      assert.match(String(f.date(json)), /^\d{4}-\d{2}-\d{2}$/, `${name} ${f.file}`)
      if (f.script) assert.doesNotThrow(() => readFileSync(join(REPO, f.script)), `${name} ${f.script}`)
    }
    const yml = readFileSync(join(REPO, `.github/workflows/${name}.yml`), 'utf8')
    assert.match(yml, new RegExp(`check-workflow-outputs\\.mjs ${name}\\b`), `${name}.yml 末尾要调用产物检查`)
  }
})

test('命令行：参数解析、退出码与 Job summary', () => {
  assert.deepEqual(parseArgs(['kpl-tabs', '--failed', 'f.txt', '--now', '2026-11-30T12:00:00Z']).workflow, 'kpl-tabs')
  const root = mkdtempSync(join(tmpdir(), 'wf-outputs-'))
  try {
    const write = (rel, body) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), JSON.stringify(body)) }
    write('public/data/ths-mood.json', { asOf: '2026-11-27' })
    const summary = join(root, 'summary.md')
    const env = { ...process.env, GITHUB_STEP_SUMMARY: summary, GITHUB_ACTIONS: 'true' }
    const stale = spawnSync(process.execPath, [SCRIPT, 'ths-mood', '--root', root, '--now', '2026-11-30T12:00:00Z', '--failed', join(root, 'missing.txt')], { encoding: 'utf8', env })
    assert.equal(stale.status, 1, stale.stderr)
    assert.match(stale.stdout, /::error file=public\/data\/ths-mood.json::/)
    assert.match(readFileSync(summary, 'utf8'), /同花顺情绪产物检查/)
    const ok = spawnSync(process.execPath, [SCRIPT, 'ths-mood', '--root', root, '--now', '2026-11-30T08:00:00Z'], { encoding: 'utf8', env })
    assert.equal(ok.status, 0, ok.stdout)
    assert.equal(spawnSync(process.execPath, [SCRIPT, 'nope'], { encoding: 'utf8' }).status, 2)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('元旦不接受未来或休市日冒充收盘，首个交易日提前到货仍可用', () => {
  for (const [clock, observed, status] of [
    ['2027-01-01T12:00', '2026-12-31', 'ok'], ['2027-01-01T12:00', '2027-01-01', 'error'],
    ['2026-12-31T17:00', '2027-01-01', 'error'], ['2027-01-04T16:10', '2027-01-04', 'ok'],
  ]) assert.equal(run('ths-mood', bj(clock), freshFor('ths-mood', observed)).items[0].status, status)
})
