import { stressPercent, stressPhase } from './stressPhase'
import React from 'react'
import type { StressComponentState, StressSignalData } from './StressSignalCard'
import { BOFA_COUNTS, COMPONENT_META, EXTRA_PROXIES, MOVE_GROUP_LABEL, type MoveGroup } from './stressComponents'

const GROUPS: MoveGroup[] = ['vol', 'credit', 'funding', 'hedge', 'flow']
/** 变化条的刻度范围（±2 个标准差，超出贴边） */
const BAR_SPAN = 2

type Move = 'hit' | 'up' | 'down' | 'missing'
const MOVE_LABEL: Record<Move, string> = { hit: '明显上升', up: '小幅上升', down: '回落', missing: '暂缺' }

function moveOf(c: StressComponentState): Move {
  if (c.status !== 'ok') return 'missing'
  if (c.hit) return 'hit'
  if (c.dz === null || c.dz === undefined) return 'up'
  return c.dz > 0 ? 'up' : 'down'
}

const num = (v: number | null | undefined, digits: number): string => (v === null || v === undefined ? '—' : v.toFixed(digits).replace('-', '−'))
const signed = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`

/** z 的口语说法：相对 1988 年以来的常态偏高还是偏低 */
function levelText(z: number): string {
  const a = Math.abs(z)
  if (a < 0.5) return '接近常态'
  return `${z > 0 ? '高于' : '低于'}常态 ${a.toFixed(1)} 个标准差`
}

/** 10 日变化条：中线为 0，竖线为门槛（SVG 属性定位，不用内联样式） */
function DeltaBar({ dz, delta }: { dz: number; delta: number }): JSX.Element {
  const clamp = Math.max(-BAR_SPAN, Math.min(BAR_SPAN, dz))
  const at = (x: number): number => ((x + BAR_SPAN) / (2 * BAR_SPAN)) * 100
  const left = Math.min(at(0), at(clamp))
  const width = Math.abs(at(clamp) - at(0))
  return (
    <svg className="us-stress__dbar" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <rect className="us-stress__dbar-track" x="0" y="1" width="100" height="6" rx="3" />
      <rect className="us-stress__dbar-fill" data-hit={dz > delta ? 'true' : 'false'} x={left} y="1" width={width} height="6" />
      <rect className="us-stress__dbar-zero" x={at(0) - 0.4} y="0" width="0.8" height="8" />
      <rect className="us-stress__dbar-mark" x={at(delta) - 0.8} y="0" width="1.6" height="8" />
    </svg>
  )
}

function Row({ c, delta, asOf }: { c: StressComponentState; delta: number; asOf: string }): JSX.Element {
  const meta = COMPONENT_META[c.id]
  const move = moveOf(c)
  const unit = meta?.unit ? ` ${meta.unit}` : ''
  const digits = meta?.digits ?? 2
  const hasValues = c.v !== undefined || c.v10 !== undefined
  const stale = c.lastObs && c.lastObs < asOf ? c.lastObs : null
  return (
    <li className="us-stress__move" data-move={move}>
      <span className="us-stress__map-name">{c.name}</span>
      <span className="us-stress__map-tags"><span className="us-stress__tag" data-status={move === 'hit' ? 'hit' : 'plain'}>{MOVE_LABEL[move]}</span></span>
      {move === 'missing' ? (
        <span className="us-stress__map-detail">{c.lastObs ? `最后一笔读数在 ${c.lastObs}，太旧了，观测日不计入。` : '本次没取到数据，观测日不计入。'}</span>
      ) : (
        <>
          {hasValues && (
            <span className="us-stress__move-value">
              10 个交易日前 {num(c.v10, digits)} → 当日 <strong>{num(c.v, digits)}</strong>{unit}
              {stale && <span className="us-market__muted">（读数截至 {stale}）</span>}
            </span>
          )}
          {typeof c.dz === 'number' && (
            <span className="us-stress__move-delta">
              <DeltaBar dz={c.dz} delta={delta} />
              <span>
                标准化变化 <strong>{signed(c.dz)}</strong>
                <span className="us-market__muted">
                  {c.dz > delta ? `，超过 +${delta} 算一票` : `，还差 ${(delta - c.dz).toFixed(2)} 才算一票`}
                  {typeof c.z === 'number' && ` · 当日${levelText(c.z)}`}
                </span>
              </span>
            </span>
          )}
        </>
      )}
      {meta && <span className="us-stress__map-detail">{meta.what}。{meta.why}。</span>}
    </li>
  )
}

/** 观测日上升的分项集中在哪些类别（一句话） */
function spreadText(components: StressComponentState[]): string {
  const byGroup = GROUPS.map(g => ({ g, hits: components.filter(c => c.hit && COMPONENT_META[c.id]?.group === g).length, n: components.filter(c => c.status === 'ok' && COMPONENT_META[c.id]?.group === g).length }))
  const hot = byGroup.filter(x => x.hits > 0)
  const cold = byGroup.filter(x => x.hits === 0 && x.n > 0)
  if (!hot.length) return '观测日没有分项明显上升。'
  const hotText = hot.map(x => `${MOVE_GROUP_LABEL[x.g].name} ${x.hits}/${x.n}`).join('、')
  const coldText = cold.length ? `；${cold.map(x => MOVE_GROUP_LABEL[x.g].name).join('、')}都没有上升` : ''
  const onlyPrice = hot.every(x => x.g === 'vol' || x.g === 'hedge') && cold.some(x => x.g === 'credit' || x.g === 'funding')
  return `观测日上升的分项集中在：${hotText}${coldText}。${onlyPrice ? '有读数的信用或资金分项中，暂未观察到同等幅度的急升。' : ''}`
}

/** 原版 23 项观测日的读数与变化（默认折叠） */
export default function StressComponentMoves({ data }: { data: StressSignalData }): JSX.Element | null {
  const components = data.components
  if (!components?.length) return null
  const delta = data.rule?.delta ?? 0.5
  const { latest, v2 } = data
  const ok = components.filter(c => c.status === 'ok')
  const hits = ok.filter(c => c.hit).length
  const missing = components.length - ok.length
  const rank = (c: StressComponentState): number => (c.status !== 'ok' ? -Infinity : c.dz ?? (c.hit ? 1 : 0))
  return (
    <details className="us-market__data-table us-stress__moves">
      <summary>{components.length} 个分项怎么变：{hits} 项明显上升 · {ok.length - hits} 项没到门槛{missing ? ` · ${missing} 项暂缺` : ''}</summary>

      <div className="us-copper__note us-stress__moves-how">
        <p><strong>怎么算一票：</strong>每个分项先换成「偏离 1988 年以来常态几个标准差」（标准化读数，方向都统一成越大压力越大），再看它比 10 个交易日前变了多少。变化超过 +{delta} 算这个分项「明显上升」，投一票。</p>
        <p><strong>怎么影响信号：</strong>上升票数 ÷ 观测日有读数的分项 = 占比，观测日是 {latest.hits} ÷ {latest.n} = {stressPhase(latest) === 'insufficient' ? '—' : stressPercent(latest.share)}，到 {Math.round((data.rule?.threshold ?? 0.4) * 100)}% 算触发。它看的是「多少个市场同时在快速变紧」，不看绝对高低：水平很高但在回落的不算票，从低位快速抬头的也算票。美银把大面积同时上升当成恐慌扩散、可能接近低点的反向信号。</p>
        <p>{spreadText(components)}</p>
      </div>

      {GROUPS.map(g => {
        const items = components.filter(c => (COMPONENT_META[c.id]?.group ?? 'vol') === g).sort((a, b) => rank(b) - rank(a))
        if (!items.length) return null
        const gh = items.filter(c => c.hit).length
        return (
          <section key={g} className="us-stress__map-group" aria-label={`${MOVE_GROUP_LABEL[g].name}分项`}>
            <h5>{MOVE_GROUP_LABEL[g].name} · {items.length} 项{gh ? `，${gh} 项上升` : ''} <span className="us-market__muted">{MOVE_GROUP_LABEL[g].hint}</span></h5>
            <ul>{items.map(c => <Row key={c.id} c={c} delta={delta} asOf={latest.date} />)}</ul>
          </section>
        )
      })}

      <section className="us-stress__map-group" aria-label="分项个数说明">
        <h5>为什么有 41、23、{latest.n}{v2 ? `、${v2.components.length}` : ''} 几个数</h5>
        <ul className="us-stress__count-list">
          <li><strong>{BOFA_COUNTS.total}</strong>：美银自己的全球金融压力指数分项数（2024 年 42 个，后来去掉 Libor-OIS）。其中 {BOFA_COUNTS.unavailable} 个要付费终端或没有免费长序列，复刻不了。</li>
          <li><strong>{components.length}</strong>：本站复刻版用免费日线拼出的分项，{components.length - EXTRA_PROXIES.length} 项对应美银分项，另 {EXTRA_PROXIES.length} 项是替代（{EXTRA_PROXIES.map(x => x.label).join('、')}）。</li>
          <li><strong>{latest.n}</strong>：观测日有读数、参与计票的分项{latest.missingNames.length ? `（${latest.missingNames.join('、')}暂缺）` : ''}。</li>
          {v2 && <li><strong>{v2.components.length}</strong>：扩充版 = 复刻版 + 欧元区与日元 {v2.components.length - components.length} 项，波动分项改用期权隐含波动；观测日 {v2.latest.n} 项有读数、{v2.latest.hits} 项上升，只作参考。</li>}
        </ul>
      </section>
    </details>
  )
}
