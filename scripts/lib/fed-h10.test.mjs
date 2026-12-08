import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendAfter, fetchH10Since, H10_CURRENT_URL, h10ReleaseUrl, parseH10ReleaseDate, parseH10Row } from './fed-h10.mjs'

// 结构照抄美联储 H.10 网页（2026-12-07 当期页）的表格写法
const page = (release, heads, hk) => `<html><body>
<p>Release Date: ${release}</p>
<table><thead><tr>
<th id="a1" colspan="1">COUNTRY</th>
<th id="a2">CURRENCY</th>
${heads.map((h, i) => `<th id="a${i + 3}">      ${h} </th>`).join('\n')}
</tr></thead>
<tr><th id="r1" headers="a1"> *AUSTRALIA         </th><td headers="a2 a1 r1">DOLLAR   </td>${heads.map((_, i) => `<td headers="a${i + 3} a1 r1">0.66</td>`).join('')}</tr>
<tr><th id="r1" headers="a1">  HONG KONG         </th><td headers="a2 a1 r1">DOLLAR   </td>${hk.map((v, i) => `<td headers="a${i + 3} a1 r1">        ${v}</td>`).join('\n')}</tr>
</table></body></html>`

const CURRENT = page('December 7, 2026', ['Nov. 30', 'Dec. 1', 'Dec. 2', 'Dec. 3', 'Dec. 4'], ['7.8313', '7.8380', '7.8369', '7.8335', '7.8342'])
const PREVIOUS = page('November 30, 2026', ['Nov. 23', 'Nov. 24', 'Nov. 25', 'Nov. 26', 'Nov. 27'], ['7.8422', '7.8413', '7.8367', 'ND', '7.8282'])

test('parses release date and one country row; ND skipped', () => {
  assert.equal(parseH10ReleaseDate(CURRENT), '2026-12-07')
  assert.deepEqual(parseH10Row(PREVIOUS, 'HONG KONG'), [['2026-11-23', 7.8422], ['2026-11-24', 7.8413], ['2026-11-25', 7.8367], ['2026-11-27', 7.8282]])
  assert.deepEqual(parseH10Row(CURRENT, 'AUSTRALIA').length, 5)
})

test('January release carrying December dates gets previous year', () => {
  const jan = page('January 5, 2027', ['Dec. 29', 'Dec. 30', 'Dec. 31', 'Jan. 1', 'Jan. 2'], ['7.80', '7.81', '7.82', 'ND', '7.83'])
  assert.deepEqual(parseH10Row(jan, 'HONG KONG').map(r => r[0]), ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-02'])
})

test('missing row or header throws instead of returning empty', () => {
  assert.throws(() => parseH10Row(CURRENT, 'ATLANTIS'), /ATLANTIS/)
  assert.throws(() => parseH10ReleaseDate('<html></html>'), /发布日期/)
})

test('fetchH10Since walks back one release until it covers the gap', async () => {
  const seen = []
  const get = async url => {
    seen.push(url)
    if (url === H10_CURRENT_URL) return CURRENT
    if (url === h10ReleaseUrl('2026-11-30')) return PREVIOUS
    throw new Error('404')
  }
  const rows = await fetchH10Since(get, 'HONG KONG', '2026-11-23')
  assert.deepEqual(rows.map(r => r[0]), ['2026-11-24', '2026-11-25', '2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'])
  assert.deepEqual(seen, [H10_CURRENT_URL, h10ReleaseUrl('2026-11-30')])
  // FRED 已覆盖当期第一天之前：不再往回翻
  seen.length = 0
  assert.equal((await fetchH10Since(get, 'HONG KONG', '2026-11-30')).length, 4)
  assert.deepEqual(seen, [H10_CURRENT_URL])
})

test('appendAfter keeps FRED rows and only adds later dates', () => {
  assert.deepEqual(appendAfter([['2026-11-20', 7.837], ['2026-11-23', 7.8422]], [['2026-11-23', 9], ['2026-11-24', 7.8413]]),
    [['2026-11-20', 7.837], ['2026-11-23', 7.8422], ['2026-11-24', 7.8413]])
})
