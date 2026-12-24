// /invest/my-rules「只在境内买」：填多少钱，就把上面的方案换算成一笔一笔的金额。独立一块，不写回方案、规则信号或持仓。
import React, { useEffect, useState } from 'react'
import { TableWrap } from '../../../components/ui'
import { loadDataJson } from '../../../utils/dataJson'
import { BROAD_ETFS, CAPITAL_WAN, CBOND_COUNT, CBOND_LOT, DOMESTIC_CAPITAL, DOMESTIC_TIERS, PREMIUM_LINE, domesticAmounts, parseCapital, spPremiums, wan, type PremiumReading } from '../ownerPlanDomestic'
import { refillGap, type useRuleReadings } from './OwnerRulesCard'

const yuan = (n: number): string => `${Math.round(n).toLocaleString('zh-CN')} 元`
const line = `${PREMIUM_LINE * 100}%`
const CAPITAL_KEY = 'owner-plan-domestic-wan'
const readSaved = (): string => {
  try {
    const saved = localStorage.getItem(CAPITAL_KEY) ?? ''
    return parseCapital(saved) ? saved : String(DOMESTIC_CAPITAL / 10_000)
  } catch { return String(DOMESTIC_CAPITAL / 10_000) }
}

export function OwnerPlanDomestic({ readings, fetcher }: { readings: Pick<ReturnType<typeof useRuleReadings>, 'signals' | 'refill'>; fetcher?: typeof fetch }): JSX.Element {
  const [premiums, setPremiums] = useState<PremiumReading[]>()
  const [text, setText] = useState(readSaved)
  const typed = parseCapital(text)
  const capital = typed ?? DOMESTIC_CAPITAL
  const change = (value: string): void => {
    setText(value)
    // 只存在这台设备上；存不了也不影响计算
    if (parseCapital(value)) try { localStorage.setItem(CAPITAL_KEY, value.trim()) } catch { /* 无痕模式 */ }
  }
  useEffect(() => {
    let alive = true
    loadDataJson<unknown>('qdii-funds.json', { fetcher, timeoutMs: 15_000 })
      .then(body => { if (alive) setPremiums(spPremiums(body)) })
      .catch(() => { if (alive) setPremiums([]) })
    return () => { alive = false }
  }, [fetcher])
  const stale = readings.signals.find(s => s.id === 'rule-refill')?.tone === 'muted'
  const gap = readings.refill?.next ? refillGap(readings.refill) : null
  const next = stale || gap ? undefined : readings.refill?.next
  const a = domesticAmounts(next?.R2.eq ?? 1, capital)
  const bondsShort = a.cbondEach < CBOND_LOT
  const month = next ? `${next.t.slice(0, 4)} 年 ${Number(next.t.slice(5, 7))} 月` : ''
  const best = premiums?.[0]
  const rows: { id: string; when: string; what: string; amount: string; note: string }[] = [
    { id: 'cash', when: '开始那天', what: '货币基金（如 511880、511990）', amount: yuan(a.parked), note: `等着买标普的 ${wan(a.parked - a.broad)}，加规则④的 ${wan(a.broad)}。` },
    { id: 'lowvol', when: '开始那天', what: '红利低波 ETF（512890）', amount: yuan(a.lowvol), note: '一次买完，一直持有。' },
    { id: 'cbond', when: '开始那天起，3 天内', what: `可转债双低 ${CBOND_COUNT} 只`, amount: bondsShort ? `先不买，${yuan(a.cbond)}放货币基金` : `每只约 ${yuan(a.cbondEach)}，共 ${yuan(a.cbond)}`, note: bondsShort ? `每只只能分到 ${yuan(a.cbondEach)}，不够买 1 手（约 ${yuan(CBOND_LOT)}）。总共约 ${wan(CBOND_LOT * CBOND_COUNT * 10)}以上才凑得齐 ${CBOND_COUNT} 只。` : '用上个月最后一个交易日的名单；1 手 10 张，取最接近的整手。之后每月换一次。' },
    { id: 'hold', when: `标普 ETF 溢价降到 ${line} 以内`, what: '标普 500 ETF，一直持有的部分', amount: yuan(a.hold), note: '从货币基金转出，买当天溢价最低的一只。' },
    { id: 'refill', when: '同一天', what: '标普 500 ETF，规则③的部分', amount: next ? yuan(a.refillStock) : gap ? '等新配置' : '等本月读数', note: next ? `按 ${month}的股票比例 ${Math.round(next.R2.eq * 100)}%；买的时候用当月比例。余下 ${wan(a.refillCash)}留在货币基金。` : gap ? `${gap}：股票 ${Math.round(readings.refill!.next!.R2.eq * 100)}%。不按它算金额。` : '按当月股票比例，见下表。' },
    ...BROAD_ETFS.map(e => ({ id: e.code, when: '牛市里出现金叉，下一个交易日', what: `${e.name} ETF（${e.code}）`, amount: yuan(a.broadEach), note: '从货币基金转出；死叉就卖，钱转回去。' })),
  ]
  return (
    <section className="ip-owner-plan-domestic" aria-labelledby="ip-owner-plan-domestic-title" data-testid="ip-owner-plan-domestic">
      <div className="rules-head"><h2 id="ip-owner-plan-domestic-title" className="ip-h2">只在境内买：每一笔买多少</h2></div>
      <div className="ip-capital">
        <label htmlFor="ip-capital-input">一共打算投</label>
        <input id="ip-capital-input" type="text" inputMode="decimal" value={text} aria-invalid={!typed} aria-describedby="ip-capital-note" onChange={e => change(e.target.value)} />
        <span>万元</span>
      </div>
      <p id="ip-capital-note" className="ip-muted" role="status">{typed ? '改这个数，下面每一笔跟着变。只存在这台设备上，不会下单。' : `请填 ${CAPITAL_WAN.min} 到 ${CAPITAL_WAN.max} 之间的数字，下面先按 100 万算。`}</p>
      <TableWrap label="境内逐笔金额">
        <table className="ip-table ip-stack-table" data-testid="ip-owner-plan-domestic-table">
          <thead><tr><th scope="col">买什么</th><th scope="col">什么时候</th><th scope="col" className="ip-num">金额</th><th scope="col">说明</th></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.id}>
              <th scope="row">{r.what}</th>
              <td data-label="什么时候">{r.when}</td>
              <td className="ip-num" data-label="金额">{r.amount}</td>
              <td data-label="说明">{r.note}</td>
            </tr>
          ))}</tbody>
        </table>
      </TableWrap>
      <p data-testid="ip-domestic-premium">{premiums === undefined ? '正在读取标普 ETF 溢价…'
        : !best ? '没有读到标普 ETF 溢价，买之前在券商软件里看当天的数。'
          : `${best.date} 收盘，溢价最低的是${best.name}（${best.code}）${(best.premium * 100).toFixed(1)}%，${best.premium <= PREMIUM_LINE ? `在 ${line} 以内，可以买` : `高于 ${line}，先不买`}。`}</p>
      <p className="rules-limit">标普没买之前，八成资金在货币基金里，不算照方案持仓，上面的历史收益和回撤都不适用；标普这段时间涨了就会少赚。</p>
      <details className="rules-plan-more">
        <summary>股票比例变了改多少、为什么等到 {line}、管理期货怎么办</summary>
        <TableWrap label="各档位境内金额">
          <table className="ip-table ip-stack-table ip-compact-cards" data-testid="ip-owner-plan-domestic-tiers">
            <thead><tr><th scope="col">规则③股票比例</th><th scope="col" className="ip-num">标普合计</th><th scope="col" className="ip-num">规则③留在货币基金</th></tr></thead>
            <tbody>{DOMESTIC_TIERS.map(t => {
              const x = domesticAmounts(t / 100, capital)
              return <tr key={t}><th scope="row">{t}%{t === 100 ? '（或谷底回补生效）' : ''}</th><td className="ip-num" data-label="标普合计">{wan(x.spTotal)}</td><td className="ip-num" data-label="规则③留在货币基金">{wan(x.refillCash)}</td></tr>
            })}</tbody>
          </table>
        </TableWrap>
        <p>2014 年以来每月定投标普 ETF，溢价超过 {line} 就暂停、降回来再补买，和照常买几乎打平，最长等过 6 个月。一次性买入差别更大：溢价超过 8% 时买，之后 12 个月平均因溢价回落少赚 9.5%，但只有 5 次。这一轮从 2026 年 7 月起一直偏高，可能等得更久。</p>
        <p>场外标普 500 基金替代不了：2026-12-22 只有摩根标普 500A（017641）能买，每天限 1 元，其余都暂停申购。</p>
        <p>境内买不到 DBMF 和 KMLM，规则③里放管理期货的钱改放货币基金，慢熊里会比原方案多跌一些。</p>
        <p>金额没有扣佣金，也没有按 100 份整数倍取整。</p>
      </details>
    </section>
  )
}
