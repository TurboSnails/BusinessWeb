// /invest/review「复盘：还要补什么」：2026-12-08 作者问「作为专业投资人 / 研究者，还有哪些要补」，
// 把两轮评估整理成独立新页（作者：「新创建一个新页，不要直接改动之前的」）。只读、不改任何规则或持仓。
import { useState } from 'react'
import { readLocalCandidates } from '../features/research-review/myReview'
import { Link } from 'react-router-dom'
import { ClipboardCheck } from 'lucide-react'
import PageHero from '../components/PageHero'
import InvestmentOutline from '../components/InvestmentOutline'
import { Badge, Callout, Card, Page, Stat, StatGrid, TableWrap } from '../components/ui'
import {
  DECISIONS, DONT, OWNER_EXPOSURE_AS_OF, INVESTOR_FINDINGS, LEDGER_SNAPSHOT, LITERATURE, RESEARCH_FINDINGS, REVIEW_AS_OF, PROGRESS, PROGRESS_AS_OF, ROADMAP,
  ownerExposure, type Finding, type Progress,
} from '../features/research-review/reviewData'
import MyDecisionReview from '../features/research-review/MyDecisionReview'
import '../styles/research-review.css'

const TONE_LABEL: Record<Finding['tone'], string> = { danger: '影响最大', warn: '要补', info: '可以补' }
const STATE_LABEL: Record<Progress['state'], string> = { done: '做完了', part: '做了一半', todo: '还没做' }
const STATE_BADGE: Record<Progress['state'], 'down' | 'warm' | 'muted'> = { done: 'down', part: 'warm', todo: 'muted' }
const TONE_BADGE: Record<Finding['tone'], 'up' | 'warm' | 'muted'> = { danger: 'up', warn: 'warm', info: 'muted' }

function FindingCard({ f }: { f: Finding }): JSX.Element {
  return (
    <Card as="article" className={`rr-finding rr-finding--${f.tone}`} title={f.title} actions={<Badge tone={TONE_BADGE[f.tone]}>{TONE_LABEL[f.tone]}</Badge>}>
      <div className="rr-finding__cols">
        <div>
          <h3 className="rr-finding__sub">现在的情况</h3>
          <ul>{f.facts.map(x => <li key={x}>{x}</li>)}</ul>
        </div>
        <div>
          <h3 className="rr-finding__sub">建议怎么做</h3>
          <ul>{f.actions.map(x => <li key={x}>{x}</li>)}</ul>
        </div>
      </div>
    </Card>
  )
}

export default function ResearchReview(): JSX.Element {
  const ex = ownerExposure()
  const [local] = useState(readLocalCandidates)
  const hasDecisions = local.status === 'ok' && local.items.some(item => item.decisions?.length)
  const personal = <MyDecisionReview read={() => local} />
  return (
    <Page className="rr-page">
      <PageHero icon={<ClipboardCheck size={22} />} title="复盘：还要补什么" subtitle={hasDecisions ? "先看自己的决定哪天要复查，再看作者的研究进度。" : "先看作者的研究进度，再看这台设备上的复盘记录。"} />

      {hasDecisions && personal}
      <section className="rr-section" aria-labelledby="rr-progress">
        <h2 id="rr-progress" className="rr-h2">作者的 <span className="nowrap-unit">{PROGRESS.length} 项</span>研究进度</h2>
        <p className="rr-lead">{REVIEW_AS_OF} 列的清单，{PROGRESS_AS_OF} 核对：做完 {PROGRESS.filter(p => p.state === 'done').length} 件，做了一半 {PROGRESS.filter(p => p.state === 'part').length} 件，没做 {PROGRESS.filter(p => p.state === 'todo').length} 件。</p>
        <ul className="rr-progress" data-testid="rr-progress">
          {PROGRESS.map(p => (
            <li key={p.what}>
              <Badge tone={STATE_BADGE[p.state]}>{STATE_LABEL[p.state]}</Badge>
              <div><strong>{p.what}</strong><p>{p.now}{p.to && <> <Link to={p.to}>{p.link} →</Link></>}</p></div>
            </li>
          ))}
        </ul>
      </section>

      {!hasDecisions && personal}

      <details className="rr-old">
        <summary>{REVIEW_AS_OF} 的原文（旧的，留作对照）</summary>
        <p className="rr-archive" role="note">
          <Badge tone="warm">存档快照</Badge>
          <strong>{REVIEW_AS_OF}</strong>
          <span>下方评估与台账停在这一天，不随持仓和研究进展更新；当前状态以模拟组合与研究台账为准。唯一例外是「几个读数」里标注「现算」的两项。</span>
        </p>

        <InvestmentOutline label="复盘目录" items={[
          { id: 'rr-now', label: '几个读数', group: '总览' },
          { id: 'rr-investor', label: '一、投资人视角', group: '评估' },
          { id: 'rr-research', label: '二、研究者视角', group: '评估' },
          { id: 'rr-roadmap', label: '三、建议顺序', group: '行动' },
          { id: 'rr-decide', label: '四、当时要拍板的', group: '行动' },
          { id: 'rr-dont', label: '五、不建议做的', group: '行动' },
          { id: 'rr-lit', label: '文献', group: '参考' },
        ]} />

        <Callout tone="info" title="一句话">
          研究方法已经接近机构水平，缺的是研究结论到真实账户之间的那一段：税、持仓纪律、风险汇总，以及让研究重心跟着真钱走。
          本页不改任何规则、持仓或研究结论；持仓见<Link to="/invest/my-plan">作者的模拟持仓</Link>，规则见<Link to="/invest/my-rules">我的策略</Link>，研究见<Link to="/invest/strategy-lab">研究中</Link>。
        </Callout>

        <section className="rr-section" aria-labelledby="rr-now">
          <h2 id="rr-now" className="rr-h2">几个读数</h2>
          <StatGrid>
            <Stat label="AI 标签合计（按成本，现算）" value={`${ex.aiTagged}%`} sub={`按模拟组合 ${OWNER_EXPOSURE_AS_OF} 的建仓成本汇总芯片、云与 AI 医疗应用`} />
            <Stat label="最大两只合计（现算）" value={`${ex.topTwo}%`} sub={`BTC ${ex.crypto}%`} />
            <Stat label="研究登记（存档）" value={`${LEDGER_SNAPSHOT.entries} 条`} sub={`${LEDGER_SNAPSHOT.firstDate} 至 ${LEDGER_SNAPSHOT.lastDate}，约 24 天`} />
            <Stat label="前推 / 影子记录（存档）" value={`约 ${LEDGER_SNAPSHOT.forwardRecords} 条`} sub="碰巧通过一两条很正常" />
            <Stat label="研究目标改过（存档）" value={`${LEDGER_SNAPSHOT.objectiveChanges} 次`} sub="两周内" />
            <Stat label="采用的规则（存档）" value="4 条" sub="3 条还没建仓" />
          </StatGrid>
          <p className="rr-note">标「现算」的两项按当前模拟组合（数据时点 {OWNER_EXPOSURE_AS_OF}）的建仓成本计算，会随组合更新；标「存档」的四项和下方复盘、台账停在 {REVIEW_AS_OF}（docs/research/LEDGER.md），两个日期不是同一天。</p>
        </section>

        <section className="rr-section" aria-labelledby="rr-investor">
          <h2 id="rr-investor" className="rr-h2">一、投资人视角：真钱这一侧</h2>
          <p className="rr-lead">以下保留当时的评估与建议。当前仓位与判断依据见模拟组合。</p>
          {INVESTOR_FINDINGS.map(f => <FindingCard key={f.id} f={f} />)}
        </section>

        <section className="rr-section" aria-labelledby="rr-research">
          <h2 id="rr-research" className="rr-h2">二、研究者视角：方向、深度、广度、执行</h2>
          <p className="rr-lead">问题不在方法（预注册、锁箱、第二实现、DSR 都有），而在研究精力放在了哪里。</p>
          {RESEARCH_FINDINGS.map(f => <FindingCard key={f.id} f={f} />)}
        </section>

        <section className="rr-section" aria-labelledby="rr-roadmap">
          <h2 id="rr-roadmap" className="rr-h2">三、建议顺序</h2>
          <TableWrap label="建议顺序">
            <table className="rr-table">
              <thead>
                <tr><th scope="col">顺序</th><th scope="col">做什么</th><th scope="col">为什么</th><th scope="col">工作量</th><th scope="col">需要你做的</th></tr>
              </thead>
              <tbody>
                {ROADMAP.map(r => (
                  <tr key={r.rank}>
                    <td className="rr-table__rank">{r.rank}</td>
                    <td>{r.title}</td>
                    <td>{r.why}</td>
                    <td className="rr-table__nowrap">{r.effort}</td>
                    <td>{r.needsYou}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </section>

        <section className="rr-section" aria-labelledby="rr-decide">
          <h2 id="rr-decide" className="rr-h2">四、当时要拍板的</h2>
          <ol className="rr-decisions">
            {DECISIONS.map(d => (
              <li key={d.q}>
                <strong>{d.q}</strong>
                <span className="rr-decisions__hint">我的建议：{d.suggestion}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="rr-section" aria-labelledby="rr-dont">
          <h2 id="rr-dont" className="rr-h2">五、明确不建议做的</h2>
          <ul className="rr-list">{DONT.map(x => <li key={x}>{x}</li>)}</ul>
        </section>

        <section className="rr-section" aria-labelledby="rr-lit">
          <h2 id="rr-lit" className="rr-h2">持仓对照报告要用的文献</h2>
          <p className="rr-lead">都是公开发表、结论稳健的研究；用来做描述性对照，不占试验预算，也不直接推出买卖。</p>
          <ul className="rr-lit">
            {LITERATURE.map(s => (
              <li key={s.cite}>
                <span className="rr-lit__point">{s.point}</span>
                <span className="rr-lit__cite">{s.cite}</span>
              </li>
            ))}
          </ul>
        </section>
      </details>

      <Callout tone="muted">税务内容只是提示风险的方向，不是税务意见；具体以专业人士意见为准。本页不构成投资建议。</Callout>
    </Page>
  )
}
