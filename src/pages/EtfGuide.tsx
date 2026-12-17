import React from 'react'
import { Link } from 'react-router-dom'
import { ETF_DISCLAIMER, ETF_SCHOOLS, type EtfItem, type EtfSchool } from '../data/etfGuide'
import { Page } from '../components/ui'
import '../styles/etf-guide.css'

/** 品类分层：沿用原有章节顺序与编号，只在上面加一层，章节锚点不变 */
const LAYERS: { id: string; label: string; hint: string; schools: string[]; links?: { to: string; text: string }[] }[] = [
  {
    id: 'core',
    label: '股票核心与风格',
    hint: '一～四：买整个市场，或按规则偏向某类特征',
    schools: ['broad', 'factor', 'dividend', 'divlowvol'],
    links: [{ to: '/notes?kind=broad', text: '宽基 ETF 笔记' }],
  },
  {
    id: 'scope',
    label: '主题与区域',
    hint: '五～七：押一条产业链，或分散到美国之外、投向 A 股港股',
    schools: ['theme', 'global', 'cn'],
    links: [
      { to: '/invest/tech-etf-compare', text: '科技 ETF 比较' },
      { to: '/notes?kind=sector', text: '行业与主题 ETF 笔记' },
    ],
  },
  {
    id: 'defense',
    label: '债券与商品',
    hint: '八～九：压舱石、对冲与分散',
    schools: ['bond', 'commodity'],
  },
  {
    id: 'tools',
    label: '收益增强与杠杆',
    hint: '十～十一：期权现金流与短线工具，风险结构和前面不同',
    schools: ['income', 'leverage'],
  },
]

const shortTitle = (s: EtfSchool): string => s.title.replace(/^[^、]+、/, '').split('：')[0]

function EtfCard({ etf }: { etf: EtfItem }): JSX.Element {
  return (
    <article className="etf-item">
      <header className="etf-item__head">
        <h3>{etf.ticker}</h3>
        <span className="tag">{etf.fromVideo ? '视频提到' : etf.issuer}</span>
        <p className="skill-card__alias">{etf.name} · {etf.issuer}</p>
      </header>
      <p className="etf-item__focus">{etf.focus}</p>
      <dl className="etf-item__facts">
        <div><dt>跟踪</dt><dd>{etf.tracks}</dd></div>
        <div><dt>适合</dt><dd>{etf.fit}</dd></div>
        <div className="etf-item__risk"><dt>风险</dt><dd>{etf.risk}</dd></div>
      </dl>
      <p className="etf-item__intro">{etf.intro}</p>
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

  return (
    <Page className="animate-fade-in etf-guide">
      <header className="page-head">
        <h1 className="visually-hidden">ETF 类型与风险</h1>
        <p>从宽基到因子、红利、主题、债券、商品，每个流派选出主要代表，说明它跟踪什么、适合谁、风险在哪。</p>
        <p className="etf-guide__disclaimer">{ETF_DISCLAIMER}</p>
        <p className="etf-guide__related">
          <span>查具体产品：</span>
          <Link to="/industry-etf">基金清单</Link>
          <Link to="/invest/tech-etf-compare">科技 ETF 比较</Link>
          <Link to="/notes">ETF 研究笔记</Link>
        </p>
        <nav className="etf-guide__nav" aria-label="ETF 流派目录">
          {layers.map(layer => (
            <div key={layer.id} className="etf-guide__layer-nav">
              <span className="etf-guide__layer-name">{layer.label}</span>
              <span className="etf-guide__layer-links">
                {layer.list.map(s => <a key={s.id} href={`#${s.id}`} className="tag">{shortTitle(s)}</a>)}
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
            <section key={school.id} id={school.id} className="hub-group etf-school" aria-labelledby={`${school.id}-title`}>
              <h2 id={`${school.id}-title`}>{school.title}</h2>
              <p className="hub-group__hint">{school.idea}</p>
              <div className="etf-school__list">
                {school.etfs.map(etf => <EtfCard key={etf.ticker} etf={etf} />)}
              </div>
            </section>
          ))}
        </div>
      ))}
    </Page>
  )
}
