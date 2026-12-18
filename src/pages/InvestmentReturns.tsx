import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeftRight, FileSpreadsheet, Plus, Wallet } from 'lucide-react'
import { Page } from '../components/ui'
import { localToday } from '../features/invest-start/checks'
import { type Ledger, type Entry } from '../features/return-attribution/types'
import { calculate } from '../features/return-attribution/engine'
import { STORAGE_KEY } from '../features/return-attribution/storage'
import { example, readBook, revise, saveBook } from '../features/return-attribution/book'
import { Summary } from '../features/return-attribution/Summary'
import { Journal, Backup } from '../features/return-attribution/LedgerTools'
import { PerformancePanel } from '../features/return-attribution/PerformancePanel'
import { BENCHMARKS } from '../features/return-attribution/benchmarkData'
import { FlowEditor } from '../features/return-attribution/FlowEditor'
import { EntryEditor } from '../features/return-attribution/EntryEditor'
import { ClosingMarks } from '../features/return-attribution/ClosingMarks'
import { PlanOpening } from '../features/return-attribution/PlanOpening'
import { CsvImport } from '../features/return-attribution/CsvImport'
import '../features/return-attribution/returns.css'

type Panel = 'home' | 'example' | 'marks' | 'flows' | 'plan' | 'backup' | 'import' | 'entry' | 'opening'

export default function InvestmentReturns() {
  const today = localToday()
  const [book, setBook] = useState(() => readBook(today))
  const [panel, setPanel] = useState<Panel>('home')
  const [benchmark, setBenchmark] = useState(BENCHMARKS[0])
  const [initial, setInitial] = useState<Entry>()
  const [message, setMessage] = useState('')
  const [stale, setStale] = useState(false)
  const start = useRef<HTMLDivElement>(null)
  const demo = panel === 'example'
  const ledger = demo ? example : book.ledger
  const report = useMemo(() => calculate(ledger), [ledger])
  const hasRows = ledger.entries.length > 0
  const home = panel === 'home'

  useEffect(() => {
    function changed(event: StorageEvent) {
      if (event.key === null || event.key === STORAGE_KEY) setStale(true)
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])

  function open(p: Panel, entry?: Entry) {
    setMessage('')
    setInitial(entry)
    setPanel(p)
    start.current?.focus({ preventScroll: true })
    start.current?.scrollIntoView?.({ block: 'nearest' })
  }
  const cancel = () => open('home')
  function persist(next: Ledger) {
    try {
      const saved = saveBook(next, book.raw, today)
      setBook(saved)
      setStale(false)
      cancel()
      const cleared = (book.ledger.flowValues?.length ?? 0) > (next.flowValues?.length ?? 0)
      setMessage('已保存到本机。' + (next.asOf > book.ledger.asOf && book.ledger.entries.length && panel !== 'marks' && panel !== 'backup'
        ? '估值日已更新，旧市值和汇率已移除。' : '') + (cleared && panel !== 'flows' && panel !== 'backup'
        ? '历史流水已变动，受影响的资金变动前估值需重新核对。' : ''))
      return null
    } catch (e) {
      return e instanceof Error ? e.message : '保存失败，原有账本未变。'
    }
  }
  function saveEntry(e: Entry) {
    return persist(revise(ledger, e.id, e))
  }
  const entry = <button className="ra-btn ra-primary" onClick={() => open('entry')}><Plus size={17} />记一笔</button>
  const plan = <button className="ra-btn" onClick={() => open('plan')}><Wallet size={16} />从本机计划带入</button>
  const csv = <button className="ra-btn" onClick={() => open('import')}><FileSpreadsheet size={16} />导入 CSV</button>

  return <Page className="ra-page">
    <div ref={start} tabIndex={-1} className="ra-line ra-head">
      <div>
        <span className="ra-book-label" data-sample={demo}>{demo ? '只读示例' : '本机账本'}</span>
        <h1>{demo ? '收益归因演示' : '收益归因'}</h1>
        <p>{hasRows ? ledger.entries[0].date + ' 至 ' + ledger.asOf + ' · 人民币元' : '持仓、现金与交易流水 · 人民币计价'}</p>
      </div>
      {demo ? <button className="ra-btn" onClick={cancel}>返回我的账本</button> : home && <div className="ra-actions">
        <Link className="ra-text" to="/invest/portfolio-risk">组合底层风险 ↗</Link>
        <button className="ra-text" onClick={() => open('example')}>查看演示</button>
        {(!book.error || book.raw !== null) && <button className="ra-text" onClick={() => open('backup')}>备份与恢复</button>}
      </div>}
    </div>
    {stale && !demo && <p className="ra-warn" role="alert">其他页面更改了本机数据。请先保留未保存的输入，再重新读取账本。</p>}
    {home && book.error && <p className="ra-warn" role="alert">{book.error} 已暂停写入，原始记录保留。</p>}
    {(stale || book.error) && !demo && <button className="ra-btn" onClick={() => {
      setBook(readBook(today)); setStale(false); cancel()
    }}>重新读取并放弃未保存的输入</button>}
    {panel === 'backup' && <Backup book={book} today={today} save={persist} cancel={cancel} />}
    {(panel === 'entry' || panel === 'opening') && <EntryEditor initialKind={panel === 'opening' ? 'opening' : 'deposit'} initial={initial} today={today} onSave={saveEntry} onCancel={cancel} />}
    {panel === 'plan' && <PlanOpening ledger={ledger} today={today} onPick={e => open('entry', e)} onCancel={cancel} />}
    {panel === 'import' && <CsvImport ledger={ledger} today={today} onSave={persist} onCancel={cancel} />}
    {panel === 'flows' && <FlowEditor ledger={ledger} flows={report.flows ?? []} onSave={persist} onCancel={cancel} />}
    {panel === 'marks' && <ClosingMarks ledger={ledger} report={report} today={today} onSave={persist} onCancel={cancel} />}
    {home && !book.error && !hasRows && <section className="ra-box ra-welcome">
      <div>
        <span className="ra-tag"><ArrowLeftRight size={16} /> 从第一笔流水开始</span>
        <h2>我的持仓</h2>
        <p>先记入金，再录入买卖和分红。已有持仓可以按开始记录当天的市值入账，收益从这一天算起。</p>
        <div className="ra-actions">
          <button className="ra-btn ra-primary" onClick={() => open('opening')}><Wallet size={17} />录入期初持仓</button>
          {entry}{plan}{csv}
        </div>
      </div>
      <ol>
        <li><b>记流水</b>原币金额、成交汇率、手续费和税款</li>
        <li><b>填期末估值</b>剩余证券的总市值和外币汇率</li>
        <li><b>核对收益</b>查看 XIRR、TWR 和同期指数表现</li>
      </ol>
    </section>}
    {message && <p className="ra-muted" role="status">{message}</p>}
    {demo && <p className="ra-demo-note">虚构证券 ABC。入金 10,000 元，换汇后买入 10 份，收取分红再卖出 4 份。示例不会写入你的账本。</p>}
    {(home || demo) && hasRows && <nav className="ra-jumps" aria-label="账本目录">
      <Link to="#positions">我的持仓</Link><Link to="#performance">收益率与基准</Link>
      {report.totals && <Link to="#attribution">收益拆解</Link>}<Link to="#journal">交易流水</Link>
    </nav>}
    {home && hasRows && <div className="ra-actions">{entry}
      <button className="ra-btn" onClick={() => open('marks')}>更新期末估值</button>{csv}{plan}
    </div>}
    {(home || demo) && hasRows && <>
      <Summary report={report} ledger={ledger}>
        <PerformancePanel report={report} asOf={ledger.asOf} meta={benchmark} setMeta={setBenchmark}
          onEdit={demo ? undefined : () => open('flows')} />
      </Summary>
      <Journal key={panel} entries={ledger.entries} edit={demo ? undefined : e => open('entry', e)}
        remove={e => persist(revise(ledger, e.id, null))} />
    </>}
    <details className="ra-box ra-help">
      <summary>收益怎么算？哪些交易可以记录？</summary>
      <p>按首笔至估值日累计计算人民币金额。净投入为入金加期初持仓市值减出金，期末总资产为现金加证券市值。两者之差是这段时间的净收益。</p>
      <p>按日期先后入账，同日按录入顺序。卖出时先扣最早买入的份额。已卖份额的价差按卖出汇率折算，剩余份额的价差按期末汇率折算。持有期间本金因汇率变化产生的盈亏单列为证券汇兑。</p>
      <p>现金汇兑是期末现金折算值与历次现金增减按当时汇率折算的差额。换汇差额是换入和换出金额分别按当日参考汇率折算后的差额。汇率均为每单位原币对应的人民币金额。</p>
      <p>分红填税前总额，随交易填写的税费不要再单独记账。金额分项四舍五入到分。支持人民币、美元、港币现金账户和多头证券。融资、卖空、拆并股和股票股利暂不支持。</p>
    </details>
    <footer className="ra-muted">仅存于当前浏览器和站点，清除网站数据会丢失账本。请定期下载备份。 <Link to="/invest/my-plan?view=local">本机计划</Link></footer>
  </Page>
}
