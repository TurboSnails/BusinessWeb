import React from 'react'
import { Details } from '../../components/ui/Details'
import { Link } from 'react-router-dom'
import { Activity, ArrowUpRight } from 'lucide-react'
import { Signal } from './DecisionBrief'
import { STRESS_SIGNAL } from '../macro/indicatorRegistry'
import { describeStress, type StressSnapshot } from './stress'
import './globalStress.css'

const proxyNames = {eem:'EEM 新兴市场股票份额',hyg:'HYG 高收益债份额',ieac:'IEAC 欧元投资级债',ihyg:'IHYG 欧元高收益债'}
const monitor = '/monitor?tab=us-market&view=stress'
function History({ recent }: Pick<StressSnapshot, 'recent'>) {
  if (recent.length < 2) return null
  return <div className="idk-stress-chart">
    <svg viewBox="0 0 200 55" role="img" aria-label={'近 ' + recent.length + ' 个交易日压力分项急升占比，虚线为 40% 触发线'}>
      {recent.map(([date, ratio], i) => {
        const width = 200 / recent.length
        const height = ratio == null ? 0 : Math.max(1.5,ratio * 52)
        return <rect key={date} x={width * i + 1} y={53 - height} width={width - 2} height={height}
          rx="1" fill={ratio !== null && ratio >= STRESS_SIGNAL.threshold ? 'var(--warm-ink)' : 'currentColor'}>
          <title>{date}　{ratio == null ? '缺读数' : (ratio*100).toFixed(1)+'%'}</title>
        </rect>
      })}
      <path d="M0 32.2H200" stroke="var(--warm-ink)" strokeDasharray="4 3"/>
    </svg>
    <small>近 {recent.length} 个交易日 · 虚线为 40%</small>
  </div>
}

export function GlobalStress({ signal, archived = false }: { signal?: StressSnapshot | null; archived?: boolean }) {
  const headline = <Link className="idk-stress-title" to={monitor}><Activity size={17} aria-hidden="true"/>{STRESS_SIGNAL.name}<ArrowUpRight size={15} aria-hidden="true"/></Link>
  if (!signal) return <section className="idk-stress idk-stress-empty" aria-label={STRESS_SIGNAL.name}>
    {headline}<small>{archived ? '这次复盘未保存压力读数。' : '压力数据暂不可用，无法判断是否触发。'}</small>
  </section>
  const {latest, stale, lastHit, recent} = signal
  const {status, phase, pct, needed, delta} = describeStress(signal)
  const tone = stale || pct === null ? 'unknown' : latest.triggered ? 'risk' : latest.on || signal.partial ? 'watch' : 'neutral'
  return <section className="idk-stress" aria-label={STRESS_SIGNAL.name} data-tone={tone}>
    <div className="idk-stress-head">
      <div>{headline}<Signal tone={tone}>{status}</Signal></div>
      <small>全球市场 · <time>{latest.date}</time>{signal.partial && ' · 部分数据缺失'}{archived && ' · 复盘存档'}</small>
    </div>
    <div className="idk-stress-current">
      <strong>{pct === null ? '—' : pct.toFixed(1)+'%'}</strong>
      <div>{pct === null ? '有效读数不足' : latest.hits+' / '+latest.n+' 项压力急升'}
        <small>{delta === null ? '暂无同期比较' : '较 5 个交易日前 ' + (Math.abs(delta)<0.05 ? '持平' : (delta>0?'+':'−') + Math.abs(delta).toFixed(1)+' 个百分点')}</small>
      </div>
    </div>
    <History recent={recent}/>
    <div className="idk-stress-context">
      <p>{stale && pct !== null ? '旧读数 · '+phase : pct === null ? '本期不作触发判断' : latest.triggered ? '已达到 40% 触发线' :
        latest.on ? '当日未达触发线，仍在 10 个交易日观察期内' : '有效项数不变时，再有 '+needed+' 项急升即触线'}</p>
      <small>{lastHit ? '最近触线 '+lastHit : '暂无触线记录'} · 仅作风险提示</small>
    </div>
    <Details foldId="stress">
      <summary>主要压力来源与判断依据</summary>
      {latest.hitNames.length > 0 && <p>急升分项　{latest.hitNames.join('、')}</p>}
      {latest.missingNames.length > 0 && <p>未计入　{latest.missingNames.join('、')}</p>}
      {signal.supplements?.length ? <>
        <p><b>补充观察 · 不计入触发比例</b></p>
        <div className="idk-stress-proxies">{signal.supplements.map(row=>{
          const shares = row.id==='eem' || row.id==='hyg'
          return <div key={row.id}><span>{proxyNames[row.id]}</span>
            <b>{row.value === null ? '暂缺' : (row.value>0?'+':'')+row.value.toFixed(2)+(shares?'%':' 个百分点')}</b>
            <small>{row.date}{row.carried && ' · 沿用'}{row.stale && ' · 旧值'}</small>
          </div>
        })}</div>
        <p>前两项是单只 ETF 近 20 个观测日的份额变化。后两项是公司债基金相对政府债基金 IBGX 的同期总回报差，受久期差异影响。详见专题中的资金流与信用压力。</p>
      </> : null}
      <p>本站用公开数据复刻。23 项中，过去 10 个交易日升幅超过 0.5 个标准差的分项占有效项的 40% 及以上时触发。至少需要 8 项有效读数，触线日及之后 9 个交易日内信号持续有效。再次触线会重新计时。</p>
      <p>这个比例衡量全球压力扩散范围，不能据此推断见底概率。本站研究未发现按信号调整仓位有稳定优势，因此它不参与仓位评分。</p>
      <div className="idk-group"><Link to={monitor}>查看最新分项与历史走势 ↗</Link><Link to={STRESS_SIGNAL.studyLink}>查看研究与检验 ↗</Link></div>
    </Details>
  </section>
}
