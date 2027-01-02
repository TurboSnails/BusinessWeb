// 通过检验页 · 按新目标（2026-12-06）：每项的复算读数与综合排名档位。
// 读数来自「按新目标复算」（L-142）与综合排名，不手抄数字；只是描述，各项原来的检验结论不变。
import React from 'react'
import { Details } from '../components/ui/Details'
import { Link } from 'react-router-dom'
import {
  OBJECTIVE,
  OBJ_STATUS_LABEL,
  findCandidate,
  pp,
  worst2008Text,
  type ObjCandidate,
  type ObjStatus,
} from '../features/strategy-lab/data/objective-rescore'
import { comparisonText } from '../features/strategy-lab/data/evaluation'
import { RANKING, TIER_INFO, type RankEntry, type Tier } from '../features/strategy-lab/data/strategy-ranking'
import { gapText, gradeLabel, gradeRank, hasMinus } from '../features/strategy-lab/data/grade'
import type { VerifiedItem } from './VerifiedStrategies.data'

export type VfObjStatus = ObjStatus | 'none'
export const VF_OBJ_LABEL: Record<VfObjStatus, string> = { ...OBJ_STATUS_LABEL, none: '无法打分' }

export type VfGroup = 'keep' | 'watch' | 'skip'
export const VF_GROUP_LABEL: Record<VfGroup, string> = {
  keep: '按新目标仍值得看',
  watch: '证据待补',
  skip: '按新目标不建议照做',
}
const GROUP_OF: Record<Tier, VfGroup> = { base: 'keep', A: 'keep', B: 'keep', C: 'watch', D: 'skip' }
/** 带减号（回测好、证据不足）的 A / B 不算「仍值得看」，归到「证据待补」 */
const groupOf = (r: RankEntry): VfGroup => (hasMinus(r) ? 'watch' : GROUP_OF[r.tier])

export interface VfObjective {
  rank: RankEntry
  tier: Tier
  group: VfGroup
  candidate: ObjCandidate | null
  status: VfObjStatus
  reason: string
}

export function verifiedObjective(item: Pick<VerifiedItem, 'ledger' | 'objectiveKey' | 'rank' | 'objNote'>): VfObjective {
  const rank = RANKING.find(r => r.id === item.rank)
  if (!rank) throw new Error(`通过检验：综合排名里找不到 ${item.rank}`)
  const obj = item.objectiveKey == null ? null : findCandidate(item.ledger, item.objectiveKey)
  // 合并到失效组的研究共用 D 档，数字按各自页签的候选读取。
  if (rank.id !== 'decayed' && rank.objRef && (obj?.study !== rank.objRef.study || obj.key !== rank.objRef.key)) {
    throw new Error(`通过检验：${item.ledger} 的展示候选与排名依据不符`)
  }
  return {
    rank,
    tier: rank.tier,
    group: groupOf(rank),
    candidate: obj,
    status: obj ? obj.status : 'none',
    reason: item.objNote ?? rank.objective,
  }
}

/** 按综合排名排序：A → A− → B → B− → C → D，同档按排名表里的先后；同一行合并的几项保持原顺序 */
export function byTier<T extends Pick<VerifiedItem, 'ledger' | 'objectiveKey' | 'rank' | 'objNote'>>(items: readonly T[]): T[] {
  const key = (x: T): [number, number] => {
    const o = verifiedObjective(x)
    return [o.tier === 'base' ? -1 : gradeRank(o.rank), RANKING.indexOf(o.rank)]
  }
  return [...items].sort((a, b) => {
    const [ta, ra] = key(a)
    const [tb, rb] = key(b)
    return ta - tb || ra - rb
  })
}

const PILL: Record<VfObjStatus, string> = { pass: 'pass', guard: 'partial', fail: 'fail', none: 'none' }
const gradeShort = (r: RankEntry): string => (r.tier === 'base' ? '基准' : `${gradeLabel(r)} 档`)

export function VfObjPill({ status }: { status: VfObjStatus }): JSX.Element {
  return <span className="vf-obj-pill" data-s={PILL[status]}>{VF_OBJ_LABEL[status]}</span>
}

export function VfTierPill({ rank }: { rank: RankEntry }): JSX.Element {
  const minus = hasMinus(rank)
  return (
    <span className="vf-tier" data-tier={rank.tier} data-minus={minus ? '' : undefined} title={minus ? `${TIER_INFO[rank.tier].label}；证据不足` : TIER_INFO[rank.tier].label}>
      {gradeShort(rank)}
    </span>
  )
}

/** 一览表里的短读数：Δ年化 / Δ回撤 */
export function shortDelta(o: VfObjective): string {
  if (!o.candidate) return '未纳入本次复算'
  const c = o.candidate
  return `${c.key} · Δ年化 ${pp(c.dR)} / Δ回撤 ${pp(c.dD)}`
}

/** 页面开头：新目标是什么、这页的项目和它是什么关系、三组各有哪些 */
export function VerifiedObjectiveLead({ items, onPick }: {
  items: readonly (VerifiedItem & { obj: VfObjective })[]
  onPick(id: VerifiedItem['id']): void
}): JSX.Element {
  const groups = (['keep', 'watch', 'skip'] as VfGroup[]).map(g => ({ g, list: items.filter(x => x.obj.group === g) }))
  return (
    <section className="vf-objective" aria-labelledby="vf-objective-title" data-testid="verified-objective">
      <h2 id="vf-objective-title" className="vf-objective__title">按新目标怎么看这 {items.length} 项（{OBJECTIVE.asOf}）</h2>
      <ul className="vf-objective__groups" data-testid="verified-objective-groups">
        {groups.map(({ g, list }) => (
          <li key={g} data-group={g}>
            <strong>{VF_GROUP_LABEL[g]}（{list.length} 项）：</strong>
            {list.length ? list.map((x, i) => (
              <React.Fragment key={x.id}>
                {i > 0 ? '、' : ''}
                <button type="button" className="vf-link" onClick={() => onPick(x.id)}>{x.label}</button>
                <span className="vf-muted-inline">（{gradeShort(x.obj.rank)}）</span>
              </React.Fragment>
            )) : '无'}
          </li>
        ))}
      </ul>
      <p className="vf-muted" data-testid="verified-objective-rule">
        <strong>新目标：</strong>和一直满仓持有的基准比（美股是标普 500，A 股、港股是本地指数，单项研究用它替代的那个指数），年化多出的百分点要大于最大回撤加深的百分点，而且年化最多少 1 个百分点；不设回撤上限，但每项都要说清 2008 级别的危机里最深跌多少。
      </p>
      <p className="vf-muted" data-testid="verified-objective-discipline">
        <strong>和原来的检验是什么关系：</strong>下面每一项都通过了当初事先写定的门槛，这个结论不改。按新目标的读数是拿已经看过的数据复算的描述（{OBJECTIVE.counts.scorable} 个能比的写法里 {OBJECTIVE.counts.pass} 个过线），档位沿用
        <Link to="/invest/strategy-lab?tab=all#lab-ranking">综合排名</Link>（字母看回测，带「−」的是回测好但证据不足，归到证据待补）；新过线的写法要另写预注册、用没见过的数据检验后才算数。页签按档位排，A 档在前、D 档在后。
      </p>
    </section>
  )
}

/** 每个页签开头：这一项按新目标的状态、档位、2008 级别危机最深回撤与一句话理由 */
export function VerifiedObjectiveCard({ o, historicalOnly = false }: { o: VfObjective; historicalOnly?: boolean }): JSX.Element {
  const c = o.candidate
  return (
    <section className="vf-objcard" data-group={o.group} aria-label="按新目标" data-testid="verified-objcard">
      <p className="vf-objcard__head">
        <strong className="vf-objcard__label">按新目标</strong>
        <VfObjPill status={o.status} />
        <VfTierPill rank={o.rank} />
        <span className="vf-objcard__group">{historicalOnly ? '历史复算，待核对' : VF_GROUP_LABEL[o.group]}</span>
      </p>
      {gapText(o.rank) ? <p className="vf-objcard__gap" data-testid="verified-objcard-gap">证据不足：{gapText(o.rank)}</p> : null}
      <Details foldId="objective">
        <summary>看具体数字和理由</summary>
        {!historicalOnly && <p className="vf-objcard__reason" data-testid="verified-objcard-reason">{o.reason}</p>}
      {c ? (
        <p className="vf-objcard__nums" data-testid="verified-objcard-nums">
          候选 {c.study} {c.key} 对{c.hold.label} Δ年化 {pp(c.dR)}、Δ回撤 {pp(c.dD)} 个百分点（{c.window[0] || '全期'}{c.window[1] ? ` 至 ${c.window[1]}` : ''}）；{worst2008Text(c)}。
          <br />{comparisonText(c)}。
        </p>
      ) : (
        <p className="vf-objcard__nums" data-testid="verified-objcard-nums">L-142 未收录同口径候选，没法按新目标打分。L-153 的补充描述保留原分档。</p>
      )}
      <p className="vf-muted">档位说明：{TIER_INFO[o.tier].text} 当初的检验结论不变。</p>
      </Details>
    </section>
  )
}
