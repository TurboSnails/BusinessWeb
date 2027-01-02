// 按新目标复算（L-142）的站内数据：和审计输出一致、判定规则可从数字重算、持仓结果与 RESULTS.md 一致。
import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import scored from '../../../../docs/research/objective-rescore-2026-12-06/outputs/scored.json'
import daily from './verified-daily.json'
import { RECHECKS, RECHECK_NOTES } from './rebacktest'
import us from '../../../../docs/research/full-rebacktest-2026-12-22/us/results.json'
import cn from '../../../../docs/research/full-rebacktest-2026-12-22/cn/results.json'
import alt from '../../../../docs/research/full-rebacktest-2026-12-22/alt/results.json'
import stress from '../../../../docs/research/objective-rescore-2026-12-06/outputs/portfolio-stress.json'
import { OBJECTIVE, OBJECTIVE_RAW, bestOf, candidatesFor, entryObjective, findCandidate, pp, tally, worst2008Text } from './objective-rescore'

// 更正的数字和从头重测的输出一致（L-093 用交叉质询后改定的口径，L-034 / L-036 是换对照，不在这三份里）
const REPORTS = [us, cn, alt] as unknown as { id: string; strategy: { cagr: number; mdd: number }; benchmark: { cagr: number; mdd: number } }[][]
const REPORT_ID: Record<string, string> = { 'L-078/R2': 'L-078/R2', 'L-078/R1': 'L-078/R1', 'L-077/K1': 'L-077/K1', 'L-077/K2': 'L-077/K2', 'L-098/C1': 'L-098/C1', 'L-098/C2': 'L-098/C2', 'L-117/C1': 'L-117/C1', 'L-039/K1': 'L-039/K1-all' }
const recheckedFromReport = RECHECKS.filter(r => {
  const id = REPORT_ID[`${r.study}/${r.key}`]
  if (!id) return false
  const x = REPORTS.flat().find(o => o.id === id)!
  return [[x.strategy.cagr, r.cagr], [x.strategy.mdd, r.mdd], [x.benchmark.cagr, r.hold.cagr], [x.benchmark.mdd, r.hold.mdd]].some(([a, b]) => Math.abs(a * 100 - b) > 0.0051)
}).map(r => `${r.study}/${r.key}`)

const judge = (dR: number, dD: number): 'pass' | 'guard' | 'fail' => (dR > dD && dR >= -1 ? 'pass' : dR > dD ? 'guard' : 'fail')

describe('按新目标复算 · 数据文件', () => {
  it('日频与跨研究对照摘录均和已发布的报告同步', () => {
    execFileSync(process.execPath, ['scripts/build-verified-daily.mjs', '--check'])
  })

  it('计数：157 行 → 103 能打分，59 过线 / 31 被护栏挡 / 13 不过线，54 没法打分；与审计输出 scored.json 一致', () => {
    const c = OBJECTIVE_RAW.counts
    expect(c).toMatchObject({ rows: 157, scorable: 103, pass: 59, guard: 31, fail: 13, unscorable: 54, passMoreAndShallower: 35, passSlightlyLessButShallower: 21, passDeeperButMore: 3 })
    expect(OBJECTIVE_RAW.candidates).toHaveLength(c.scorable)
    expect(c).toMatchObject(tally(OBJECTIVE_RAW.candidates))
    for (const s of ['pass', 'guard', 'fail'] as const) expect(OBJECTIVE_RAW.candidates.filter(x => x.status === s)).toHaveLength(c[s])
    const audit = (scored as { status: string | null }[])
    expect(audit).toHaveLength(c.rows)
    expect(audit.filter(o => o.status === 'pass')).toHaveLength(c.pass)
    expect(audit.filter(o => o.status === 'guard')).toHaveLength(c.guard)
  })

  it('2026-12-22 更正：只覆盖列出的写法，原始记录不动；过线 56 / 被护栏挡 33 / 不过线 14，没有「不过」改成「过」', () => {
    expect(OBJECTIVE.counts).toMatchObject({ rows: 157, scorable: 103, pass: 56, guard: 33, fail: 14 })
    const changed = OBJECTIVE.candidates.filter(c => c.before)
    expect(changed.map(c => `${c.study}/${c.key}`).sort()).toEqual(RECHECKS.map(r => `${r.study}/${r.key}`).sort())
    expect(changed.filter(c => c.before!.status !== c.status).map(c => `${c.study}/${c.key}:${c.before!.status}→${c.status}`).sort())
      .toEqual(['L-034/C1:pass→fail', 'L-036/T2:pass→guard', 'L-039/K1:pass→guard'])
    for (const r of RECHECKS) {
      expect(RECHECK_NOTES[r.study], r.study).toBeTruthy()
      if (!r.comparison) continue
      expect(r.comparison.dR).toBeCloseTo(r.cagr - r.comparison.cagr, 1)
      expect(r.comparison.dD).toBeCloseTo(Math.abs(r.mdd) - Math.abs(r.comparison.mdd), 1)
      expect(r.comparison.pass).toBe(judge(r.comparison.dR, r.comparison.dD) === 'pass')
    }
    expect(recheckedFromReport).toEqual([])
  })

  it('通过检验页的日频指标、分段与危机数据逐项对上 L-157 同一候选原报告', () => {
    const reports = [...us, ...cn, ...alt]
    for (const [id, record] of Object.entries(daily)) {
      const matches = reports.filter(x => x.id === id)
      expect(matches, id).toHaveLength(1)
      const { window, strategy, benchmark, d_cagr, d_mdd, pass, crisis2008 } = record
      const source = matches[0]
      expect(source, id).toMatchObject({ freq: 'D', window, strategy, benchmark, d_cagr, d_mdd, pass })
      expect(source.crisis?.['2008']?.strategy_mdd ?? null, id).toBe(crisis2008)
      if ('since2010' in record) expect(source.segments).toMatchObject({ '2010+': { cagr: record.since2010.cagr, bench_cagr: record.since2010.benchmark } })
      if ('since2015' in record) expect(source.segments).toMatchObject({ '2015+': { cagr: record.since2015.cagr, bench_cagr: record.since2015.benchmark, d_cagr: record.since2015.d_cagr } })
      if ('since2020' in record) expect(source.segments).toMatchObject({ '2020+': { cagr: record.since2020.cagr, b_cagr: record.since2020.benchmark } })
      if ('v22' in record) {
        expect(source).toMatchObject({ alt_benchmarks: expect.arrayContaining([expect.objectContaining(record.v22)]) })
        expect(record.v22).toMatchObject(daily['L-078/B'].strategy)
      }
      if ('sameExposure' in record) expect(source).toMatchObject({ same_exposure: record.sameExposure })
      if ('equalWeight' in record) expect(source).toMatchObject({ alt_benchmarks: expect.arrayContaining([expect.objectContaining(record.equalWeight)]) })
      const [study, key] = id === 'SPEC-CAP80' ? [id, 'cap80'] : id === 'L-007/v2.2' ? ['L-007', 'v22'] : id.split('/')
      if (key === 'B' || key === 'R2-nosustain') continue
      const scored = findCandidate(study, key)
      const second = 'v22' in record ? record.v22 : 'sameExposure' in record ? record.sameExposure : 'equalWeight' in record ? record.equalWeight : null
      if (second) {
        expect(scored.comparison?.dR, id).toBeCloseTo(second.d_cagr * 100, 2)
        expect(scored.comparison?.dD, id).toBeCloseTo(second.d_mdd * 100, 2)
        expect(scored.comparison?.pass, id).toBe(second.pass)
      }
      expect(scored.dR).toBeCloseTo(d_cagr * 100, 2)
      expect(scored.dD).toBeCloseTo(d_mdd * 100, 2)
      if (crisis2008 !== null) {
        expect(scored.worstDd2008Basis).toBe('crisis')
        expect(scored.worstDd2008).toBeCloseTo(crisis2008 * 100, 2)
      }
    }
    expect(worst2008Text(findCandidate('L-117', 'C1'))).toBe('2008 段最深 −45.3%')
    expect(findCandidate('L-117', 'C2')).toMatchObject({
      cagr: 6.2, mdd: -60.02, dR: -0.54, dD: -0.84, status: 'fail', retestStatus: 'pass',
      comparison: { kind: 'exposure', dR: -0.53, dD: -0.39, pass: false },
    })
    expect(OBJECTIVE.candidates.filter(c => c.retestStatus).map(c => [c.study, c.key])).toEqual([['L-117', 'C2']])
  })

  it('每个候选的状态都能从年化 / 回撤重算；Δ回撤 = |候选| − |基准|', () => {
    for (const x of OBJECTIVE.candidates) {
      expect(x.dR).toBeCloseTo(x.cagr - x.hold.cagr, 1)
      expect(x.dD).toBeCloseTo(Math.abs(x.mdd) - Math.abs(x.hold.mdd), 1)
      expect(x.retestStatus ?? x.status, `${x.study} ${x.key}`).toBe(judge(x.dR, x.dD))
    }
  })

  it('late-cycle 的变体归 L-016（不是 L-130）；预警候选只归属实际研究', () => {
    expect(OBJECTIVE.candidates.some(x => x.study.includes('（'))).toBe(false)
    expect(candidatesFor('L-016').map(x => x.key).sort()).toEqual(['K1', 'K2', 'K3', 'K4'])
    expect(candidatesFor('L-023').map(x => x.key)).toEqual(['W1', 'W2'])
    expect(entryObjective('L-023')?.passCount).toBe(0)
    expect(candidatesFor('L-024').map(x => x.key)).toEqual(['VA', 'VB'])
    expect(entryObjective('L-025')).toBeNull()
    expect(findCandidate('L-096', 'C2').label).toContain('春节')
    expect(findCandidate('L-082', 'C2').label).toContain('BIS')
    expect(findCandidate('L-092', 'C1').label).toContain('每日')
    expect(findCandidate('L-093', 'C2').label).toContain('信用')
    expect(findCandidate('L-130', 'C2').label).toContain('行业泡沫')
    expect(findCandidate('L-079', 'C1').comparison?.label).toContain('v2.2')
    expect(new Set(OBJECTIVE.candidates.map(c => c.study + '/' + c.key)).size).toBe(103)
  })

  it('最好的写法：先看状态，再看「年化多出 − 回撤加深」', () => {
    expect(entryObjective('L-077')).toMatchObject({ total: 2, passCount: 2 })
    expect(entryObjective('L-077')!.best.key).toBe('K2')
    expect(bestOf(candidatesFor('L-117'))!.key).toBe('C1')
    expect(entryObjective('FL-R1')).toBeNull()
  })

  it('关键数字：v2.2 压在护栏上，80% 上限被挡，L-077 K2 过线并写出 2008 读数', () => {
    const v22 = findCandidate('L-007', 'v22')
    expect([v22.dR, v22.dD, v22.status]).toEqual([-0.9, -22.25, 'pass'])
    expect(findCandidate('SPEC-CAP80', 'cap80')).toMatchObject({ status: 'guard', cagr: 9.08, mdd: -26.69, dR: -1.94, dD: -28.56 })
    expect(v22).toMatchObject({ cagr: 10.12, mdd: -33, worstDd2008: -21.15, before: { dR: -0.8 } })
    expect(v22.comparison?.kind).toBe('exposure')
    expect(findCandidate('L-078', 'R2').comparison).toMatchObject({ kind: 'rule', cagr: 10.18 })
    const k2 = findCandidate('L-077', 'K2')
    expect(pp(k2.dR)).toBe('+1.44')
    expect(pp(k2.dD)).toBe('−18.17')
    expect(worst2008Text(k2)).toBe('2008 段最深 −13.4%')
    expect(worst2008Text(findCandidate('L-096', 'C1'))).toBe('2008 段最深 −55.2%')
    expect(worst2008Text(findCandidate('L-098', 'C2'))).toBe('窗口不含 2008')
  })

  it('作者持仓：两种算法都不过线；危机回放与同时最深与审计输出一致；读数表按比例缩放', () => {
    const o = OBJECTIVE.owner
    expect(o.pricesAsOf).toBe('2026-12-04')
    expect([o.real.portfolio.cagr, o.real.portfolio.mdd, o.real.spy.cagr, o.real.spy.mdd]).toEqual([28.3, -43.6, 11.0, -24.5])
    expect([o.real.dR, o.real.dD, o.real.status]).toEqual([17.3, 19.1, 'fail'])
    expect([o.pureBeta.portfolio.cagr, o.pureBeta.portfolio.mdd, o.pureBeta.spy.cagr, o.pureBeta.spy.mdd]).toEqual([11.8, -66.4, 9.2, -55.2])
    expect(o.pureBeta.status).toBe('fail')
    expect(Object.fromEntries(o.crises.map(c => [c.id, c.mdd]))).toEqual({ gfc2008: -59.8, dotcom: -54.9, covid2020: -43.8, hike2022: -43.4 })
    expect(o.simultaneousWorst).toBe(-69.1)
    expect(stress.crises).toEqual(o.crises)
    const gfc = o.crises.find(c => c.id === 'gfc2008')!
    for (const r of o.sizing) expect(r.dd2008).toBeCloseTo((gfc.mdd * r.share) / o.riskyShare, 1)
    expect(o.riskyShare + o.cashWeight).toBeCloseTo(1, 4)
  })
})
