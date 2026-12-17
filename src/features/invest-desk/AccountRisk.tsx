import React, { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { money } from '../return-attribution/book'
import { percent } from '../return-attribution/performance'
import { localToday } from '../invest-start/checks'
import { buildRisk, STALE_DAYS } from './riskModel'
import './accountRisk.css'

const pct = (n: number) => (n * 100).toFixed(1) + '%'

export function AccountRisk() {
  const [today, setToday] = useState(() => localToday())
  const [view, setView] = useState(() => buildRisk(today))
  const [open, setOpen] = useState(false)
  const body = useId()

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'hidden') return
      const d = localToday()
      setToday(d)
      setView(buildRisk(d))
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])

  if (view.status !== 'ok') {
    const text = view.status === 'empty' ? '还没有本机账本。' : view.reason
    return <section className="idk-account" aria-label="我的组合">
      <h3 className="idk-account-title">我的组合</h3>
      <p className="idk-account-note">{text}数据只读自本机，不会外发。</p>
      <Link className="idk-account-link" to="/invest/returns">
        {view.status === 'empty' ? '去记账' : '去补全账本'}
      </Link>
    </section>
  }

  const v = view
  return <section className="idk-account" aria-label="我的组合" data-today={today}>
    <h3 className="idk-account-title">我的组合</h3>
    <p className={'idk-account-date' + (v.stale ? ' idk-account-stale' : '')} role={v.stale ? 'status' : undefined}>
      估值日 {v.asOf}{v.stale ? `，已过期 ${v.ageDays} 天（超过 ${STALE_DAYS} 天），请更新估值。` : '。'}
    </p>
    <dl className="idk-account-grid">
      <div><dt>前三大持仓</dt><dd>{pct(v.topShare)}</dd></div>
      <div><dt>现金比例</dt><dd>{pct(v.cashShare)}</dd></div>
      <div><dt>累计 TWR</dt><dd>{percent(v.twr)}</dd></div>
      <div><dt>年化 XIRR</dt><dd>{percent(v.xirr)}</dd></div>
    </dl>
    <Link className="idk-account-link" to="/invest/portfolio-risk">组合底层风险 ↗</Link>
    <button type="button" className="idk-account-toggle" aria-expanded={open} aria-controls={body}
      onClick={() => setOpen(o => !o)}>{open ? '收起明细' : '展开明细'}</button>
    <div id={body} hidden={!open} className="idk-account-body">
      {open && <>
        <p className="idk-account-note">占比分母为总资产（含现金）。</p>
        <ul className="idk-account-list">
          {v.top.map(h => <li key={h.symbol}><span>{h.symbol}</span><b>{pct(h.share)}</b><span>{money(h.value)} 元</span></li>)}
        </ul>
        <p className="idk-account-note">总资产 {money(v.total)} 元，现金 {money(v.cash)} 元。</p>
        <h4 className="idk-account-sub">证券同步下跌的静态损失</h4>
        <table className="idk-account-table">
          <thead><tr><th scope="col">跌幅</th><th scope="col">占总资产</th><th scope="col">金额</th></tr></thead>
          <tbody>{v.shocks.map(s => <tr key={s.pct}>
            <th scope="row">−{s.pct}%</th><td>−{pct(s.ofTotal)}</td><td>−{money(s.loss)} 元</td>
          </tr>)}</tbody>
        </table>
        <p className="idk-account-note">假设：只按证券市值同步下跌，现金不变，账本估值日价格。未计杠杆穿透和汇率变动，也不是历史回撤。</p>
        <Link className="idk-account-link" to="/invest/returns">打开收益账本</Link>
      </>}
    </div>
  </section>
}
