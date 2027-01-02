import { describe, expect, it } from 'vitest'
import { VERIFIED } from '../../pages/VerifiedStrategies.data'
import { realRegistry } from '../research-registry/realRegistry.fixture'
import { verifiedIssue } from './verified-evidence'

const { rows } = realRegistry
const changed = (key: string) => rows.map(r => r.key === key ? {...r, conclusion: r.conclusion + '（登记有更正）'} : r)

describe('通过检验页签的原判与复核依据', () => {
  it.each(VERIFIED)('$ledger 接受当前登记，主研究和公共复核改动后停用', ({ledger}) => {
    expect(verifiedIssue(ledger, rows)).toBeNull()
    for (const key of [ledger, 'L-128', 'L-142', 'L-157']) {
      expect(verifiedIssue(ledger, changed(key))).toContain(key)
      expect(verifiedIssue(ledger, rows.filter(r => r.key !== key))).toContain(key)
    }
  })

  it.each([
    ['L-012', ['L-037']],
    ['L-040', ['L-037','L-026']],
    ['L-074', ['L-078']],
    ['L-077', ['L-078']],
    ['L-079', ['L-096']],
    ['L-083', ['L-117']],
    ['L-086', ['L-055','L-078']],
    ['L-094', ['L-037','L-026','L-042','L-055','L-078']],
    ['L-099', ['L-092']],
    ['L-104', ['L-096']],
    ['L-107', ['L-037','L-026','L-042']],
    ['L-111', ['L-098']],
    ['L-133', ['L-096']],
    ['L-153', ['L-042']],
    ['L-125', []], // 市场雷达与三地四票的前推并非同一记录
  ] as const)('%s 只影响直接引用的页签', (key, affected) => {
    const updated = changed(key)
    const actual = VERIFIED.filter(({ledger}) => verifiedIssue(ledger, updated)).map(x => x.ledger)
    expect(actual.sort()).toEqual([...affected].sort())
  })

  it('不能用同编号副本、警告行或更换过来源的复核替代原文', () => {
    const row = rows.find(r => r.key === 'L-099')!
    for (const duplicate of [row, {...row, key:'L-099#2'}]) {
      expect(verifiedIssue('L-092', [...rows, duplicate])).toContain('L-099')
    }
    for (const patch of [{warnings:['待核对']}, {sourceSha256:'a'.repeat(64)}, {links:[]}]) {
      expect(verifiedIssue('L-092', rows.map(r => r === row ? {...r,...patch} : r))).toContain('L-099')
    }
    expect(verifiedIssue('L-099', rows)).toBeTruthy()
    expect(verifiedIssue('L-092#2', rows)).toBeTruthy()
  })
})
