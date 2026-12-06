// 研究库 · 总览（2026-12-06）：按新标准把综合排名里的每一项放进三个篮子。
// 档位读 strategy-ranking.ts，Δ 读数读 objective-rescore.json，不手抄数字。
import React from 'react'
import { BASKET_INFO, BASKET_ORDER, basketEntries, type BasketEntry } from './data/library-baskets'
import { OBJECTIVE, pp, worst2008Text } from './data/objective-rescore'

/** 卡片小字：Δ年化 / Δ回撤 / 2008 最差回撤 / 编号 */
export function basketNumbers(e: BasketEntry): string {
  const c = e.obj
  if (!c) return `没法按新标准打分 · ${e.rank.ledger}`
  return `对${c.hold.label} Δ年化 ${pp(c.dR)} · Δ回撤 ${pp(c.dD)} · ${worst2008Text(c)} · ${e.rank.ledger}`
}

export default function LibraryOverview({ onOpen, onAll, onForward }: {
  /** 打开综合排名里的那一行 */
  onOpen(rankId: string): void
  onAll(): void
  onForward(): void
}): JSX.Element {
  const n = OBJECTIVE.counts
  return (
    <>
      <section className="lab-overview lab-intro" aria-labelledby="lab-intro-title" data-testid="lab-intro">
        <h2 id="lab-intro-title" className="lab-overview__title">做过的研究，现在哪些能用</h2>
        <p className="lab-intro__p">
          这里收着做过的每一项研究。按 {OBJECTIVE.asOf} 定的标准，分成三篮：可以用、在验证、不用了。
        </p>
        <p className="lab-intro__p">
          标准只有一条：和一直满仓持有比，年化多出的要大于回撤加深的，年化最多少 1 个百分点。不设回撤上限，但每项都要说清 2008 年那种危机里最深跌多少。
        </p>
        <p className="lab-intro__p lab-intro__small">
          分篮只是重新排序，每项研究原来的结论一条不改。你的仓位以综合策略为准。
        </p>
      </section>

      {BASKET_ORDER.map(b => {
        const list = basketEntries(b)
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
            <ol className="lab-rcards">
              {list.map(e => (
                <li key={e.rank.id} className="lab-rcard lab-bcard" data-basket={b}>
                  <button type="button" className="lab-rcard__btn" onClick={() => onOpen(e.rank.id)} data-testid={`lab-bcard-${e.rank.id}`}>
                    <span className="lab-rcard__title">{e.rank.name}</span>
                    <span className="lab-bcard__plain">{e.plain}</span>
                    <span className="lab-bcard__nums" data-testid={`lab-bcard-nums-${e.rank.id}`}>{basketNumbers(e)}</span>
                    <span className="lab-rcard__go" aria-hidden="true">分档理由 →</span>
                  </button>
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
