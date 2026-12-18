import React from 'react'
import { QUADRANTS, cycleReadout } from '../../macro/cycle'
import { useMacroSnapshot } from '../../macro/useMacroSnapshot'
import { Link } from 'react-router-dom'
import { CORE_QUALITY, GOOD_COMPANY_BASELINE, GOOD_COMPANY_BY_TYPE, QUADRANT_TILTS, SCREENING_DISCIPLINE, SCREENING_GATES } from '../../plan/screening'
import { CheckCircle2, Filter, Gauge, ShieldCheck } from 'lucide-react'
import { Bullets, Card, Note, Pill, grid } from './planUi'

const LENS_TONE = { 周期: 'red', 巴菲特: 'blue', 林奇: 'yellow', 辅助: 'gray', 纪律: 'green' } as const

const DIR_ARROW = { up: '↑', down: '↓', flat: '→' } as const

const CycleCard: React.FC = () => {
  const { snap, error } = useMacroSnapshot()
  if (!snap) return <Card title="周期定位（自动）" icon={<Gauge size={18} />}><p className="plan-small plan-muted">{error ? '快照暂不可用，请到风险仪表盘刷新。' : '正在读取宏观快照…'}</p></Card>
  const c = cycleReadout(snap)
  const cur = c.quadrant
  return (
    <Card title="周期定位（自动）" icon={<Gauge size={18} />} right={<span className="plan-small plan-muted">快照 {snap.generatedAt.slice(0, 10)}</span>}>
      <div className={grid(250)}>
        {([['增长', c.growth], ['通胀', c.inflation]] as const).map(([name, a]) => (
          <div key={name}>
            <div className="plan-strong">{name} {DIR_ARROW[a.dir]} {a.label}</div>
            <div className="plan-xs plan-muted">{a.detail}</div>
          </div>
        ))}
      </div>
      <p className="plan-body plan-strong plan-mt">{cur ? `当前象限：${QUADRANTS[cur].name}（${QUADRANTS[cur].tag}）` : '增长与通胀信号分歧或持平，暂不归入象限：不做倾斜，按常态走。'}</p>
      <div className="ui-table-wrap plan-table-wrap">
        <table className="ui-table plan-table">
          <thead><tr>{['象限', '更容易出机会', '更要谨慎', '选股动作'].map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>
            {QUADRANT_TILTS.map(t => (
              <tr key={t.key} className={t.key === cur ? 'is-current' : undefined} aria-current={t.key === cur ? 'true' : undefined}>
                <td className="plan-strong plan-nowrap">{QUADRANTS[t.key].name}{t.key === cur ? ' ← 当前' : ''}</td>
                <td className="plan-small">{t.favor}</td>
                <td className="plan-small">{t.careful}</td>
                <td className="plan-small plan-muted">{t.action}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="plan-kicker plan-mt">债务周期（长期背景，只决定对杠杆的容忍度，不用来择时）</div>
      <div className="ui-table-wrap plan-table-wrap">
        <table className="ui-table plan-table">
          <thead><tr>{['读数', '最新', '约一年前', '含义'].map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>
            {c.debt.map(d => (
              <tr key={d.name}>
                <td className="plan-strong">{d.name}</td>
                <td>{Number(d.latest.toFixed(2))} {d.unit}</td>
                <td>{d.prior === null ? '—' : `${Number(d.prior.toFixed(2))} ${d.unit}`}</td>
                <td className="plan-small plan-muted">{d.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="plan-mt">
        <Note tone="gray">四象限是历史倾向，不是预测：同一象限里不同公司的结果差别很大。方向用最近几期与更早几期的差判断并带死区，信号相互矛盾时不硬归类。周期决定先找哪一类，不决定买不买；买不买仍由后面几关决定。</Note>
      </div>
    </Card>
  )
}

export const ScreeningFlow: React.FC = () => (
  <div className="ui-stack ui-stack--lg">
    <Card title="从周期到持有：八道关" icon={<Filter size={18} />} accent="var(--system-blue)">
      <p className="plan-body">达利欧的周期定风向（先找哪一类），林奇定节奏（分类、主导变量、何时买卖），巴菲特定边界（能力圈、质地、价格）。标准只有一句：好公司，合理价格。每一关只回答一个问题，过不了就停在这一关，不往下走。</p>
      <nav className="annual-gates" aria-label="跳到选股步骤">
        {SCREENING_GATES.map(g => <a href={'#gate-' + g.id} key={g.id}>
          <b>{g.step}</b>{g.title.split('：')[0]}
        </a>)}
      </nav>
      <Note tone="gray">不设盈亏比硬门槛；护城河通过率和主动额度单只上限沿用站内现有规则。本页是流程，不是荐股。</Note>
    </Card>
    <CycleCard />
    <ol className="plan-gates" aria-label="选股八道关">
      {SCREENING_GATES.map(g => (
        <li key={g.id} id={'gate-' + g.id}>
          <Card>
            <div className="ui-cluster plan-mb-sm">
              <div className="plan-step-num" aria-hidden="true">{g.step}</div>
              <h3 className="plan-card__title">{g.title}</h3>
              <Pill tone={LENS_TONE[g.lens]}>{g.lens}</Pill>
              <Link to={g.to} className="plan-small">{g.link} →</Link>
            </div>
            <p className="plan-strong">{g.question}</p>
            <Bullets items={g.actions} tone={LENS_TONE[g.lens]} />
            <div className={`${grid(250)} plan-mt`}>
              <div><div className="plan-kicker plan-kicker--do">通过条件</div><div className="plan-small">{g.pass}</div></div>
              <div><div className="plan-kicker">产出</div><div className="plan-small">{g.out}</div></div>
            </div>
          </Card>
        </li>
      ))}
    </ol>
    <Card title="好公司，合理价格：到底怎么判" icon={<CheckCircle2 size={18} />}>
      <div className="plan-kicker plan-kicker--do">第一块：共同底线（任何类型都要过）</div>
      <Bullets items={GOOD_COMPANY_BASELINE} tone="green" />
      <div className="plan-kicker plan-mt">第二、三块：按林奇类型分别判断</div>
      <div className="ui-table-wrap plan-table-wrap">
        <table className="ui-table plan-table">
          <thead><tr>{['类型', '好公司标准', '合理价格（同类关注度）'].map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>
            {GOOD_COMPANY_BY_TYPE.map(t => (
              <tr key={t.type}>
                <td className="plan-strong plan-nowrap">{t.type}</td>
                <td className="plan-small">{t.good}</td>
                <td className="plan-small">{t.price}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="plan-kicker plan-kicker--do plan-mt">最严一档：核心白马（稳健型、缓慢增长型，底仓和长期持有）</div>
      <p className="plan-small plan-muted plan-mb-sm">三条全过，一项不过就放弃。不用于成长、反转、周期型：它们刚经历亏损或上市不久，没有 10 年 ROE，按这条会被误杀，应按上表各自的标准。</p>
      <div className="ui-table-wrap plan-table-wrap">
        <table className="ui-table plan-table">
          <thead><tr>{['硬指标', '标准', '怎么核实'].map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>
            {CORE_QUALITY.map(c => (
              <tr key={c.name}>
                <td className="plan-strong plan-nowrap">{c.name}</td>
                <td className="plan-small">{c.rule}</td>
                <td className="plan-small plan-muted">{c.check}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="plan-mt">
        <Note tone="gray">口径来自公司研究页「分组规则」，由脚本统一计算，只用于初筛，边界公司会分错；同类关注度只在同类型内比较，周期股的「高」与成长股的「高」标准不同，不能跨类比。护城河只检验财务痕迹，不能证明护城河本身。</Note>
      </div>
    </Card>
    <Card title="四条纪律" icon={<ShieldCheck size={18} />}>
      <div className={grid(250)}>
        {SCREENING_DISCIPLINE.map(r => (
          <div key={r.title}><div className="plan-strong">{r.title}</div><div className="plan-small plan-muted">{r.detail}</div></div>
        ))}
      </div>
    </Card>
  </div>
)
