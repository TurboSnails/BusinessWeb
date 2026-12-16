// 研究库 · 总览（2026-12-06）：按新标准把综合排名里的每一项放进四个篮子。
// 档位读 strategy-ranking.ts，Δ 读数读 objective-rescore.json，不手抄数字。
import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { BASKET_INFO, BASKET_ORDER, BASKET_ENTRIES, BASKET_PLAIN, basketEntries, type BasketEntry } from './data/library-baskets'
import { SLOT_LABEL, SLOT_ORDER, placeText, type Slot } from './data/strategy-ranking'
import { OBJECTIVE, pp, worst2008Text } from './data/objective-rescore'
import { MARKET_PICKS, comboText } from './data/market-picks'
import { evaluation, comparisons } from './data/evaluation'
import { gapText, gradeLabel, hasMinus } from './data/grade'

/** 卡片小字：Δ年化 / Δ回撤 / 2008 最差回撤 / 编号 */
export function basketNumbers(e: BasketEntry): string {
  const c = e.obj
  if (!c) return `没法按新标准打分 · ${e.rank.ledger}`
  return `对${c.hold.label} Δ年化 ${pp(c.dR)} · Δ回撤 ${pp(c.dD)} · ${worst2008Text(c)} · ${e.rank.ledger}`
}

function Evaluation({ entry }: { entry: BasketEntry }): JSX.Element {
  const { decision, metrics } = evaluation(entry)
  return (
    <details className="lab-evaluation" data-testid={`evaluation-${entry.rank.id}`}>
      <summary>五维评价 · {decision}</summary>
      {entry.obj && <p>{entry.obj.study} {entry.obj.key} · {entry.obj.window.join(' 至 ')} · 对{entry.obj.hold.label}</p>}
      <dl>{metrics.map(([title, text]) => <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}</dl>
    </details>
  )
}

export default function LibraryOverview({ onOpen, onAll, onForward }: {
  /** 打开综合排名里的那一行 */
  onOpen(rankId: string): void
  onAll(): void
  onForward(): void
}): JSX.Element {
  const n = OBJECTIVE.counts
  const [slot, setSlot] = useState<Slot | 'any'>('any')
  const inSlot = (e: BasketEntry): boolean => slot === 'any' || e.rank.slot.includes(slot)
  return (
    <>
      <section className="lab-overview lab-intro" aria-labelledby="lab-intro-title" data-testid="lab-intro">
        <h2 id="lab-intro-title" className="lab-overview__title">策略评价与证据</h2>
        <p className="lab-intro__p">
          总览精选 {BASKET_ENTRIES.length} 项，分为历史证据较足、回测好但证据还不够、在验证、不用了。每一项研究的原判定见「全部研究」。展开五维评价可查看收益、风险、增量价值、可靠性和可执行性。
        </p>
        <p className="lab-intro__p">
          历史回测标准为和一直满仓持有比，年化多出的要大于回撤加深的，年化最多少 1 个百分点（按整段平均年化算，不要求每一年）。不设回撤上限，但每项都要说清 2008 年那种危机里最深跌多少。
        </p>
        <p className="lab-intro__p lab-intro__small">
          {OBJECTIVE.asOf} 复算中，对持有过线的 {n.pass} 个写法里，{comparisons.both} 个对第二对照也过线，{comparisons.holdOnly} 个不过线，{comparisons.unknown} 个缺数据。第二对照可能是原规则或固定仓位。分档不自动改变仓位。
        </p>
      </section>

      <section className="lab-overview" aria-label="最新策略研究">
        <h2 className="lab-basket__title">第三阶段策略优化 · L-151</h2>
        <p className="lab-overview__hint">红利低波与四宽基择时各半，在四个主场景均过线，但 2025 年起年化落后规则④ 1.028 个百分点。暂不改仓位。</p>
        <Link className="lab-textbtn" to="?tab=vol#lab-optimization">查看五组改动和 26 个回测场景 →</Link>
      </section>

      <section className="lab-overview lab-picks" aria-labelledby="lab-picks-title" data-testid="lab-picks">
        <h2 id="lab-picks-title" className="lab-basket__title">各市场历史回测排名第一</h2>
        <p className="lab-overview__hint">每个部分取 A / B 档里排最前的一项：先比字母，同字母不带「−」的在前。再对照你在用的规则和三维组合回测。</p>
        <ol className="lab-rcards lab-picks__list">
          {MARKET_PICKS.map(p => (
            <li key={p.slot} className="lab-rcard lab-pick" data-testid={`lab-pick-${p.slot}`}>
              <div className="lab-pick__body">
                <span className="lab-pick__slot">{SLOT_LABEL[p.slot]}</span>
                {p.top ? (
                  <button type="button" className="lab-textbtn lab-pick__name" onClick={() => onOpen(p.top!.id)} data-testid={`lab-pick-top-${p.slot}`}>
                    {gradeLabel(p.top)} 档 · {p.top.name}
                  </button>
                ) : <span className="lab-pick__name">暂无 A / B 档研究</span>}
                {p.top ? <span className="lab-bcard__plain">{BASKET_PLAIN[p.top.id]}</span> : null}
                {p.top && gapText(p.top) ? <span className="lab-grade__gap">证据不足：{gapText(p.top)}</span> : null}
                <span className="lab-pick__mine" data-testid={`lab-pick-mine-${p.slot}`}>你在用：{p.mine}</span>
                {p.combo ? <span className="lab-bcard__nums" data-testid={`lab-pick-combo-${p.slot}`}>{comboText(p.combo)}</span> : null}
              </div>
            </li>
          ))}
        </ol>
      </section>

      <div className="lab-chips lab-slot-filter" role="group" aria-label="按组合部分筛选" data-testid="lab-slot-filter">
        <button type="button" className="lab-chip" aria-pressed={slot === 'any'} onClick={() => setSlot('any')}>
          全部 <span className="lab-chip__count">{BASKET_ENTRIES.length}</span>
        </button>
        {SLOT_ORDER.map(s => (
          <button key={s} type="button" className="lab-chip" aria-pressed={slot === s} onClick={() => setSlot(s)} data-testid={`lab-slot-${s}`}>
            {SLOT_LABEL[s]} <span className="lab-chip__count">{BASKET_ENTRIES.filter(e => e.rank.slot.includes(s)).length}</span>
          </button>
        ))}
      </div>

      {BASKET_ORDER.map(b => {
        const list = basketEntries(b).filter(inSlot)
        const info = BASKET_INFO[b]
        const headId = `lab-basket-${b}-title`
        return (
          <section key={b} className="lab-overview lab-basket" data-basket={b} aria-labelledby={headId} data-testid={`lab-basket-${b}`}>
            <h2 id={headId} className="lab-basket__title">
              {info.label}
              <span className="lab-basket__count">{list.length} 项</span>
              <span className="lab-basket__tiers">{info.tiers}</span>
            </h2>
            <p className="lab-overview__hint">{info.hint}</p>
            {list.length === 0 ? <p className="lab-overview__hint" data-testid={`lab-basket-${b}-empty`}>这一部分在这篮里没有研究。</p> : null}
            <ol className="lab-rcards">
              {list.map(e => (
                <li key={e.rank.id} className="lab-rcard lab-bcard" data-basket={b}>
                  <button type="button" className="lab-rcard__btn" onClick={() => onOpen(e.rank.id)} data-testid={`lab-bcard-${e.rank.id}`}>
                    <span className="lab-rcard__title"><span className="lab-grade" data-minus={hasMinus(e.rank) ? 'true' : undefined} data-testid={`lab-bcard-grade-${e.rank.id}`}>{gradeLabel(e.rank)}</span>{e.rank.name}</span>
                    <span className="lab-bcard__place" data-testid={`lab-bcard-place-${e.rank.id}`}>{placeText(e.rank)}<span className="lab-bcard__use">：{e.rank.use}</span></span>
                    <span className="lab-bcard__plain">{e.plain}</span>
                    <span className="lab-bcard__nums" data-testid={`lab-bcard-nums-${e.rank.id}`}>{basketNumbers(e)}</span>
                    {gapText(e.rank) ? <span className="lab-grade__gap" data-testid={`lab-bcard-gap-${e.rank.id}`}>缺：{gapText(e.rank)}</span> : null}
                    <span className="lab-rcard__go" aria-hidden="true">分档理由 →</span>
                  </button>
                  <Evaluation entry={e} />
                </li>
              ))}
            </ol>
          </section>
        )
      })}

      <p className="lab-overview__hint lab-recount" data-testid="lab-recount">
        复算（{OBJECTIVE.ledger}）：{n.scorable} 个能比的候选里，{n.pass} 个过线、{n.guard} 个被年化护栏挡住、{n.fail} 个不过线；另有 {n.unscorable} 个原研究只报夏普或超额，没法打分。
        过线不等于能用：事后挑选、近期失效、要借钱的都不算。{' '}
        <button type="button" className="lab-textbtn" onClick={onAll}>看全部研究的读数和分档 →</button>
        {' '}
        <button type="button" className="lab-textbtn" onClick={onForward}>什么时候会有新结论 →</button>
      </p>
    </>
  )
}
