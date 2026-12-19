import assert from 'node:assert/strict'
import test from 'node:test'
import { parseCreditYear } from './cn-market-credit.mjs'

const table = rows => rows.map(cells => '<tr>'+cells.map(v => '<td>'+v+'</td>').join('')+'</tr>').join('')
const flow = table([['社会融资规模增量统计表'],['单位：亿元'],['2026.01','15321'],['2026.02','-120'],['2026.03','']])
const loans = table([
  ['金融机构人民币信贷收支表'],['','单位：亿元'],['项目','2026.01','2026.02'],
  ['1.住户贷款'],['短期贷款','15','30'],['中长期贷款','100.56','101'],
  ['2.企（事）业单位贷款'],['中长期贷款','1234','1245'],
])
test('月表按月份和贷款部门配对，排除空白未来月份', () => {
  assert.deepEqual(parseCreditYear(flow,loans,2026),[['2026-01',15321,1234,100.56],['2026-02',-120,1245,101]])
})
test('拒绝错表、错误单位、缺月及空值', () => {
  for (const invalid of [loans.replace('人民币','本外币'),loans.replace('亿元','万元'),loans.replace('2026.01','2026.03'),loans.replace('1234','')]) {
    assert.throws(()=>parseCreditYear(flow,invalid,2026))
  }
})
