import React, { useState } from 'react'
import { ArrowRight, CircleCheck, TriangleAlert } from 'lucide-react'
import { money } from './book'
import type { Ledger, Report, Totals, Position } from './types'
import { Positions, sign } from './Positions'

type Row = [string, bigint]
function contributions(t: Totals, detailed: boolean): Row[] {
  if (!detailed) return [
    ['证券价差', t.realized + t.unrealized], ['现金分红', t.dividends],
    ['汇兑损益', t.securityFx + t.cashFx + t.exchangeFx], ['手续费与税', -t.fees - t.taxes],
  ]
  return [
    ['已实现价差', t.realized], ['未实现价差', t.unrealized], ['现金分红', t.dividends],
    ['证券汇兑', t.securityFx], ['现金汇兑', t.cashFx], ['换汇差额', t.exchangeFx],
    ['手续费', -t.fees], ['税费', -t.taxes],
  ]
}

function Bars({ rows }: { rows: Row[] }) {
  const max = rows.reduce((m, [, n]) => n > m ? n : -n > m ? -n : m, 1n)
  return <div className="ra-bars">{rows.map(([name, n]) => {
    const width = Math.abs(Number(n * 1000n / max)) / 10
    return <div className={'ra-bar ' + sign(n)} key={name}>
      <span>{name}</span>
      <svg aria-hidden="true" viewBox="0 0 200 16" preserveAspectRatio="none">
        <path d="M100 0V16" stroke="var(--text-secondary)" strokeWidth="0.7" />
        <rect x={n < 0n ? 100 - width : 100} y="2" width={width} height="12" rx="2" fill="currentColor" />
      </svg>
      <b>{money(n, true)}</b>
    </div>
  })}</div>
}

export function ExamplePreview({ totals, open }: { totals: Totals; open: () => void }) {
  return <aside className="ra-sample" aria-label="虚构账本预览">
    <div className="ra-line"><span className="ra-book-label" data-sample="true">虚构示例</span><small>人民币元</small></div>
    <div className="ra-preview-profit"><span>示例净收益</span> <strong className={sign(totals.profit)}>{money(totals.profit, true)}</strong></div>
    <Bars rows={contributions(totals, false)} />
    <button type="button" className="ra-text" onClick={open}>查看演示 <ArrowRight size={16} aria-hidden="true" /></button>
  </aside>
}

function Breakdown({ totals: t }: { totals: Totals }) {
  const [detailed, setDetailed] = useState(false)
  const rows = contributions(t, detailed)
  const gain = rows.reduce((a, b) => a[1] >= b[1] ? a : b)
  const loss = rows.reduce((a, b) => a[1] <= b[1] ? a : b)
  const notes = [gain[1] > 0n && '主要收益来自' + gain[0], loss[1] < 0n && '最大拖累是' + loss[0]].filter(Boolean)
  return <div className="ra-breakdown">
    <section className="ra-box ra-origin" aria-label="收益来源">
      <div className="ra-line">
        <h2>收益来自哪里</h2>
        <div role="group" className="ra-choices" aria-label="收益展示方式">
          <button type="button" aria-pressed={!detailed} onClick={() => setDetailed(false)}>四类汇总</button>
          <button type="button" aria-pressed={detailed} onClick={() => setDetailed(true)}>八项明细</button>
        </div>
      </div>
      <p className="ra-insight" aria-live="polite">{notes.length ? notes.join('，') + '。' : '各项贡献均为零。'}</p>
      <Bars rows={rows} />
      <div className="ra-legend"><span className="ra-loss">← 负贡献</span><span>金额（元）</span><span className="ra-profit">正贡献 →</span></div>
    </section>
    <section className="ra-box ra-reconcile">
      <div className="ra-line">
        <h2>账户对账</h2>
        <span className={t.residual === 0n ? 'ra-check' : 'ra-pending'}>
          {t.residual === 0n ? <CircleCheck size={15} /> : <TriangleAlert size={15} />}
          {t.residual === 0n ? '账内一致' : '差额待核对'}
        </span>
      </div>
      <dl className="ra-math">
        <div><dt>期末证券市值</dt><dd>{money(t.securities)}</dd></div>
        <div><dt>期末现金</dt><dd>{money(t.cash)}</dd></div>
        <div><dt>入金和期初持仓</dt><dd>{money(t.deposits)}</dd></div>
        <div><dt>出金</dt><dd>{money(t.withdrawals)}</dd></div>
        <div><dt>期末总资产 − 净投入</dt><dd>{money(t.profit, true)}</dd></div>
        <div><dt>八项收益合计</dt><dd>{money(rows.reduce((s, [, n]) => s + n, 0n), true)}</dd></div>
      </dl>
      <p className="ra-muted">账内差额 {money(t.residual)} 元。{t.residual !== 0n && '分项按分取整，请核对差额。'}两种算法使用同一份流水，还需与券商对账单核对。</p>
    </section>
  </div>
}

export function Summary({ report, ledger, children, onJournal, onMarks }: React.PropsWithChildren<{
  report: Report; ledger: Ledger; onJournal: (position: Position) => void; onMarks?: () => void
}>) {
  const t = report.totals
  const net = t?.netCapital ?? report.flows?.reduce((sum, flow) => sum + flow.amount, 0n) ?? null
  const missing = report.flows?.filter(f => f.before === null).length ?? 0
  return <>
    <section id="attribution" aria-label="账户概览" className="ra-stack">
      <div className="ra-kpis">
        <div><span>累计净收益</span><strong className={t ? sign(t.profit) : 'ra-unavailable'}>{money(t?.profit ?? null, true)}</strong>
          <small>{t ? '期末总资产 − 累计净投入' : '待补期末估值'}</small></div>
        <div><span>期末总资产</span><strong>{money(t?.ending ?? null)}</strong><small>证券市值 + 现金余额</small></div>
        <div><span>累计净投入</span><strong>{money(net)}</strong><small>入金 + 期初持仓 − 出金</small></div>
      </div>
      {!t && <div className="ra-warn ra-line">
        <div><h2>补齐期末估值后显示总收益</h2>
          <ul>{report.missing.map(s => <li key={s}>{s}</li>)}</ul>
          <p>暂缺的数据用「—」表示，当前仍可核对份额与现金余额。</p>
        </div>
        {onMarks && <button type="button" className="ra-btn" onClick={onMarks}>更新期末估值</button>}
      </div>}
      {missing > 0 && <a href="#performance" className="ra-flow-link">有 {missing} 笔资金变动缺少变动前估值，累计 TWR 暂缺。去核对 →</a>}
      {t && <Breakdown totals={t} />}
    </section>
    <Positions report={report} ledger={ledger} onJournal={onJournal} />
    {children}
  </>
}
