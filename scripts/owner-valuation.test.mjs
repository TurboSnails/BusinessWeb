import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { applyAdrProxy, buildItem, ownerCodes, spxFromHom } from './owner-valuation.mjs'

test('ownerCodes 读 OWNER_LINES 的全部代码，和真实文件一致', async () => {
  const src = await readFile(new URL('../src/features/investment-plan/ownerPortfolio.ts', import.meta.url), 'utf8')
  const codes = ownerCodes(src)
  assert.ok(codes.includes('AVGO'))
  assert.ok(codes.includes('RKLB'))
  assert.equal(new Set(codes).size, codes.length)
  const fake = "x\nexport const OWNER_LINES = [\n  { code: 'AAA', kind: 'crypto' },\n  { code: 'BRK.B', name: 'b' },\n]\nconst y = { code: 'ZZZ' }"
  assert.deepEqual(ownerCodes(fake), ['BRK.B'])
})

test('buildItem：正常、财报日已过、Yahoo 失败时保留上次', () => {
  const ok = buildItem({ price: 100, trailingEps: 5, forwardEps: -1, earningsStart: '2027-01-28', earningsEstimate: true }, null, '2026-12-14')
  assert.deepEqual(ok, { status: 'ok', price: 100, trailingEps: 5, forwardEps: -1, nextEarnings: '2027-01-28', nextEarningsEstimate: true })
  const past = buildItem({ price: 100, trailingEps: 5, forwardEps: 6, earningsStart: '2026-11-05', earningsEstimate: false }, null, '2026-12-14')
  assert.equal(past.nextEarnings, null)
  assert.equal(past.nextEarningsEstimate, null)
  const stale = buildItem({ error: 'boom' }, ok, '2026-12-15')
  assert.equal(stale.status, 'stale')
  assert.equal(stale.price, 100)
  assert.equal(buildItem(undefined, undefined, '2026-12-15').status, 'missing')
})

test('spxFromHom：取 current.trailing 与 forwardOwn，缺任一返回 null', () => {
  const body = { updated: '2026-12-13', current: { trailing: 24.31, forwardOwn: 16.57 }, trailing: [{ date: '2026-12-13', value: 24.31 }], forwardOwn: [{ date: '2026-12-12', value: 16.5 }] }
  assert.deepEqual(spxFromHom(body), { trailing: 24.31, forward: 16.57, trailingAsOf: '2026-12-13', forwardAsOf: '2026-12-12', updated: '2026-12-13' })
  assert.equal(spxFromHom({ current: { trailing: 24 } }), null)
  assert.equal(spxFromHom(null), null)
})

test('applyAdrProxy：ADR 用港股的盈利与财报日，按股数比例和汇率换成美元；缺港股或汇率时不动', () => {
  const proxy = { XADR: { hk: '0001.HK', ratio: 10 } }
  const raw = {
    XADR: { price: 80, trailingEps: 6, forwardEps: null, earningsStart: '2026-08-01', earningsEstimate: false, error: null },
    '0001.HK': { price: 62, trailingEps: 4.9, forwardEps: 5.0, earningsStart: '2027-03-20', earningsEstimate: true, error: null },
    'HKD=X': { price: 7.8, error: null },
  }
  const out = applyAdrProxy(raw, proxy)
  assert.equal(out.XADR.price, 80)
  assert.ok(Math.abs(out.XADR.trailingEps - (4.9 * 10) / 7.8) < 1e-9)
  assert.ok(Math.abs(out.XADR.forwardEps - (5.0 * 10) / 7.8) < 1e-9)
  assert.equal(out.XADR.earningsStart, '2027-03-20')
  assert.equal(out.XADR.earningsEstimate, true)
  assert.deepEqual(applyAdrProxy({ XADR: raw.XADR }, proxy).XADR, raw.XADR)
})
