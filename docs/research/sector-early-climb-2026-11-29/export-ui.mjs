#!/usr/bin/env node
// 从 L-065 results.json 抽出研究中页要展示的数字。
// 用法：node docs/research/sector-early-climb-2026-11-29/export-ui.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = p => fileURLToPath(new URL(p, import.meta.url))
const d = JSON.parse(readFileSync(here('./results.json'), 'utf8'))
const S = ['sharpe', 'cagr', 'vol', 'maxDd']
const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k]]))
const slim = k => {
  const m = d.main[k]
  return {
    cand: pick(m.vsEW.full.cand, S),
    ew: pick(m.vsEW.full.bench, S),
    mkt: pick(m.vsMKT.full.bench, S),
    s1: pick(m.vsS1.full.bench, S),
    dS: {
      full: m.vsEW.full.dS,
      half1: m.vsEW.half1.dS,
      half2: m.vsEW.half2.dS,
      post2000: m.vsEW.post2000.dS,
      post2011: m.vsEW.post2011.dS,
      mktFull: m.vsMKT.full.dS,
      mktPost2000: m.vsMKT.post2000.dS,
      mktPost2011: m.vsMKT.post2011.dS,
      vsS1Full: m.vsS1.full.dS,
      vsS1Post2000: m.vsS1.post2000.dS,
      vsS1Post2011: m.vsS1.post2011.dS,
      delay: m.delay.dS,
      etfEw: m.etf.vsEW9.full.dS,
      etfSpy: m.etf.vsSPY.full.dS,
      etfSpyPost2011: m.etf.vsSPY.post2011.dS,
    },
    turnover: m.turnoverPerYear,
    avgEligible: m.meta.avgEligible,
    avgFill: m.avgFillHold,
    pHolm: m.placebo.pHolm,
    gates: m.gates,
    gatesPassCount: m.gatesPassCount,
    current: m.current,
    currentEtf: m.etf.current,
  }
}
const out = {
  generatedFrom: 'docs/research/sector-early-climb-2026-11-29/results.json',
  note: '探索，不判定',
  main: { E1: slim('E1'), E2: slim('E2') },
  S1ref: {
    dS: {
      full: d.S1ref.vsEW.full.dS,
      post2000: d.S1ref.vsEW.post2000.dS,
      post2011: d.S1ref.vsEW.post2011.dS,
    },
    sharpe: d.S1ref.vsEW.full.cand.sharpe,
    turnover: d.S1ref.turnoverPerYear,
  },
  explore: {
    E1_noMA: d.explore.E1_noMA.vsEW.full.dS,
    E1_deltaMom: d.explore.E1_deltaMom.vsEW.full.dS,
    E2_rank12ge4: d.explore.E2_rank12ge4.vsEW.full.dS,
    E1_top2: d.explore.E1_top2.vsEW.full.dS,
    cost0: { E1: d.explore['cost0.0'].E1.full.dS, E2: d.explore['cost0.0'].E2.full.dS },
    cost03: { E1: d.explore['cost0.003'].E1.full.dS, E2: d.explore['cost0.003'].E2.full.dS },
  },
}
writeFileSync(here('../../../src/features/strategy-lab/data/sector-early-climb.json'), JSON.stringify(out, null, 2) + '\n')
console.log('已写 src/features/strategy-lab/data/sector-early-climb.json')
