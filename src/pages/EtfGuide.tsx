import React from 'react'
import { Details } from '../components/ui/Details'
import { Link } from 'react-router-dom'
import { ETF_DISCLAIMER, ETF_SCHOOLS, type EtfItem, type EtfSchool } from '../data/etfGuide'
import PlainCard, { type PlainRow } from '../components/PlainCard'
import PlainFold, { openFold } from '../components/PlainFold'
import { Page } from '../components/ui'
import '../styles/etf-guide.css'

/** 条目少的品类在宽屏上两两并排 */
const HALF = new Set(['broad', 'factor', 'global', 'cn', 'bond', 'commodity', 'income', 'leverage'])

/** 品类分层：沿用原有章节顺序与编号，只在上面加一层，章节锚点不变 */
const LAYERS: { id: string; label: string; hint: string; schools: string[]; links?: { to: string; text: string }[] }[] = [
  {
    id: 'core',
    label: '大盘和分红',
    hint: '一～四：可以当大头',
    schools: ['broad', 'factor', 'dividend', 'divlowvol'],
    links: [{ to: '/notes?kind=broad', text: '大盘基金笔记' }],
  },
  {
    id: 'scope',
    label: '行业和国家',
    hint: '五～七：单个行业少买一点；也可以换个国家买',
    schools: ['theme', 'global', 'cn'],
    links: [
      { to: '/invest/tech-etf-compare', text: '科技基金比较' },
      { to: '/notes?kind=sector', text: '行业基金笔记' },
    ],
  },
  {
    id: 'defense',
    label: '债券和黄金',
    hint: '八～九：放一点，让整体少晃',
    schools: ['bond', 'commodity'],
  },
  {
    id: 'tools',
    label: '特殊玩法',
    hint: '十～十一：不懂就跳过',
    schools: ['income', 'leverage'],
  },
]

/** 顶部大白话：每行的说法都来自下面对应流派的「适合」与「风险」 */
const PLAIN_ROWS: PlainRow[] = [
  { id: 'broad', label: '最省心', word: '整个美国大盘', tone: 'good' },
  { id: 'tech', label: '涨跌更大', word: '科技股基金', tone: 'mid' },
  { id: 'theme', label: '只能少买', word: '单个行业、热门主题', tone: 'mid' },
  { id: 'leverage', label: '别碰', word: '加倍涨跌的、反着买的', tone: 'bad' },
]

const broadExamples = ETF_SCHOOLS.find(s => s.id === 'broad')!.etfs.slice(0, 2).map(e => e.ticker).join(' 和 ')

const shortTitle = (s: EtfSchool): string => s.title.replace(/^[^、]+、/, '').split('：')[0]

function isSafeExternalUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:'
  } catch {
    return false
  }
}

function hasVerificationSources(etf: EtfItem): boolean {
  return Boolean(etf.verification?.sources.some(s => isSafeExternalUrl(s.url)))
}

function EtfCard({ etf }: { etf: EtfItem }): JSX.Element {
  const v = etf.verification
  const sources = v?.sources.filter(s => isSafeExternalUrl(s.url)) ?? []
  const tickers = etf.ticker.split(' / ')

  return (
    <article className="etf-item">
      <header className="etf-item__head">
        <h3>{etf.ticker}</h3>
        <p className="skill-card__alias">{etf.name}</p>
      </header>
      <p className="etf-item__focus">{etf.focus}</p>
      <dl className="etf-item__facts">
        <div><dt>适合</dt><dd>{etf.fit}</dd></div>
        <div className="etf-item__risk"><dt>风险</dt><dd>{etf.risk}</dd></div>
      </dl>
      <Details foldId={`etf-${etf.ticker}`} className="etf-item__more">
      <summary>它跟着什么走、收费和出处</summary>
      <p className="etf-item__intro"><b>跟踪</b> {etf.tracks}</p>
      <p className="etf-item__intro">{etf.intro}</p>
      {v && sources.length > 0 && (
        <footer className="etf-item__verify">
          <span className="etf-item__verify-checked">核验日 {v.checkedAt}</span>
          <ul className="etf-item__verify-sources">
            {sources.map((s, i) => {
              const host = new URL(s.url).hostname.replace(/^www\./, '')
              const ticker = tickers.length === sources.length ? tickers[i] : etf.ticker
              const aria = s.asOf
                ? `${ticker} 原件 ${host}，资料日期 ${s.asOf}`
                : `${ticker} 原件 ${host}`
              return (
                <li key={s.url}>
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={aria}
                  >
                    {ticker !== etf.ticker ? `${ticker} · ${host}` : host}
                  </a>
                  {s.asOf ? <span className="etf-item__verify-asof">资料日期 {s.asOf}</span> : null}
                </li>
              )
            })}
          </ul>
        </footer>
      )}
      </Details>
    </article>
  )
}

export default function EtfGuide(): JSX.Element {
  const byId = new Map(ETF_SCHOOLS.map(s => [s.id, s]))
  const layers = LAYERS.map(layer => ({ ...layer, list: layer.schools.map(id => byId.get(id)).filter((s): s is EtfSchool => Boolean(s)) }))
  // 新增的流派没登记到分层里时，放进最后一层，保证不丢
  const placed = new Set(LAYERS.flatMap(l => l.schools))
  const extra = ETF_SCHOOLS.filter(s => !placed.has(s.id))
  if (extra.length) layers[layers.length - 1].list.push(...extra)

  const allEtfs = ETF_SCHOOLS.flatMap(s => s.etfs)
  const sourcedCount = allEtfs.filter(hasVerificationSources).length

  return (
    <Page className="animate-fade-in etf-guide">
      <header className="page-head">
        <h1 className="visually-hidden">ETF 类型与风险</h1>
        <PlainCard
          testId="etf-guide-plain"
          title="想长期投资，又不想挑个股？"
          action={<>先做<Link className="etf-guide__first-step" to="/invest/start#start-assessment">入门自测</Link>，看看这笔钱多久会用到。适合长期投股票，再比较美国大盘基金 <a href="#broad" onClick={() => openFold('broad')}>{broadExamples}</a>。</>}
          rows={PLAIN_ROWS}
          note="大盘也会跌，历史上跌掉过一半。急着用的钱别放进来。"
        />
        <p className="etf-guide__related">
          <span>还想看：</span>
          <Link to="/industry-etf">国内基金清单</Link>
          <Link to="/invest/tech-etf-compare">科技基金比较</Link>
          <Link to="/notes">单只基金笔记</Link>
        </p>
        <nav className="etf-guide__nav" aria-label="ETF 流派目录">
          {layers.map(layer => (
            <div key={layer.id} className="etf-guide__layer-nav">
              <span className="etf-guide__layer-name">{layer.label}</span>
              <span className="etf-guide__layer-links">
                {layer.list.map(s => <a key={s.id} href={`#${s.id}`} onClick={() => openFold(s.id)} className="tag">{shortTitle(s)}</a>)}
              </span>
            </div>
          ))}
        </nav>
      </header>

      {layers.map(layer => (
        <div key={layer.id} className="etf-layer" role="group" aria-labelledby={`etf-layer-${layer.id}`}>
          <p className="etf-layer__head">
            <strong id={`etf-layer-${layer.id}`}>{layer.label}</strong>
            <span>{layer.hint}</span>
            {layer.links?.map(l => <Link key={l.to} to={l.to}>{l.text}</Link>)}
          </p>
          {layer.list.map(school => (
            <PlainFold key={school.id} id={school.id} className="etf-school" half={HALF.has(school.id)} title={school.title} plain={school.idea}>
              <div className="etf-school__list">
                {school.etfs.map(etf => <EtfCard key={etf.ticker} etf={etf} />)}
              </div>
            </PlainFold>
          ))}
        </div>
      ))}
      <footer>
        <p className="etf-guide__sourced">已附出处 {sourcedCount}/{allEtfs.length}</p>
        <p className="etf-guide__sourced">{ETF_DISCLAIMER}</p>
      </footer>
    </Page>
  )
}
