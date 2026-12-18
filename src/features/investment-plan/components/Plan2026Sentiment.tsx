import React, { useCallback, useEffect, useState } from 'react'
import { ExternalLink, Info, RefreshCw, Thermometer } from 'lucide-react'
import { type Tone, num } from '../planFormat'
import { Bullets, Card, Note, Pill, TONE, grid, useExampleState } from './planUi'

// 同源 /api/*；GitHub Pages 构建时通过 VITE_API_BASE 指向 Vercel
const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')

interface Reading {
  tone: Tone
  title: string
  body: string
}

function classifySentiment(eq: number, spx: number): Reading {
  if (eq >= 1.2) return { tone: 'green', title: '极度恐惧', body: '散户几乎都在买保险或割肉，历史上常对应情绪低点区。只检查备用金和回撤梯度，不要一次性重仓。' }
  if (eq >= 1.1 && spx >= 1.1) return { tone: 'yellow', title: '全市场买保险', body: '恐惧升温但仍有人在抵抗。等待 Equity P/C 继续上升，或 SPX P/C 回落（机构开始投降）。' }
  if (eq < 0.7) {
    if (spx >= 1.2) return { tone: 'yellow', title: '贪婪，但机构有保护', body: '散户狂欢而机构对冲充足，短期不易断崖。不追高，不加仓。' }
    if (spx >= 0.85) return { tone: 'red', title: '贪婪，且保护变薄', body: '指数保险在减少。检查高波动仓位的占比，避免过度暴露。' }
    return { tone: 'red', title: '贪婪且无保护', body: '情绪过热、机构又撤掉了对冲，容易被一条坏消息引爆。核对备用金，确认没有杠杆。' }
  }
  if (eq < 1.0 && spx < 0.8) return { tone: 'red', title: '踩踏中', body: '无保护状态下的抛售。忍耐，保持现金，等 Equity P/C 继续飙升再评估。' }
  if (eq >= 0.8 && eq < 1.0 && spx >= 0.9 && spx < 1.0) return { tone: 'green', title: '筑底迹象', body: '机构不再恐慌买保险，散户恐慌也在平复，空头动能衰竭。按既定规则持有即可。' }
  return { tone: 'gray', title: '中性区', body: '没有明显极端情绪，继续按计划执行。' }
}

export const Sentiment: React.FC = () => {
  const [eq, setEq] = useExampleState('sentiment-eq', '')
  const [spx, setSpx] = useExampleState('sentiment-spx', '')
  const [vixNear, setVixNear] = useExampleState('sentiment-vixNear', '')
  const [vixFar, setVixFar] = useExampleState('sentiment-vixFar', '')
  const [gex, setGex] = useExampleState('sentiment-gex', '')
  const [gs, setGs] = useExampleState('sentiment-gs', '')
  const [manual, setManual] = useExampleState('sentiment-manual', false)
  const [loading, setLoading] = useState(false)
  const [msg, setMsg] = useExampleState('sentiment-msg', '')
  const [asOf, setAsOf] = useExampleState('sentiment-asOf', '')

  // 服务端并行拉取 CBOE、SqueezeMetrics、雅虎财经，一次返回；单项失败不影响其他项，仍可手动改
  const fetchAll = useCallback(async () => {
    setLoading(true)
    setMsg('')
    try {
      const res = await fetch(`${API_BASE}/api/sentiment`, { cache: 'no-store' })
      const d = await res.json().catch(() => null)
      if (!res.ok || !d) throw new Error()
      const put = (v: number | null, set: (s: string) => void) => { set(v !== null && Number.isFinite(v) ? String(v) : '') }
      put(d.equityPC, setEq); put(d.spxPC, setSpx); put(d.vix, setVixNear); put(d.vix3m, setVixFar); put(d.gexBn, setGex); put(d.goldSilver, setGs)
      setManual(false)
      setAsOf([d.pcDate && `P/C ${d.pcDate}`, d.vixDate && `VIX ${d.vixDate}`, d.gexDate && `GEX ${d.gexDate}`, d.goldSilverDate && `金银比 ${d.goldSilverDate}`].filter(Boolean).join(' · '))
      if (d.warnings?.length) setMsg(`部分读数未取到（${d.warnings.join('；')}），可手动填入。`)
    } catch {
      setMsg('自动获取失败，可稍后重试，或到 CBOE 页面手动查看后填入。')
    } finally {
      setLoading(false)
    }
  }, [setAsOf, setEq, setGex, setGs, setManual, setMsg, setSpx, setVixFar, setVixNear])
  useEffect(() => { if (!manual && !asOf) void fetchAll() }, [manual, asOf, fetchAll])

  const e = num(eq)
  const s = num(spx)
  const reading = Number.isFinite(e) && Number.isFinite(s) ? classifySentiment(e, s) : null

  const extras: string[] = []
  const vn = num(vixNear)
  const vf = num(vixFar)
  if (Number.isFinite(vn) && Number.isFinite(vf)) {
    extras.push(vn > vf ? 'VIX 期限结构倒挂：短期恐慌高于远期，历史上多出现在剧烈下跌期。' : vn >= vf * 0.9 ? 'VIX 期限结构接近倒挂，需要留意。' : 'VIX 期限结构正常。')
  }
  const g = num(gex)
  if (Number.isFinite(g)) {
    extras.push(g < 0 ? 'Net GEX 为负：做市商对冲可能放大涨跌，波动更剧烈。' : g < 10 ? 'Net GEX 接近零轴，稳定性下降。' : 'Net GEX 为高正值，波动通常较受抑制。')
  }
  const r = num(gs)
  if (Number.isFinite(r)) {
    extras.push(r >= 90 ? '金银比 ≥90：白银相对黄金极便宜，历史上偏向白银的低位区。' : r >= 85 ? '金银比 ≥85：白银相对偏便宜。' : r < 70 ? '金银比 <70：白银已明显走强，追高需谨慎。' : '金银比处于常见区间（70–85）。')
  }

  const field = (label: string, v: string, set: (s: string) => void, ph: string) => (
    <label className="plan-label">
      {label}
      <input className="ui-input plan-input-gap" inputMode="decimal" placeholder={ph} value={v} disabled={loading} onChange={ev => { setManual(true); set(ev.target.value) }} />
    </label>
  )

  return (
    <div className="ui-stack ui-stack--lg">
      <Card
        title="期权情绪解读"
        icon={<Thermometer size={18} />}
        right={
          <div className="ui-cluster">
            <button className="tool-btn tool-btn--primary" onClick={fetchAll} disabled={loading}>
              <RefreshCw size={14} /> {loading ? '获取中…' : '刷新全部'}
            </button>
            <a href="https://www.cboe.com/us/options/market_statistics/daily/" target="_blank" rel="noopener noreferrer" className="tool-btn">
              <ExternalLink size={14} /> CBOE
            </a>
          </div>
        }
      >
        <div className="annual-stage">
          <Pill tone={manual ? 'yellow' : asOf ? 'blue' : 'gray'}>{manual ? '手动试算' : asOf ? '接口读数' : loading ? '正在读取' : '等待读数'}</Pill>
          {manual ? '含手动修改，刷新全部会重新获取六项数据。' : '修改任一读数，可试算不同情绪情景。'}
        </div>
        <div className={`${grid(150)} plan-mb`}>
          {field('Equity P/C（个股）', eq, setEq, '如 0.64')}
          {field('SPX P/C（指数）', spx, setSpx, '如 1.05')}
          {field('VIX（30天）', vixNear, setVixNear, '可选')}
          {field('VIX3M（3个月）', vixFar, setVixFar, '可选')}
          {field('Net GEX（十亿美元）', gex, setGex, '可选')}
          {field('金银比', gs, setGs, '可选')}
        </div>
        {asOf && <p className="plan-xs plan-faint">原始数据日期（美东）：{asOf}。来源：CBOE 日度期权统计、SqueezeMetrics（GEX）、雅虎财经（VIX、VIX3M、金银期货）；P/C 与 GEX 为上一交易日收盘数据。</p>}
        {msg && <Note tone="yellow">{msg}</Note>}
        {reading ? (
          <div className="plan-mt">
            <Card accent={TONE[reading.tone].fg} flat>
              <div className={`plan-reading-title plan-tone is-${reading.tone}`}>{reading.title}</div>
              <div className="plan-body">{reading.body}</div>
              {extras.length > 0 && (
                <div className="plan-divider">
                  <Bullets items={extras} />
                </div>
              )}
            </Card>
          </div>
        ) : (
          <div className="plan-mt">
            <Note tone="gray">填入 Equity P/C 与 SPX P/C（或点击自动获取）即可得到解读。</Note>
          </div>
        )}
      </Card>

      <Card title="读数怎么看" icon={<Info size={18} />}>
        <div className="ui-table-wrap plan-table-wrap">
          <table className="ui-table plan-table">
            <thead>
              <tr>{['指标', '低', '高', '含义'].map(h => <th key={h}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {[
                ['个股期权认沽/认购比（Equity P/C）', '<0.7 贪婪', '>1.1 恐惧，≥1.2 极度恐惧', '散户情绪温度计，越极端越偏反向指标'],
                ['标普指数期权认沽/认购比（SPX P/C）', '<0.85 保护变薄', '>1.2 机构对冲充足', '机构有没有穿“防弹衣”'],
                ['VIX 期限结构', '近月>远月＝倒挂', '远月>近月＝正常', '倒挂多见于剧烈下跌期'],
                ['做市商净伽马敞口（Net GEX）', '<0 波动放大', '高正值 波动受抑', '做市商对冲带来的放大或抑制']
              ].map(r => (
                <tr key={r[0]}>
                  <td className="plan-strong">{r[0]}</td>
                  <td>{r[1]}</td>
                  <td>{r[2]}</td>
                  <td className="plan-muted">{r[3]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="plan-mt">
          <Note tone="gray">情绪读数只是辅助：它不触发买卖，只用来提醒你“现在是不是想做点什么”。真正的动作仍来自再平衡阈值与回撤梯度。</Note>
        </div>
      </Card>
    </div>
  )
}
