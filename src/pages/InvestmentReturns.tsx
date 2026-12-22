import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, FileSpreadsheet, Plus, Wallet, Landmark, CalendarDays, ArrowUpRight, DatabaseBackup, BookOpen } from 'lucide-react'
import { Page } from '../components/ui'
import { localToday } from '../features/invest-start/checks'
import { type Ledger, type Entry, type Position } from '../features/return-attribution/types'
import { calculate } from '../features/return-attribution/engine'
import { STORAGE_KEY } from '../features/return-attribution/storage'
import { example, readBook, revise, saveBook } from '../features/return-attribution/book'
import { ExamplePreview, Summary } from '../features/return-attribution/Summary'
import { Journal, Backup } from '../features/return-attribution/LedgerTools'
import { PerformancePanel } from '../features/return-attribution/PerformancePanel'
import { preferredBenchmark, saveBenchmarkPref } from '../features/return-attribution/benchmarkPreference'
import { FlowEditor } from '../features/return-attribution/FlowEditor'
import { EntryEditor } from '../features/return-attribution/EntryEditor'
import { MonthlySnapshotsPanel } from '../features/return-attribution/MonthlySnapshotsPanel'
import { ClosingMarks } from '../features/return-attribution/ClosingMarks'
import { PlanOpening } from '../features/return-attribution/PlanOpening'
import { CsvImport } from '../features/return-attribution/CsvImport'
import '../features/return-attribution/returns.css'

type Panel = 'home' | 'snapshots' | 'example' | 'marks' | 'flows' | 'plan' | 'backup' | 'import' | 'entry' | 'opening'

const sampleTotals = calculate(example).totals
const sections = [
  ['attribution', '收益拆解'], ['positions', '我的持仓'], ['performance', '收益率与基准'], ['journal', '交易流水'],
] as const

function LedgerNav() {
  const [active, setActive] = useState<string>('attribution')
  useEffect(() => {
    function sync() {
      let selected = 'attribution'
      for (const [id] of sections) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= 150) selected = id
      }
      if (window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) selected = 'journal'
      setActive(selected)
    }
    sync()
    window.addEventListener('scroll', sync, { passive: true })
    window.addEventListener('resize', sync)
    return () => { window.removeEventListener('scroll', sync); window.removeEventListener('resize', sync) }
  }, [])
  return <nav className="ra-jumps" aria-label="账本目录">
    {sections.map(([id, label]) => <Link key={id} to={'#' + id} aria-current={active === id ? 'location' : undefined}>{label}</Link>)}
  </nav>
}

export default function InvestmentReturns() {
  const today = localToday()
  const [book, setBook] = useState(() => readBook(today))
  const [panel, setPanel] = useState<Panel>('home')
  // 选过的基准记在本机，首页摘要同用；没选过按持仓主要币种给默认
  const [benchmark, setBenchmark] = useState(() => preferredBenchmark(book.ledger))
  const [initial, setInitial] = useState<Entry>()
  const [message, setMessage] = useState('')
  const [journal, setJournal] = useState<{ security?: Position; revision: number }>({ revision: 0 })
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
    setJournal({ revision: 0 })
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
  const showJournal = (position: Position) => {
    setJournal(prev => ({ security: position, revision: prev.revision + 1 }))
    requestAnimationFrame(() => document.getElementById('journal')?.scrollIntoView?.({ block: 'start' }))
  }
  const entry = <button className="ra-btn ra-primary" onClick={() => open('entry')}><Plus size={17} />记一笔</button>
  const plan = <button className="ra-btn" onClick={() => open('plan')}><Wallet size={16} />从本机计划带入</button>
  const csv = <button className="ra-btn" onClick={() => open('import')}><FileSpreadsheet size={16} />导入 CSV</button>

  return <Page className="ra-page">
    <div ref={start} tabIndex={-1} className="ra-line ra-head">
      <div>
        <h1>{demo ? '收益归因演示' : '收益归因'}</h1>
        <span className="ra-book-label" data-sample={demo}>{demo ? '只读示例' : '本机账本'}</span>
        <p>{hasRows ? ledger.entries[0].date + ' 至 ' + ledger.asOf + ' · 人民币元' : '持仓、现金与交易流水 · 人民币计价'}</p>
      </div>
      {demo ? <button className="ra-btn" onClick={cancel}>返回我的账本</button> : home && <div className="ra-actions">
        <Link className="ra-text" to="/invest/portfolio-risk">组合底层风险 <ArrowUpRight size={15} /></Link>
        {(hasRows || book.error || !sampleTotals) && <button className="ra-text" onClick={() => open('example')}><BookOpen size={15} />查看演示</button>}
        {(!book.error || book.raw !== null) && <button className="ra-text" onClick={() => open('backup')}><DatabaseBackup size={16} />备份与恢复</button>}
      </div>}
    </div>
    {stale && !demo && <p className="ra-warn" role="alert">其他页面更改了本机数据。请先保留未保存的输入，再重新读取账本。</p>}
    {home && book.error && <p className="ra-warn" role="alert">{book.error} 已暂停写入，原始记录保留。</p>}
    {(stale || book.error) && !demo && <button className="ra-btn" onClick={() => {
      setBook(readBook(today)); setStale(false); cancel()
    }}>重新读取并放弃未保存的输入</button>}
    {panel === 'snapshots' && <MonthlySnapshotsPanel book={book} report={report} today={today} stale={stale} cancel={cancel} />}
    {panel === 'backup' && <Backup book={book} today={today} save={persist} cancel={cancel} />}
    {(panel === 'entry' || panel === 'opening') && <EntryEditor initialKind={panel === 'opening' ? 'opening' : 'deposit'} initial={initial} today={today} onSave={saveEntry} onCancel={cancel} />}
    {panel === 'plan' && <PlanOpening ledger={ledger} today={today} onPick={e => open('entry', e)} onCancel={cancel} />}
    {panel === 'import' && <CsvImport ledger={ledger} today={today} onSave={persist} onCancel={cancel} />}
    {panel === 'flows' && <FlowEditor ledger={ledger} flows={report.flows ?? []} onSave={persist} onCancel={cancel} />}
    {panel === 'marks' && <ClosingMarks ledger={ledger} report={report} today={today} onSave={persist} onCancel={cancel} />}
    {home && !book.error && !hasRows && <section className="ra-box ra-welcome">
      <div>
        <h2>从哪一笔开始记账？</h2>
        <p>先确定记录起点，再按日期补齐交易和期末估值。收益从第一笔记录开始计算。</p>
        <div className="ra-start">
          <button type="button" onClick={() => open('entry')} aria-label="记一笔">
            <Plus size={20} /><span><b>记一笔</b><small>新账户先记入金，再记买卖、分红和税费</small></span><ArrowRight size={17} />
          </button>
          <button type="button" onClick={() => open('opening')} aria-label="录入期初持仓">
            <Landmark size={19} /><span><b>录入期初持仓</b><small>已有证券，按开始记录当天的市值入账</small></span><ArrowRight size={17} />
          </button>
        </div>
        <div className="ra-actions">{plan}{csv}</div>
      </div>
      {sampleTotals && <ExamplePreview totals={sampleTotals} open={() => open('example')} />}
    </section>}
    {message && <p className="ra-save-note" role="status">{message}</p>}
    {demo && <p className="ra-demo-note">虚构证券 ABC · 入金 10,000 元，换汇买入 10 份，收到分红后卖出 4 份。演示仅供查看，不会写入你的账本。</p>}
    {home && hasRows && <div className="ra-actions ra-ledger-actions">{entry}
      <button className="ra-btn" onClick={() => open('snapshots')}><CalendarDays size={16} />月末快照与收益</button>
      {report.totals && <button className="ra-btn" onClick={() => open('marks')}><CalendarDays size={16} />更新期末估值</button>}{csv}{plan}
    </div>}
    {(home || demo) && hasRows && <>
      <LedgerNav />
      <Summary report={report} ledger={ledger} onJournal={showJournal} onMarks={demo ? undefined : () => open('marks')}>
        <PerformancePanel report={report} asOf={ledger.asOf} meta={benchmark} setMeta={b => { if (!demo) saveBenchmarkPref(b.id); setBenchmark(b) }}
          onEdit={demo ? undefined : () => open('flows')} />
      </Summary>
      <Journal key={panel + ':' + journal.revision} entries={ledger.entries}
        security={journal.security} clearSecurity={() => setJournal({ revision: 0 })} edit={demo ? undefined : e => open('entry', e)}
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
