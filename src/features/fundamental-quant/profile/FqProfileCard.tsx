import React from 'react'
import { Link } from 'react-router-dom'
import { Card } from '../../../components/ui'
import { useScreen } from '../data'
import { VERDICT_LABEL } from '../verdict'
import {
  flagLabels, formatMcapYi, formatPeDisplay, formatRaw, SIZE_TIER_LABEL,
} from '../screen/format'
import type { FactorGroup, FactorMeta, ScreenFile } from '../types'
import './profile.css'

const GROUP_ORDER: FactorGroup[] = ['价值', '股东回报', '盈利', '质量', '投资', '成长', '盈余惊喜']

function ProfileCardFrame({ children, description }: { children: React.ReactNode; description?: string }): JSX.Element {
  return (
    <Card title="基本面量化画像" as="section" className="mm-card fq-pf-card" description={description}>
      {children}
    </Card>
  )
}

function PercentileBar({ value }: { value: number | null }): JSX.Element {
  const width = value == null || Number.isNaN(value) ? 0 : Math.max(0, Math.min(100, value))
  return (
    <svg className="fq-pf-bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
      <rect className="fq-pf-bar-track" width="100" height="6" />
      <rect className="fq-pf-bar-fill" width={width} height="6" />
    </svg>
  )
}

function factorValue(data: ScreenFile, index: number, meta: FactorMeta): string {
  const value = data.rows.display[meta.key]?.[index] ?? null
  if (meta.key === 'cn_ep_ttm' || meta.key === 'cn_ep_ded_ttm') {
    return formatPeDisplay(value, data.rows.flags[index], meta.key, data.rows.pct[meta.key]?.[index])
  }
  return formatRaw(value, meta.unit)
}

function percentileText(value: number | null, scope: 0 | 1 | undefined): string {
  if (value == null || Number.isNaN(value)) return '百分位 —'
  const formatted = value.toLocaleString('zh-CN', { maximumFractionDigits: 1 })
  return `${scope === 1 ? '全市场' : '行业'}百分位 ${formatted}`
}

function FactorGroups({ data, index }: { data: ScreenFile; index: number }): JSX.Element {
  const groups = GROUP_ORDER
    .map(group => ({ group, factors: data.factors.filter(factor => factor.group === group) }))
    .filter(item => item.factors.length > 0)
  return (
    <div className="fq-pf-groups">
      {groups.map(({ group, factors }) => (
        <section className="fq-pf-group" key={group} aria-label={`${group}因子`}>
          <h3>{group}</h3>
          <ul>
            {factors.map(meta => {
              const pct = data.rows.pct[meta.key]?.[index] ?? null
              return (
                <li className="fq-pf-factor" key={meta.key}>
                  <div className="fq-pf-factor-head">
                    <span className="fq-pf-factor-name" title={meta.label}>{meta.short}</span>
                    <strong>{factorValue(data, index, meta)}</strong>
                    <small>{percentileText(pct, data.rows.pctScope[meta.key]?.[index])}</small>
                  </div>
                  <PercentileBar value={pct} />
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}

function TopRules({ data, index }: { data: ScreenFile; index: number }): JSX.Element {
  const selected = data.presets.filter(preset => data.rows.top[preset.key]?.[index] === 1)
  return (
    <section className="fq-pf-rules" aria-labelledby="fq-pf-rules-title">
      <h3 id="fq-pf-rules-title">进入规则前 20%</h3>
      {selected.length > 0 ? (
        <ul>
          {selected.map(preset => (
            <li key={preset.key}>
              <span>{preset.label}</span>
              <strong>
                第 {data.rows.rank[preset.key]?.[index] ?? '—'} 名
                <small> / 有效排名 {data.rows.rank[preset.key].filter(r => r !== null).length.toLocaleString('zh-CN')} 只</small>
                <small> · {VERDICT_LABEL[preset.verdict]}{preset.posthoc && ' · 事后选取'}</small>
              </strong>
            </li>
          ))}
        </ul>
      ) : <p>未进入任何规则的前 20%。</p>}
    </section>
  )
}

function ProfileContent({ code }: { code: string }): JSX.Element {
  const screen = useScreen()
  if (screen.state === 'loading') {
    return <ProfileCardFrame><p className="fq-pf-status" role="status">基本面量化画像加载中…</p></ProfileCardFrame>
  }
  if (screen.state === 'error') {
    return (
      <ProfileCardFrame>
        <div className="fq-pf-status" role="alert">
          <h3>基本面量化数据暂不可用</h3>
          <p>{screen.message ?? '快照还没就绪或读取失败，请稍后重试。本页其他内容不受影响。'}</p>
        </div>
      </ProfileCardFrame>
    )
  }

  const data = screen.data
  const index = data.rows.code.indexOf(code)
  if (index < 0) {
    return (
      <ProfileCardFrame description={`数据日期 ${data.asof}`}>
        <div className="fq-pf-status">
          <h3>该代码暂无基本面量化画像</h3>
          <p>{code} 不在 {data.asof} 的截面中，可能是北交所新股、已经退市，或尚未达到这份数据的覆盖条件。</p>
        </div>
      </ProfileCardFrame>
    )
  }

  const industryIndex = data.rows.ind[index]
  const industry = industryIndex >= 0 ? (data.industries[industryIndex] ?? '行业未知') : '行业未知'
  const mcapFloat = data.rows.mcapFloat[index]
  const sizeTier = data.rows.sizeTier[index]
  const f8 = data.rows.f8[index]
  const flags = flagLabels(data.rows.flags[index])

  return (
    <ProfileCardFrame description={`数据日期 ${data.asof}`}>
      {screen.notice && <p role="status" className="fq-pf-status">{screen.notice}</p>}
      <p className="fq-pf-stock"><strong>{data.rows.name[index]}</strong><span>{code}</span></p>
      <dl className="fq-pf-summary">
        <div><dt>行业</dt><dd>{industry}</dd></div>
        <div><dt>流通市值</dt><dd>{mcapFloat == null ? '—' : `${formatMcapYi(mcapFloat)} 亿元`}</dd></div>
        <div><dt>市值档</dt><dd>{sizeTier == null ? '池外或未分档' : SIZE_TIER_LABEL[sizeTier]}</dd></div>
        <div><dt>F 分</dt><dd>{f8 == null ? '—' : `${f8} / 8`}</dd></div>
      </dl>
      <div className="fq-pf-flags">
        <h3>标记</h3>
        {flags.length > 0 ? <ul>{flags.map(flag => <li key={flag}>{flag}</li>)}</ul> : <p>无特别标记。</p>}
      </div>
      <FactorGroups data={data} index={index} />
      <TopRules data={data} index={index} />
      <footer className="fq-pf-footer">
        <Link to={`/invest/fundamental-quant?sq=${encodeURIComponent(code)}&list=all&min30=1&out=1`}>在选股器查看</Link>
        <p>入选仅反映当期排名。研究判定可能晚于选股截面，不能作为当时的买入依据。</p>
        <p>百分位按方向处理，越高越好；行业内有效样本不足时改用全市场百分位。</p>
      </footer>
    </ProfileCardFrame>
  )
}

class ProfileErrorBoundary extends React.Component<React.PropsWithChildren, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  render(): React.ReactNode {
    if (this.state.failed) {
      return (
        <ProfileCardFrame>
          <div className="fq-pf-status" role="alert">
            <h3>基本面量化画像暂不可用</h3>
            <p>这份快照的内容无法正常显示；本页其他内容不受影响。</p>
          </div>
        </ProfileCardFrame>
      )
    }
    return this.props.children
  }
}

/**
 * 截面文件约 500 KB（gzip），个股页打开很频繁：卡片进入视口才加载；
 * 没有 IntersectionObserver 的环境给按钮，点了再加载。eager 只给测试与需要立即显示的场合。
 */
function LazyGate({ children, eager }: { children: React.ReactNode; eager: boolean }): JSX.Element {
  const [open, setOpen] = React.useState(eager)
  const ref = React.useRef<HTMLDivElement | null>(null)
  const canObserve = typeof window !== 'undefined' && typeof window.IntersectionObserver === 'function'
  React.useEffect(() => {
    if (open || !canObserve || !ref.current) return
    // 真正滚到可见区域才加载，不预取
    const observer = new window.IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setOpen(true); observer.disconnect() }
    }, { rootMargin: '0px 0px -120px 0px' })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [open, canObserve])
  if (open) return <>{children}</>
  return (
    <div ref={ref}>
      <ProfileCardFrame description="13 个基本面因子的行业内位置、F 分，以及进入了哪几套规则的前 20%。">
        {canObserve
          ? <p className="fq-pf-status">滚动到这里时加载……</p>
          : <button type="button" className="fq-pf-load" onClick={() => setOpen(true)}>查看基本面量化画像</button>}
      </ProfileCardFrame>
    </div>
  )
}

export function FqProfileCard({ code, eager = false }: { code: string; eager?: boolean }): JSX.Element {
  return (
    <LazyGate key={code} eager={eager}>
      <ProfileErrorBoundary><ProfileContent code={code} /></ProfileErrorBoundary>
    </LazyGate>
  )
}
