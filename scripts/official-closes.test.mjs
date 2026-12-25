import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeClosingTail, treasuryRows } from '../server/officialCloses.mjs'

test('财政部只补晚到的交易日，FRED 更新后自动替换', () => {
  const xml = '<entry><d:NEW_DATE>2026-12-24T00:00:00</d:NEW_DATE><d:TC_10YEAR>2.87</d:TC_10YEAR><d:TC_5YEAR>2.4</d:TC_5YEAR></entry>'
  const tail = treasuryRows(xml, 'DFII10')
  assert.deepEqual(tail, [['2026-12-24', 2.87]])
  assert.deepEqual(treasuryRows(xml, 'DGS10'), [])
  const original = [['2026-12-23', 2.86]]
  assert.deepEqual(mergeClosingTail(original, tail, '2026-12-24'), [...original, ...tail])
  assert.deepEqual(mergeClosingTail([...original, ['2026-12-24', 2.88]], tail, '2026-12-24'), [...original, ['2026-12-24', 2.88]])
  assert.deepEqual(mergeClosingTail(original, tail, '2026-12-23'), original)
})

test('Cboe 补同一日收盘，收盘未到和空值不入库', async () => {
  const { supplementCloses } = await import('../server/officialCloses.mjs')
  const primary = [['2026-12-23', 15.68]]
  const read = async () => 'DATE,OPEN,HIGH,LOW,CLOSE\n12/23/2026,1,1,1,99\n12/24/2026,1,1,1,14.82\n12/25/2026,1,1,1,\n'
  assert.deepEqual(await supplementCloses(primary, 'VIXCLS', '2026-12-24', { read }), [...primary, ['2026-12-24', 14.82]])
})
