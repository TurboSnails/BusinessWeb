// 研究库 · 总览（2026-12-06）：按新标准把综合排名里的每一项放进三个篮子。
// 档位读 strategy-ranking.ts，Δ 读数读 objective-rescore.json，不手抄数字。
import React, { useState } from 'react'
import { BASKET_INFO, BASKET_ORDER, BASKET_ENTRIES, BASKET_PLAIN, basketEntries, type BasketEntry } from './data/library-baskets'
import { SLOT_LABEL, SLOT_ORDER, placeText, type Slot } from './data/strategy-ranking'
import { OBJECTIVE, pp, worst2008Text } from './data/objective-rescore'
import { MARKET_PICKS, comboText } from './data/market-picks'
import { gapText, gradeLabel, hasMinus } from './data/grade'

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
  const [slot, setSlot] = useState<Slot | 'any'>('any')
  const inSlot = (e: BasketEntry): boolean => slot === 'any' || e.rank.slot.includes(slot)
  return (
    <>
      <section className="lab-overview lab-intro" aria-labelledby="lab-intro-title" data-testid="lab-intro">
        <h2 id="lab-intro-title" className="lab-overview__title">做过的研究，现在哪些能用</h2>
        <p className="lab-intro__p">
          这里收着做过的每一项研究。按新标准分成四篮：可以用、回测好但证据还不够、在验证、不用了。字母看回测，带「−」的是证据不足。
        </p>
        <p className="lab-intro__p">
          标准只有一条：和一直满仓持有比，年化多出的要大于回撤加深的，年化最多少 1 个百分点（按整段平均年化算，不要求每一年）。不设回撤上限，但每项都要说清 2008 年那种危机里最深跌多少。
        </p>
        <p className="lab-intro__p lab-intro__small">
          每张卡都标了研究用的是哪个市场、放在组合哪一部分用；下面可以按部分筛选。分篮只看是否通过验收，不看国内买不买得到；只是重新排序，每项研究原来的结论一条不改。你的仓位以综合策略为准。
        </p>
      </section>

      <section className="lab-overview lab-picks" aria-labelledby="lab-picks-title" data-testid="lab-picks">
        <h2 id="lab-picks-title" className="lab-basket__title">各市场首选</h2>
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
                ) : <span className="lab-pick__name">还没有可用的研究</span>}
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
