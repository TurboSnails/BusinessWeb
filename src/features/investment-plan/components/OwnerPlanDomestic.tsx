// /invest/my-rules「只在境内买」：填多少钱，就把上面的方案换算成一笔一笔的金额。独立一块，不写回方案、规则信号或持仓。
import React, { useEffect, useState } from 'react'
import { Details } from '../../../components/ui/Details'
import { Link } from 'react-router-dom'
import { beijingDate, bondWindowText, domesticBondList, nextBuyDay } from '../../cbond-guide/model'
import { alertsSchema, forwardSchema } from '../../cbond-guide/types'
import { allowSimulation, reviewMessage } from '../../strategy-guide/forwardEvidence'
import { useMinuteClock } from '../../../utils/useMinuteClock'
import { useRuleFile } from './refillReading'
import { monthDay } from '../../../utils/monthDay'
import { PURCHASES, useDomesticProgress, type Purchase } from '../domesticProgress'
import PlainFold from '../../../components/PlainFold'
import { TableWrap } from '../../../components/ui'
import { loadSpFunds } from '../loadSpFunds'
import { BROAD_ETFS, CAPITAL_WAN, CASH_LOT, CBOND_COUNT, CBOND_LOT, DOMESTIC_CAPITAL, DOMESTIC_TIERS, FALLBACK, FALLBACK_REVIEW_NOTE, PREMIUM_LINE, SP500_FUNDS, cautiousShare, domesticAmounts, holdQuote, limitText, longHoldProgress, parseCapital, OLD_PREMIUM, premiumDate, premiumState, spActionPremiums, wan, type HoldProgress, type PremiumReading } from '../ownerPlanDomestic'
import { refillGap, type useRuleReadings } from './OwnerRulesCard'

const pct = (n: number): string => `${(n * 100).toFixed(1).replace('-', '−')}%`
const yuan = (n: number): string => `${Math.round(n).toLocaleString('zh-CN')} 元`
const line = `${PREMIUM_LINE * 100}%`
const fallbackLine = `${FALLBACK.line * 100}%`
const fallbackMonth = FALLBACK.from.slice(0, 7)
const pausedHold = ({ state }: HoldProgress) => state !== 'waiting' && state !== 'eligible'
const remainingText = ({ used, remaining }: HoldProgress) => used ? `长期那份剩余 ${remaining} 份` : '长期那份'

export function domesticPlain(premiums: PremiumReading[] | undefined, now = new Date(), hold?: HoldProgress): string {
  const day = beijingDate(now)
  const progress = hold ?? longHoldProgress(day, false, DOMESTIC_CAPITAL, [])
  if (pausedHold(progress)) return progress.reason
  if (!premiums) return '正在看标普 500 基金现在贵不贵。'
  const { pick, old } = premiumState(premiums, now)
  if (old) return OLD_PREMIUM
  if (!pick) return '没读到标普 500 基金的价格，等本月报价可核对后再看。'
  const quote = holdQuote(pick, day, progress)
  if (quote === 'installment') return `标普 500 基金贵 ${pct(pick.premium)}：核对后备条件后，本月最多一份。`
  if (quote === 'regular') return `${progress.used ? '可核对' + remainingText(progress) : '可以买标普 500 基金了'}，${pick.name} 只贵 ${pct(pick.premium)}。`
  return day >= FALLBACK.from && pick.date.slice(0, 7) !== day.slice(0, 7) ? '等待本月有效报价。'
    : `先不买标普 500 基金：最便宜的也贵了 ${pct(pick.premium)}，等溢价降下来。`
}

function Tick({ on, label, name, flip }: { on: boolean; label: string; name: string; flip: () => void }): JSX.Element {
  return <label className="ip-bought"><input type="checkbox" checked={on} onChange={flip} aria-label={label} />{name}</label>
}

type PlanReadings = Pick<ReturnType<typeof useRuleReadings>, 'signals' | 'refill' | 'reviews' | 'entry' | 'attempt' | 'forward' | 'broad' | 'outlook' | 'periodNotice' | 'issues'>

const domesticTitle = '只在境内买：每一笔买多少'

function InstallmentRecords({ progress, day, capital, installments, toggleInstallment, resetInstallments }: Pick<ReturnType<typeof useDomesticProgress>, 'installments' | 'toggleInstallment' | 'resetInstallments'> & {
  progress: HoldProgress; day: string; capital: number | null
}) {
  const month = day.slice(0, 7)
  const [selected, setSelected] = useState('')
  const [resetFailed, setResetFailed] = useState(false)
  if (month < fallbackMonth && installments?.length === 0) return null
  const entryMonth = selected || month
  const canRecord = month >= fallbackMonth && installments !== null && installments.length < FALLBACK.parts &&
    progress.state !== 'review' && progress.state !== 'complete' && capital !== null &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(entryMonth) && entryMonth >= fallbackMonth && entryMonth <= month &&
    !installments.some(entry => entry.month === entryMonth)
  return <section aria-labelledby="ip-domestic-installments-title" data-testid="ip-domestic-installments">
    <h3 className="ip-h3" id="ip-domestic-installments-title">长期标普分批成交记录</h3>
    <p>每个自然月最多记一份，共 {FALLBACK.parts} 份。请在实际成交后记录，仅保存在本机。</p>
    {installments === null ? <>
      <p role="status">本机分批记录无法读取，请先核对实际成交。</p>
      <button type="button" onClick={() => {
        if (window.confirm('先在本机备份原始记录，再重置分批记录？')) setResetFailed(!resetInstallments())
      }}>在本机备份并重置分批记录</button>
      {resetFailed && <p role="status">本机备份失败，仍需核对原记录。</p>}
    </> : <>
      <p aria-live="polite">已记录 {installments.length} 份，剩余 {progress.remaining} 份。{progress.reason}</p>
      {installments.length > 0 && <ul>{installments.map(({ month }) => (
        <li key={month}>{month} · 已记录一份 <button type="button" onClick={() => toggleInstallment(month)} aria-label={`撤销 ${month} 的记录`}>撤销</button></li>
      ))}</ul>}
      {month >= fallbackMonth && installments.length < FALLBACK.parts && progress.state !== 'complete' && <div>
        <label htmlFor="ip-installment-month">实际成交月份</label>
        <input id="ip-installment-month" type="month" min={fallbackMonth} max={month} value={entryMonth} onChange={event => setSelected(event.target.value)} />
        <button type="button" disabled={!canRecord} onClick={() => toggleInstallment(entryMonth)}>记一份已成交</button>
      </div>}
    </>}
  </section>
}

export function OwnerPlanDomestic({ readings, fetcher }: { readings: PlanReadings; fetcher?: typeof fetch }): JSX.Element {
  const [premiums, setPremiums] = useState<PremiumReading[]>()
  const { saved, changeCapital, bought, toggle, held, toggleHeld, installments, holdProgress, toggleInstallment, resetInstallments } = useDomesticProgress()
  const text = saved ?? String(DOMESTIC_CAPITAL / 10_000)
  const typed = parseCapital(text)
  const now = useMinuteClock()
  const day = beijingDate(now)
  const progress = holdProgress(day)
  const installmentRecords = <InstallmentRecords day={day} progress={progress} capital={typed} installments={installments} toggleInstallment={toggleInstallment} resetInstallments={resetInstallments} />
  const buyDay = nextBuyDay(now)
  const { reviews, entry, forward, attempt } = readings
  const planIssue = readings.issues.plan
  const alerts = useRuleFile<unknown>(planIssue ? null : 'cbond-guide/alerts.json', fetcher, attempt)
  useEffect(() => {
    setPremiums(undefined)
    if (planIssue) return
    let alive = true
    loadSpFunds({ fetcher, fresh: attempt > 0, timeoutMs: 15_000 })
      .then(body => { if (alive) setPremiums(spActionPremiums(body)) })
      .catch(() => { if (alive) setPremiums([]) })
    return () => { alive = false }
  }, [fetcher, attempt, planIssue])
  if (planIssue) return (
    <PlainFold id="ip-owner-plan-domestic" title={domesticTitle} plain="方案金额暂停，点开看原因和本机记录。" testId="ip-owner-plan-domestic">
      <p role="status">暂停展示境内配置金额。{planIssue}。</p>
      <p>已有持仓先<Link to="/invest/cbond-double-low-guide">核对转债强赎公告和信用风险</Link>。</p>
      <fieldset>
        <legend>本机成交记录</legend>
        {(Object.keys(PURCHASES) as Purchase[]).map(id => <Tick key={id} on={bought.includes(id)} label={PURCHASES[id] + '买好了'} name={PURCHASES[id]} flip={() => toggle(id)} />)}
      </fieldset>
      <fieldset>
        <legend>A 股宽基持仓记录</legend>
        {BROAD_ETFS.map(e => <Tick key={e.code} on={held.includes(e.code)} label={`拿着${e.name}`} name={`拿着 ${e.name}`} flip={() => toggleHeld(e.code)} />)}
      </fieldset>
      {installmentRecords}
    </PlainFold>
  )
  // 名单与前推判词必须来自同一份账本。已有持仓的公告在暂停新增时仍然可看。
  const list = domesticBondList(forwardSchema.safeParse(forward).data ?? null, alertsSchema.safeParse(alerts).data ?? null, now)
  const stale = readings.signals.find(s => s.id === 'rule-refill')?.tone === 'muted'
  const gap = readings.refill?.next ? refillGap(readings.refill, now) : readings.periodNotice
  const next = !allowSimulation(reviews.refill) || stale || gap ? undefined : readings.refill?.next
  const a = domesticAmounts(next?.R2.eq ?? 1, typed ?? 0)
  const bondsShort = a.cbondEach < CBOND_LOT
  const month = next ? `${next.t.slice(0, 4)} 年 ${Number(next.t.slice(5, 7))} 月` : ''
  const { pick, old, reference } = premiumState(premiums ?? [], now)
  const quote = holdQuote(pick, day, progress)
  const cheap = quote === 'regular'
  const partNow = quote === 'installment'
  const holdPaused = pausedHold(progress)
  const waitForMonth = day >= FALLBACK.from && pick?.date.slice(0, 7) !== day.slice(0, 7)
  const holdAmount = progress.used ? a.hold * progress.remaining / FALLBACK.parts : a.hold
  const holdAction = progress.used ? `核对剩余 ${progress.remaining} 份` : '现在就可以买'
  const holdSchedule = holdPaused ? '按成交记录核对' : old ? OLD_PREMIUM
    : partNow ? '先核对本月后备条件' : cheap ? holdAction
      : waitForMonth ? '等本月有效报价'
        : `标普基金溢价降到 ${line} 以内。${monthDay(FALLBACK.from)}起也可以分月核对，看下面的后备办法`
  // 月底很可能降档时，按月那份先按较低的比例买
  const careful = next ? cautiousShare(readings.outlook, next.refill === 1) : null
  const lower = careful && next && careful.share < next.R2.eq ? careful.share : null
  const refillNow = lower === null ? a.refillStock : domesticAmounts(lower, typed ?? 0).refillStock
  const cashLots = Math.floor(a.parked / CASH_LOT)
  const priceOf = (code: string) => readings.broad?.items.find(i => i.code === code)?.close
  const tooSmall = BROAD_ETFS.filter(e => a.broadEach < (priceOf(e.code) ?? 0) * 100)
  const simulateBond = allowSimulation(reviews.cbond) && entry.state === '模拟' && !list.preview && !!list.count
  const bondReview = allowSimulation(reviews.cbond) ? entry.action : reviewMessage(reviews.cbond) + '。暂停新增和换仓。'
  // 两个前推项目只列模拟，不进入实际成交队列。
  const whenToBuy = {
    cash: '开始那天就买', lowvol: '开始那天就买',
    hold: cheap ? holdAction : partNow ? '核对本月后备条件，最多 1 份'
      : day >= FALLBACK.from ? holdSchedule : `等标普基金溢价降到 ${line} 以内`,
  }
  const nextPurchase = (['cash', 'lowvol', 'hold'] as const).find(id => !bought.includes(id) && (id !== 'hold' || !holdPaused))
  const rows: { id: Purchase | 'broad'; when: string; what: string; amount: string; note: React.ReactNode }[] = [
    { id: 'cash', when: '开始那天', what: '货币基金（如 511880、511990）', amount: cashLots ? yuan(a.parked) : '不够买 1 手，先留在账户', note: <>
      等着买标普的 {wan(a.parked - a.broad)}，加规则④的 {wan(a.broad)}。{cashLots > 0 && `1 手约 1 万元，大约买 ${cashLots} 手，零头留在账户。`}
      {/* 银华基金 2026-12-24 分红公告：每 10 份派 10.562 元，12-29 除息，场内 01-04 到账；基金合同规定每年分红一次 */}
      <p>{beijingDate(now) <= '2027-01-04' ? '511880 在 12 月 29 日分红。那天价格会少约 1 元，这笔钱 1 月 4 日到你的账户，不是亏钱。' : '511880 每年年底分红一次。那天价格会少一截，钱会到你的账户，不是亏钱。'}</p>
    </> },
    { id: 'lowvol', when: '开始那天', what: '红利低波 ETF（512890）', amount: yuan(a.lowvol), note: '一次买完，一直持有。' },
    { id: 'cbond', when: simulateBond ? '模拟窗口，' + bondWindowText(now) : '先核对资料', what: '便宜的可转债',
      amount: bondsShort ? `先不买，${yuan(a.cbond)}放货币基金`
        : !simulateBond ? `暂不买，预留 ${yuan(a.cbond)}`
        : `模拟每只约 ${yuan(a.cbondEach)}，预算 ${yuan(a.cbond)}`,
      note: <>
        {simulateBond && list.rank && <p>{monthDay(list.rank)}的新名单里，通过名单核查的有 {list.count} 只。</p>}
        {list.excluded.map(text => <p key={text}>{text}</p>)}
        <Link to="/invest/cbond-double-low-guide">{simulateBond ? '核对模拟名单' : '去可转债页核对公告'}</Link>。
        <p>{!simulateBond && entry.state === '模拟' && '等待当期名单和公告核查。'}未分配的部分保留现金。</p>
        <p>{bought.includes('cbond') && '已有持仓先查强赎与信用风险。'}{bondReview}</p>
        <p>先开券商权限。一般要有 10 万元、做股票满 2 年。</p>
        <p>没有权限，这笔钱留在货币基金。</p>
        {bondsShort && <p>每只不够买 1 手。总共约 {wan(CBOND_LOT * CBOND_COUNT * 10)}以上才凑得齐 {CBOND_COUNT} 只。</p>}
      </> },
    { id: 'hold', when: holdSchedule, what: '标普 500 基金，一直持有的部分',
      amount: progress.state === 'review' ? '待复核' : progress.state === 'complete' ? '已记录买齐'
        : progress.state === 'recorded' ? `剩余 ${progress.remaining} 份待核对` : partNow ? yuan(a.hold / FALLBACK.parts) : yuan(holdAmount),
      note: holdPaused ? progress.reason : <>{progress.used ? `已记录 ${progress.used} 份。` : '从货币基金转出，基金溢价看下面的表。'}{next && !progress.used && !partNow && <p>美元兑人民币每跌 10%，买足 {wan(a.spTotal)}标普约少 {wan(a.spTotal * 0.1)}，不换档。</p>}</> },
    { id: 'refill', when: next ? '仅作当月模拟' : '暂停调整', what: '标普 500 基金，按月调整的部分', amount: next ? yuan(refillNow) : gap ? '等新配置' : '等本月读数', note: next && lower !== null ? `按较低的 ${Math.round(lower * 100)}% 模拟。月底比例可能从 ${Math.round(next.R2.eq * 100)}% 降到 ${Math.round(lower * 100)}%，${careful!.ready}核对结果，差额 ${wan(a.refillStock - refillNow)}。`
      : next ? `${month}模拟配置 ${Math.round(next.R2.eq * 100)}% 标普。余下 ${wan(a.refillCash)}留在货币基金。` : gap || (allowSimulation(reviews.refill) ? '等待当月有效配置。' : reviewMessage(reviews.refill)) },
    { id: 'broad', when: '谁先出现买入信号，下一个交易日就买谁', what: `A 股四只 ETF：${BROAD_ETFS.map(e => `${e.name}（${e.code}）`).join('、')}`, amount: `每只 ${yuan(a.broadEach)}，共 ${yuan(a.broad)}`, note: <>信号看上面第④条。从货币基金转出；出现卖出信号就卖，钱转回去。{tooSmall.length > 0 && <p>{tooSmall.map(e => e.name).join('、')} 不够买 1 手，那份先留在货币基金。</p>}</> },
  ]
  return (
    <PlainFold id="ip-owner-plan-domestic" title={domesticTitle} plain={typed === null ? '先填本金，再看每笔金额。' : domesticPlain(premiums, now, progress)} testId="ip-owner-plan-domestic">
      <div className="ip-capital">
        <label htmlFor="ip-capital-input">一共打算投</label>
        <input id="ip-capital-input" type="text" inputMode="decimal" value={text} aria-invalid={!typed} aria-describedby="ip-capital-note" onChange={e => changeCapital(e.target.value)} />
        <span>万元</span>
      </div>
      <p>只填好几年都用不到的钱：先留够应急的钱，借来的钱也不算。<Link to="/invest/start#start-emergency-title">算算要留多少</Link></p>
      <p id="ip-capital-note" className="ip-muted" role="status">{typed
        ? saved === null ? '下面是按 100 万元举的例子，改成自己的数。' : '金额和勾选只存在这台设备上。'
        : `先填本金，请填 ${CAPITAL_WAN.min} 到 ${CAPITAL_WAN.max} 万元。`}</p>
      {installmentRecords}
      {typed !== null && <>
      <p><b>下一个能买的日子：{buyDay
        ? `${buyDay === beijingDate(now) ? '今天，' : ''}${monthDay(buyDay)}（周${'日一二三四五六'[new Date(buyDay).getUTCDay()]}）`
        : '等交易日历更新'}</b></p>
      <p aria-live="polite">前 5 笔买好了 {bought.length} 笔。{nextPurchase ? `下一笔：${PURCHASES[nextPurchase]}，${whenToBuy[nextPurchase]}。` : '其余按月配置和转债只作模拟，不列为下一笔。'}{held.length > 0 && `A 股四只拿着 ${held.length} 只。`}</p>
      {saved === null && <p>成交后再勾，只记在这台设备上。</p>}
      {held.length > 0 && <p>A 股基金卖掉以后，把「拿着」的勾去掉。</p>}
      <TableWrap label="境内逐笔金额">
        <table className="ip-table ip-stack-table ip-buy-table" data-testid="ip-owner-plan-domestic-table">
          <thead><tr><th scope="col">买什么</th><th scope="col">什么时候</th><th scope="col" className="ip-num">金额</th><th scope="col">说明</th><th scope="col">成交记录</th></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.id}>
              <th scope="row">{r.what}</th>
              <td data-label="什么时候">{r.when}</td>
              <td className="ip-num" data-label="金额">{r.amount}</td>
              <td data-label="说明">{r.note}</td>
              <td data-label="成交记录">{r.id === 'broad'
                ? <div className="ip-held">{BROAD_ETFS.map(e => <Tick key={e.code} on={held.includes(e.code)} label={`拿着${e.name}`} name={`拿着 ${e.name}`} flip={() => toggleHeld(e.code)} />)}</div>
                : <Tick on={bought.includes(r.id)} label={PURCHASES[r.id] + '买好了'} name={bought.includes(r.id) ? '已买' : '买好了'} flip={() => toggle(r.id as Purchase)} />}</td>
            </tr>
          ))}</tbody>
        </table>
      </TableWrap>
      <p>场内基金每手 100 份，用限价单，佣金以券商为准。</p>
      <h3 className="ip-h3">标普 500 基金现在贵不贵</h3>
      <p data-testid="ip-domestic-premium">{premiums === undefined ? '正在读取标普基金溢价…'
        : old && reference ? OLD_PREMIUM + premiumDate(reference)
          : !pick ? '价格或净值无法核对，先等更新。'
            : <>{progress.state === 'complete' ? '长期那份已记录。' : holdPaused ? progress.reason
              : cheap ? (progress.used ? `可核对${remainingText(progress)}。` : '长期那份可以买了。')
                : partNow ? '先核对后备条件，本月最多一份。' : waitForMonth ? '等待本月有效报价。' : '先不买，继续等。'}{premiumDate(pick)}
              {pick.name}（{pick.code}）比净值贵 {pct(pick.premium)}。{cheap ? limitText(pick) : partNow && limitText(pick, FALLBACK.line)}</>}</p>
      {!!premiums?.length && <TableWrap label="标普 500 基金溢价">
        <table className="ip-table ip-premium-table" data-testid="ip-domestic-premium-table">
          <thead><tr><th scope="col">基金</th><th scope="col" className="ip-num">溢价</th><th scope="col" className="ip-num">每年费用</th></tr></thead>
          <tbody>{premiums.map(p => (
            <tr key={p.code}>
              <th scope="row">{p.name}<small>{p.code}{' · ' + monthDay(p.date)}</small></th>
              <td className="ip-num">{pct(p.premium)}{premiumState([p], now).old && <small>旧价</small>}</td>
              <td className="ip-num">{SP500_FUNDS[p.code] ? `${SP500_FUNDS[p.code].fee}%` : '—'}</td>
            </tr>
          ))}</tbody>
        </table>
      </TableWrap>}
      <p className="ip-muted">溢价就是比基金净值多付的钱。{cheap && <>有 ETF 在 {line} 以内，先选 ETF。只有易方达 LOF（161125）在线内，就选它。</>}</p>
      <p className="rules-limit">标普没买之前，八成资金在货币基金里，不算照方案持仓，上面的历史收益和回撤都不适用；标普这段时间涨了就会少赚。</p>
      <h3 className="ip-h3">要等多久，等不到怎么办</h3>
      <div data-testid="ip-domestic-fallback">
        <p>2017 年以来，贵过 {line} 以后，不到两个星期就会有一天降回来。这次从 9 月下旬到 12 月 24 日，三个月一天都没有。更早的 2016 年，有一次等了将近 5 个月。所以说不准还要等多久。</p>
        <p><b>后备办法：</b>到 2027 年 3 月底还没等到，就从 {monthDay(FALLBACK.from)}起，把「一直持有」的那份分成 {FALLBACK.parts} 份，每份约 {yuan(a.hold / FALLBACK.parts)}。每月最多买 1 份，最便宜的一只贵 {fallbackLine} 以内才买。超过 {fallbackLine}，那个月就不买，下个月也不多补。</p>
        <p>「按月调整」的那份不用后备办法，只作模拟。</p>
        <p className="ip-muted">为什么这样定：标普一年大约比货币基金多赚 5% 到 11%，等三个月就少赚 1% 到 3%，和多付的 2% 差不多。这是判断，历史证明不了。最坏的情况：这份钱全按贵 {fallbackLine} 买，以后溢价全没了，会少约 {wan(a.hold * (1 - 1 / (1 + FALLBACK.line)))}。</p>
        <p>{FALLBACK_REVIEW_NOTE}</p>
      </div>
      <h3 className="ip-h3">在哪里买，税差很多</h3>
      <ul className="ip-tax" data-testid="ip-domestic-tax">
        <li><b>在境内买基金：</b>卖出赚的钱，现在不收个人所得税。<a href="https://fgk.chinatax.gov.cn/zcfgk/c102416/c5202818/content.html" target="_blank" rel="noreferrer">税务总局 ↗</a></li>
        <li><b>自己开美股账户买：</b>赚的钱要交 20% 的税，第二年 3 月到 6 月自己去报。<a href="https://fgk.chinatax.gov.cn/zcfgk/c102416/c5207136/content.html" target="_blank" rel="noreferrer">税务总局 ↗</a></li>
        <li><b>美国遗产税：</b>不是美国人，人不在了，名下的美国股票和美国 ETF 超过 6 万美元就要申报，最高收 40%。<a href="https://www.irs.gov/individuals/international-taxpayers/some-nonresidents-with-us-assets-must-file-estate-tax-returns" target="_blank" rel="noreferrer">美国国税局 ↗</a> 中国不在能减免的国家名单里。<a href="https://www.irs.gov/businesses/small-businesses-self-employed/estate-gift-tax-treaties-international" target="_blank" rel="noreferrer">名单 ↗</a></li>
      </ul>
      <p className="ip-muted">3% 只是避免多付钱的线。要不要交税，看个人情况。办之前问懂税的人。</p>
      <Details foldId="domestic-more" className="rules-plan-more">
        <summary>股票比例变了改多少、为什么等到 {line}、管理期货怎么办</summary>
        <TableWrap label="各档位境内金额">
          <table className="ip-table ip-stack-table ip-compact-cards" data-testid="ip-owner-plan-domestic-tiers">
            <thead><tr><th scope="col">股票比例</th><th scope="col" className="ip-num">标普合计</th><th scope="col" className="ip-num">留在货币基金</th></tr></thead>
            <tbody>{DOMESTIC_TIERS.map(t => {
              const x = domesticAmounts(t / 100, typed)
              return <tr key={t}><th scope="row">{t}%{t === 100 ? '（或第③条补仓生效）' : ''}</th><td className="ip-num" data-label="标普合计">{wan(x.spTotal)}</td><td className="ip-num" data-label="留在货币基金">{wan(x.refillCash)}</td></tr>
            })}</tbody>
          </table>
        </TableWrap>
        <p>2014 年以来每月定投博时标普 500 ETF，溢价超过 {line} 就暂停、降回来再补买，和照常买几乎打平，最长等过 6 个月。一次性买入差别更大：溢价超过 8% 时买，之后 12 个月平均因溢价回落少赚 9.5%，但只有 5 次。这一轮四只 ETF 从 2026 年 7 月起一直偏高，可能等得更久。</p>
        <p>易方达 LOF 的溢价这一年多大约只有 ETF 的一半，2026-09-15 还在 {line} 以内。代价是费用高一点、又留了 5% 左右现金：2024 到 2026 年净值比博时 ETF 少涨约 2.7%。所以 ETF 不贵时还是先选 ETF。</p>
        <p>场外标普 500 基金替代不了：2026-12-22 只有摩根标普 500A（017641）能买，每天限 1 元，其余都暂停申购。</p>
        <p>境内买不到 DBMF 和 KMLM，原来放管理期货的钱改放货币基金，慢熊里会比原方案多跌一些。</p>
      </Details>
      </>}
    </PlainFold>
  )
}
