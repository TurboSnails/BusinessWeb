import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import '../styles/hub-pages.css'
import '../styles/one-person-company.css'
import '../styles/ai-video-studio.css'
import { AnchorNav, Note, Page, TableWrap } from '../components/ui'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import '../styles/guide-plain.css'
import {
  ALT_NOTE, ALTERNATIVES, ASD_CHECKED, ASD_CORE, FACTS, PILOT, PLACEMENT, REFERENCES, STEPS, TERMS, TIPS,
} from '../data/aiShortDrama'

const SECTIONS = [
  { id: 'asd-place', label: '放在哪里' },
  { id: 'asd-facts', label: 'LibTV 能做什么' },
  { id: 'asd-flow', label: '短剧流程' },
  { id: 'asd-tips', label: '优化建议' },
  { id: 'asd-terms', label: '条款要点' },
  { id: 'asd-pilot', label: '试点计划' },
  { id: 'asd-alt', label: '开源备选' },
  { id: 'asd-refs', label: '参考资料' },
] as const

const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八']

function Chapter({ id, no, title, plain, lead, note, children }: { id: string; no: number; note?: boolean; title: string; plain: string; lead?: React.ReactNode; children: React.ReactNode }): JSX.Element {
  return (
    <PlainFold id={id} note={note} title={`${CN_NUM[no - 1]}、${title}`} plain={plain}>
      {lead && <div className="opc-head"><p>{lead}</p></div>}
      {children}
    </PlainFold>
  )
}

export default function AiShortDrama(): JSX.Element {
  return (
    <Page className="hub-page opc-page avs-page gp-page">
      <Link className="opc-back" to="/life"><ArrowLeft size={16} aria-hidden="true" />自由之路</Link>
      <header className="page-head opc-hero">
        <h1 data-scene="studio">AI 短剧工作台</h1>
        <p className="avs-actions">
          <Link className="tool-btn" to="/life/ai-video-studio">AI 视频工作室蓝图</Link>
          <Link className="tool-btn" to="/life/dual-track#dt-portfolio">双线发展 · 原计划作品集</Link>
        </p>
      </header>

      <PlainCard
        testId="asd-card"
        title="用 LibTV 拍短剧：还只是计划，没动手"
        action={<>先做「{PILOT[0].name}」：{PILOT[0].scope}</>}
        rows={[
          { id: 'state', label: '做到哪了', word: '没安装、没样片', tone: 'mid' },
          { id: 'tool', label: 'LibTV 只管', word: '出图、出镜头', tone: 'mid' },
          { id: 'keep', label: '自己留着', word: '剧本、角色卡、分镜表、成片', tone: 'mid' },
        ]}
        note={<>资料核查于 {ASD_CHECKED}，价格和条款以官网为准。</>}
      />

      <AnchorNav items={SECTIONS} label="本页目录" classPrefix="opc-toc" />

      <PlainFold id="asd-about" title="这页是什么" plain="短剧怎么拍的一份策划，还没开始">
        <p>用 LibTV 桌面端做短剧：云端旗舰模型拍人物，本地模型补空镜和过场，剧本、角色卡、分镜表和成片工程都留在自己手里。这是 AI 视频工作室里的短剧线，也是双线发展原计划作品集里「原创 AI 漫剧 / 短剧」的做法；现在建议当兴趣做，不当求职作品。</p>
        <Note>
          <p>这是一份策划（资料核查 {ASD_CHECKED}），还没装 LibTV、没跑本地模型、没出样片。LibTV 的价格、模型名单和条款变得快，用之前以官网为准。</p>
        </Note>
      <blockquote className="opc-motto" data-testid="asd-core">{ASD_CORE}</blockquote>

      </PlainFold>

      <Chapter id="asd-place" no={1} title="放在哪里" plain="网页只放计划，代码和模型留在自己电脑" lead={<>网站、代码、本地模型三层分开放。</>}>
        <div className="avs-modes" data-testid="asd-place">
          {PLACEMENT.map(p => (
            <article key={p.id} className="avs-mode">
              <h3><span className="avs-mode__id">{p.id}</span>{p.name}</h3>
              <p className="avs-mode__use">{p.where}</p>
              <p>{p.why}</p>
            </article>
          ))}
        </div>
</Chapter>

      <Chapter id="asd-facts" no={2} title="LibTV 能做什么" plain="能出图出镜头；本地跑得怎样还没查到" lead={<>每一条标明出处：官网、官方仓库、第三方测评，或者没找到。</>}>
        <TableWrap label="LibTV 已核实与未核实的信息">
          <table className="ui-table avs-table" data-testid="asd-facts">
            <thead><tr><th scope="col">项目</th><th scope="col">内容</th><th scope="col">出处</th></tr></thead>
            <tbody>
              {FACTS.map(f => <tr key={f.item}><th scope="row">{f.item}</th><td>{f.text}</td><td><span className="tag">{f.status}</span></td></tr>)}
            </tbody>
          </table>
        </TableWrap>
        <p className="opc-fine">「本地模型」只有官网一句话，是这次策划里最大的未知数：要是 Mac 上跑不起来或者画质不够，就只把 LibTV 当云端平台用，本地那部分交给工作室的 LTX / Wan。</p>
</Chapter>

      <Chapter id="asd-flow" no={3} title="短剧流程：谁来做，留下什么" plain="每一步都把成果存进自己的文件" lead={<>LibTV 能一句话出整部短剧，但每一步的产物都要落到自己的文件里，才能改一镜只重做一镜。</>}>
        <TableWrap label="短剧流程分工">
          <table className="ui-table avs-table" data-testid="asd-flow">
            <thead><tr><th scope="col">环节</th><th scope="col">谁来做</th><th scope="col">留在自己手里</th></tr></thead>
            <tbody>
              {STEPS.map(s => <tr key={s.step}><th scope="row">{s.step}</th><td>{s.who}</td><td>{s.keep}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
</Chapter>

      <Chapter id="asd-tips" no={4} title="优化建议" plain="先把角色定住，再一镜一镜控制花费" lead={<>都是事先定的规则和初值，试点之后按实际数据改。</>}>
        <dl className="avs-dl" data-testid="asd-tips">
          {TIPS.map(t => <div key={t.name}><dt>{t.name}</dt><dd>{t.text}</dd></div>)}
        </dl>
</Chapter>

      <Chapter id="asd-terms" no={5} title="用户协议要点" plain="内容归你，但平台可拿去展示和研究" lead={<>2026-11-13 生效的版本，条款号对应原文。不是法律意见。</>}>
        <TableWrap label="LibTV 用户协议要点">
          <table className="ui-table avs-table" data-testid="asd-terms">
            <thead><tr><th scope="col">条款</th><th scope="col">写了什么</th><th scope="col">怎么应对</th></tr></thead>
            <tbody>
              {TERMS.map(t => <tr key={t.clause}><th scope="row">{t.clause}</th><td>{t.text}</td><td>{t.act}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
</Chapter>

      <Chapter id="asd-pilot" no={6} title="试点计划" plain={`分 ${PILOT.length} 步试，前一步没过不往下做`} lead={<>三步走，每一步都有能检查的验收；前一步没过不做下一步。</>}>
        <ol className="avs-ms" data-testid="asd-pilot">
          {PILOT.map(p => (
            <li key={p.id} className="avs-ms__item">
              <span className="avs-ms__id">{p.id}</span>
              <div>
                <h3>{p.name}</h3>
                <p>{p.scope}</p>
                <p className="avs-ms__done">验收：{p.done}</p>
              </div>
            </li>
          ))}
        </ol>
</Chapter>

      <Chapter id="asd-alt" no={7} title="开源备选" plain={`有 ${ALTERNATIVES.length} 个免费开源工具当退路`} lead={<>LibTV 涨价、改条款或本地模型不好用时的退路。许可证取自 GitHub 仓库。</>}>
        <TableWrap label="LibTV 的开源替代">
          <table className="ui-table avs-table" data-testid="asd-alt">
            <thead><tr><th scope="col">项目</th><th scope="col">许可证</th><th scope="col">特点</th></tr></thead>
            <tbody>
              {ALTERNATIVES.map(a => (
                <tr key={a.name}>
                  <th scope="row"><a href={a.url} target="_blank" rel="noopener noreferrer">{a.name}</a></th>
                  <td>{a.license}</td>
                  <td>{a.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <p className="avs-p">{ALT_NOTE}</p>
</Chapter>

      <Chapter id="asd-refs" note no={8} title="参考资料" plain={`共 ${REFERENCES.length} 条出处，可点开核对`} lead={<>检索于 {ASD_CHECKED}。第 5、6 条是第三方文章，不是官方说明。</>}>
        <ol className="avs-reflist" data-testid="asd-refs">
          {REFERENCES.map(r => (
            <li key={r.no} id={`asd-ref-${r.no}`}>
              <span className="avs-reflist__no">[{r.no}]</span>{r.name}
              <a href={r.url} target="_blank" rel="noopener noreferrer">链接</a>
            </li>
          ))}
        </ol>
</Chapter>
    </Page>
  )
}
