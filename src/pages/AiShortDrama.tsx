import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import '../styles/hub-pages.css'
import '../styles/one-person-company.css'
import '../styles/ai-video-studio.css'
import { AnchorNav, Note, Page, TableWrap } from '../components/ui'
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

function Chapter({ id, no, title, children }: { id: string; no: number; title: string; children?: React.ReactNode }): JSX.Element {
  return (
    <div className="opc-head">
      <h2 id={`${id}-title`}><span className="opc-head__no" aria-hidden="true">{CN_NUM[no - 1]}、</span>{title}</h2>
      {children && <p>{children}</p>}
    </div>
  )
}

export default function AiShortDrama(): JSX.Element {
  return (
    <Page className="hub-page opc-page avs-page">
      <Link className="opc-back" to="/life"><ArrowLeft size={16} aria-hidden="true" />自由之路</Link>
      <header className="page-head opc-hero">
        <h1 data-scene="studio">AI 短剧工作台</h1>
        <p>用 LibTV 桌面端做短剧：云端旗舰模型拍人物，本地模型补空镜和过场，剧本、角色卡、分镜表和成片工程都留在自己手里。这是 AI 视频工作室里的短剧线，也是双线发展作品集里「原创 AI 漫剧 / 短剧」的做法。</p>
        <Note>
          <p>这是一份策划（资料核查 {ASD_CHECKED}），还没装 LibTV、没跑本地模型、没出样片。LibTV 的价格、模型名单和条款变得快，用之前以官网为准。</p>
        </Note>
        <p className="avs-actions">
          <Link className="tool-btn" to="/life/ai-video-studio">AI 视频工作室蓝图</Link>
          <Link className="tool-btn" to="/life/dual-track">双线发展 · 作品集</Link>
        </p>
      </header>

      <blockquote className="opc-motto" data-testid="asd-core">{ASD_CORE}</blockquote>

      <AnchorNav items={SECTIONS} label="本页目录" classPrefix="opc-toc" />

      <section id="asd-place" className="opc-section" aria-labelledby="asd-place-title">
        <Chapter id="asd-place" no={1} title="放在哪里">网站、代码、本地模型三层分开放。</Chapter>
        <div className="avs-modes" data-testid="asd-place">
          {PLACEMENT.map(p => (
            <article key={p.id} className="avs-mode">
              <h3><span className="avs-mode__id">{p.id}</span>{p.name}</h3>
              <p className="avs-mode__use">{p.where}</p>
              <p>{p.why}</p>
            </article>
          ))}
        </div>
      </section>

      <section id="asd-facts" className="opc-section" aria-labelledby="asd-facts-title">
        <Chapter id="asd-facts" no={2} title="LibTV 能做什么">每一条标明出处：官网、官方仓库、第三方测评，或者没找到。</Chapter>
        <TableWrap label="LibTV 已核实与未核实的信息">
          <table className="ui-table avs-table" data-testid="asd-facts">
            <thead><tr><th scope="col">项目</th><th scope="col">内容</th><th scope="col">出处</th></tr></thead>
            <tbody>
              {FACTS.map(f => <tr key={f.item}><th scope="row">{f.item}</th><td>{f.text}</td><td><span className="tag">{f.status}</span></td></tr>)}
            </tbody>
          </table>
        </TableWrap>
        <p className="opc-fine">「本地模型」只有官网一句话，是这次策划里最大的未知数：要是 Mac 上跑不起来或者画质不够，就只把 LibTV 当云端平台用，本地那部分交给工作室的 LTX / Wan。</p>
      </section>

      <section id="asd-flow" className="opc-section" aria-labelledby="asd-flow-title">
        <Chapter id="asd-flow" no={3} title="短剧流程：谁来做，留下什么">LibTV 能一句话出整部短剧，但每一步的产物都要落到自己的文件里，才能改一镜只重做一镜。</Chapter>
        <TableWrap label="短剧流程分工">
          <table className="ui-table avs-table" data-testid="asd-flow">
            <thead><tr><th scope="col">环节</th><th scope="col">谁来做</th><th scope="col">留在自己手里</th></tr></thead>
            <tbody>
              {STEPS.map(s => <tr key={s.step}><th scope="row">{s.step}</th><td>{s.who}</td><td>{s.keep}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
      </section>

      <section id="asd-tips" className="opc-section" aria-labelledby="asd-tips-title">
        <Chapter id="asd-tips" no={4} title="优化建议">都是事先定的规则和初值，试点之后按实际数据改。</Chapter>
        <dl className="avs-dl" data-testid="asd-tips">
          {TIPS.map(t => <div key={t.name}><dt>{t.name}</dt><dd>{t.text}</dd></div>)}
        </dl>
      </section>

      <section id="asd-terms" className="opc-section" aria-labelledby="asd-terms-title">
        <Chapter id="asd-terms" no={5} title="用户协议要点">2026-11-13 生效的版本，条款号对应原文。不是法律意见。</Chapter>
        <TableWrap label="LibTV 用户协议要点">
          <table className="ui-table avs-table" data-testid="asd-terms">
            <thead><tr><th scope="col">条款</th><th scope="col">写了什么</th><th scope="col">怎么应对</th></tr></thead>
            <tbody>
              {TERMS.map(t => <tr key={t.clause}><th scope="row">{t.clause}</th><td>{t.text}</td><td>{t.act}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
      </section>

      <section id="asd-pilot" className="opc-section" aria-labelledby="asd-pilot-title">
        <Chapter id="asd-pilot" no={6} title="试点计划">三步走，每一步都有能检查的验收；前一步没过不做下一步。</Chapter>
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
      </section>

      <section id="asd-alt" className="opc-section" aria-labelledby="asd-alt-title">
        <Chapter id="asd-alt" no={7} title="开源备选">LibTV 涨价、改条款或本地模型不好用时的退路。许可证取自 GitHub 仓库。</Chapter>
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
      </section>

      <section id="asd-refs" className="opc-section" aria-labelledby="asd-refs-title">
        <Chapter id="asd-refs" no={8} title="参考资料">检索于 {ASD_CHECKED}。第 5、6 条是第三方文章，不是官方说明。</Chapter>
        <ol className="avs-reflist" data-testid="asd-refs">
          {REFERENCES.map(r => (
            <li key={r.no} id={`asd-ref-${r.no}`}>
              <span className="avs-reflist__no">[{r.no}]</span>{r.name}
              <a href={r.url} target="_blank" rel="noopener noreferrer">链接</a>
            </li>
          ))}
        </ol>
      </section>
    </Page>
  )
}
