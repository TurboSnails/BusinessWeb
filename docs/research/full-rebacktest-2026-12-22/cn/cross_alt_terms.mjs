// 质询 alt 第 1 项：对全部在交易的转债，跑前推脚本原函数 redeemPrice / callTrigger / bsTerms，再和 cross_alt_terms.py 的独立解析比。只读，不改脚本。
import { readFileSync, writeFileSync } from 'node:fs'
import { bsTerms, redeemPrice, callTrigger, couponRates } from '../../../../scripts/lib/cbond-bsdl-forward.mjs'
const [, , inp, out] = process.argv
const rows = JSON.parse(readFileSync(inp, 'utf8'))
writeFileSync(out, JSON.stringify(rows.map((r) => { const rates = couponRates(r.INTEREST_RATE_EXPLAIN); const p = redeemPrice(r.REDEEM_CLAUSE, rates), k = callTrigger(r.REDEEM_CLAUSE), t = bsTerms(r); return { code: r.SECURITY_CODE, R: p.price, Rparsed: p.parsed, K: k.trigger, Kparsed: k.parsed, years: t.years, maturity: t.maturity, rates } })))
