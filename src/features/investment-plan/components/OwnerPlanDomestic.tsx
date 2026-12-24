// /invest/my-rules「只在境内买」：填多少钱，就把上面的方案换算成一笔一笔的金额。独立一块，不写回方案、规则信号或持仓。
import React, { useEffect, useState } from 'react'
import PlainFold from '../../../components/PlainFold'
import { TableWrap } from '../../../components/ui'
import { loadDataJson } from '../../../utils/dataJson'
import { BROAD_ETFS, CAPITAL_WAN, CBOND_COUNT, CBOND_LOT, DOMESTIC_CAPITAL, DOMESTIC_TIERS, PREMIUM_LINE, SP500_FUNDS, domesticAmounts, parseCapital, spPick, spPremiums, wan, type PremiumReading } from '../ownerPlanDomestic'
import { refillGap, type useRuleReadings } from './OwnerRulesCard'

const pct = (n: number): string => `${(n * 100).toFixed(1).replace('-', '−')}%`
const yuan = (n: number): string => `${Math.round(n).toLocaleString('zh-CN')} 元`
const line = `${PREMIUM_LINE * 100}%`
const CAPITAL_KEY = 'owner-plan-domestic-wan'
const readSaved = (): string => {
  try {
    const saved = localStorage.getItem(CAPITAL_KEY) ?? ''
    return parseCapital(saved) ? saved : String(DOMESTIC_CAPITAL / 10_000)
  } catch { return String(DOMESTIC_CAPITAL / 10_000) }
}

export function domesticPlain(premiums: PremiumReading[] | undefined): string {
  if (!premiums) return '正在看标普 500 基金现在贵不贵。'
  const pick = spPick(premiums)
  if (!pick) return '没读到标普 500 基金的价格，买之前先在券商软件里看。'
  return pick.premium <= PREMIUM_LINE ? `可以买标普 500 基金了，${pick.name}只贵 ${pct(pick.premium)}。`
    : `先不买标普 500 基金：最便宜的也贵了 ${pct(pick.premium)}，等降到 ${line} 以内。`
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
  const pick = premiums && spPick(premiums)
  const rows: { id: string; when: string; what: string; amount: string; note: string }[] = [
    { id: 'cash', when: '开始那天', what: '货币基金（如 511880、511990）', amount: yuan(a.parked), note: `等着买标普的 ${wan(a.parked - a.broad)}，加规则④的 ${wan(a.broad)}。` },
    { id: 'lowvol', when: '开始那天', what: '红利低波 ETF（512890）', amount: yuan(a.lowvol), note: '一次买完，一直持有。' },
    { id: 'cbond', when: '开始那天起，3 天内', what: `便宜的可转债 ${CBOND_COUNT} 只`, amount: bondsShort ? `先不买，${yuan(a.cbond)}放货币基金` : `每只约 ${yuan(a.cbondEach)}，共 ${yuan(a.cbond)}`, note: bondsShort ? `每只只能分到 ${yuan(a.cbondEach)}，不够买 1 手（约 ${yuan(CBOND_LOT)}）。总共约 ${wan(CBOND_LOT * CBOND_COUNT * 10)}以上才凑得齐 ${CBOND_COUNT} 只。` : '用上个月最后一个交易日的名单；1 手 10 张，取最接近的整手。之后每月换一次。' },
    { id: 'hold', when: `标普基金溢价降到 ${line} 以内`, what: '标普 500 基金，一直持有的部分', amount: yuan(a.hold), note: '从货币基金转出，买哪只看下面的表。' },
    { id: 'refill', when: '同一天', what: '标普 500 基金，按月调整的部分', amount: next ? yuan(a.refillStock) : gap ? '等新配置' : '等本月读数', note: next ? `按 ${month}的股票比例 ${Math.round(next.R2.eq * 100)}%；买的时候用当月比例。余下 ${wan(a.refillCash)}留在货币基金。` : gap ? `${gap}：股票 ${Math.round(readings.refill!.next!.R2.eq * 100)}%。不按它算金额。` : '按当月股票比例，见下表。' },
    { id: 'broad', when: '谁先出现买入信号，下一个交易日就买谁', what: `A 股四只 ETF：${BROAD_ETFS.map(e => `${e.name}（${e.code}）`).join('、')}`, amount: `每只 ${yuan(a.broadEach)}，共 ${yuan(a.broad)}`, note: '信号看上面第④条。从货币基金转出；出现卖出信号就卖，钱转回去。' },
  ]
  return (
    <PlainFold id="ip-owner-plan-domestic" title="只在境内买：每一笔买多少" plain={domesticPlain(premiums)} testId="ip-owner-plan-domestic">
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
      <h3 className="ip-h3">标普 500 基金现在贵不贵</h3>
      <p data-testid="ip-domestic-premium">{premiums === undefined ? '正在读取标普基金溢价…'
        : !pick ? '没有读到标普基金溢价，买之前在券商软件里看当天的数。'
          : pick.premium <= PREMIUM_LINE ? `可以买了：${pick.name}（${pick.code}）${pick.date} 收盘溢价 ${pct(pick.premium)}，在 ${line} 以内。`
            : `先不买，继续等。${pick.date} 收盘，最便宜的是${pick.name}（${pick.code}），溢价 ${pct(pick.premium)}，还没降到 ${line}。`}</p>
      {!!premiums?.length && <TableWrap label="标普 500 基金溢价">
        <table className="ip-table ip-premium-table" data-testid="ip-domestic-premium-table">
          <thead><tr><th scope="col">基金</th><th scope="col" className="ip-num">溢价</th><th scope="col" className="ip-num">每年费用</th></tr></thead>
          <tbody>{premiums.map(p => (
            <tr key={p.code}>
              <th scope="row">{p.name}<small>{p.code}{p.date !== premiums[0].date && ` · ${p.date}`}</small></th>
              <td className="ip-num">{pct(p.premium)}</td>
              <td className="ip-num">{SP500_FUNDS[p.code] ? `${SP500_FUNDS[p.code].fee}%` : '—'}</td>
            </tr>
          ))}</tbody>
        </table>
      </TableWrap>}
      <p className="ip-muted">溢价就是比它真正值的钱多付了多少。有 ETF 在 {line} 以内就买 ETF；只有易方达 LOF（161125）在 {line} 以内，也可以买它。它每天只成交一千多万元，金额大就分几天买。</p>
      <p className="rules-limit">标普没买之前，八成资金在货币基金里，不算照方案持仓，上面的历史收益和回撤都不适用；标普这段时间涨了就会少赚。</p>
      <h3 className="ip-h3">在哪里买，税差很多</h3>
      <ul className="ip-tax" data-testid="ip-domestic-tax">
        <li><b>在境内买基金：</b>卖出赚的钱，现在不收个人所得税。<a href="https://fgk.chinatax.gov.cn/zcfgk/c102416/c5202818/content.html" target="_blank" rel="noreferrer">税务总局 ↗</a></li>
        <li><b>自己开美股账户买：</b>赚的钱要交 20% 的税，第二年 3 月到 6 月自己去报。<a href="https://fgk.chinatax.gov.cn/zcfgk/c102416/c5207136/content.html" target="_blank" rel="noreferrer">税务总局 ↗</a></li>
        <li><b>美国遗产税：</b>不是美国人，人不在了，名下的美国股票和美国 ETF 超过 6 万美元就要申报，最高收 40%。<a href="https://www.irs.gov/individuals/international-taxpayers/some-nonresidents-with-us-assets-must-file-estate-tax-returns" target="_blank" rel="noreferrer">美国国税局 ↗</a> 中国不在能减免的国家名单里。<a href="https://www.irs.gov/businesses/small-businesses-self-employed/estate-gift-tax-treaties-international" target="_blank" rel="noreferrer">名单 ↗</a></li>
      </ul>
      <p className="ip-muted">所以这笔钱默认在境内买。溢价不超过 3% 时，多付的那点比税便宜。按 2026-12-24 查到的规定写，办之前再问一下懂税的人。</p>
      <details className="rules-plan-more">
        <summary>股票比例变了改多少、为什么等到 {line}、管理期货怎么办</summary>
        <TableWrap label="各档位境内金额">
          <table className="ip-table ip-stack-table ip-compact-cards" data-testid="ip-owner-plan-domestic-tiers">
            <thead><tr><th scope="col">股票比例</th><th scope="col" className="ip-num">标普合计</th><th scope="col" className="ip-num">留在货币基金</th></tr></thead>
            <tbody>{DOMESTIC_TIERS.map(t => {
              const x = domesticAmounts(t / 100, capital)
              return <tr key={t}><th scope="row">{t}%{t === 100 ? '（或第③条补仓生效）' : ''}</th><td className="ip-num" data-label="标普合计">{wan(x.spTotal)}</td><td className="ip-num" data-label="留在货币基金">{wan(x.refillCash)}</td></tr>
            })}</tbody>
          </table>
        </TableWrap>
        <p>2014 年以来每月定投博时标普 500 ETF，溢价超过 {line} 就暂停、降回来再补买，和照常买几乎打平，最长等过 6 个月。一次性买入差别更大：溢价超过 8% 时买，之后 12 个月平均因溢价回落少赚 9.5%，但只有 5 次。这一轮四只 ETF 从 2026 年 7 月起一直偏高，可能等得更久。</p>
        <p>易方达 LOF 的溢价这一年多大约只有 ETF 的一半，2026-09-15 还在 {line} 以内。代价是费用高一点、又留了 5% 左右现金：2024 到 2026 年净值比博时 ETF 少涨约 2.7%。所以 ETF 不贵时还是先选 ETF。</p>
        <p>场外标普 500 基金替代不了：2026-12-22 只有摩根标普 500A（017641）能买，每天限 1 元，其余都暂停申购。</p>
        <p>境内买不到 DBMF 和 KMLM，原来放管理期货的钱改放货币基金，慢熊里会比原方案多跌一些。</p>
        <p>金额没有扣佣金，也没有按 100 份整数倍取整。</p>
      </details>
    </PlainFold>
  )
}
