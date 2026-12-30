import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Download } from 'lucide-react'
import '../styles/hub-pages.css'
import '../styles/one-person-company.css'
import '../styles/ai-video-studio.css'
import { AnchorNav, Note, Page, TableWrap } from '../components/ui'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import '../styles/guide-plain.css'
import '../styles/opportunities.css'
import { TrialGates, Worth } from '../features/life/Worth'
import { STUDIO_GATES, STUDIO_WORTH, TOOLS_CHECKED } from '../data/toolBlueprints'
import {
  AVS_CHECKED, AVS_CORE, AVS_PDF, AVS_VERSION, COST_NOTES, FFMPEG_CHAIN, FINAL_COMBOS, FIRST_APP, HARDWARE, HARDWARE_FACTS,
  HARDWARE_PLAN, MILESTONES, MIX_PARAMS, MODELS_A, MODELS_B, MODES, MUSIC_FLOW, MUSIC_META, MUSIC_PLAN, MUSIC_TASTE,
  NON_GENERATIVE, OFFLINE_CHECK, PIPELINE, PROJECT_JSON, PROJECT_TREE, QA_CHECKS, REFERENCES, RUN_RULES, SCOPE, STACK,
  TIMELINE_DEMO, TIMELINE_RULE, VOICE_FLOW, WHY_NOT_T2V, type ModelRow,
} from '../data/aiVideoStudio'

const SECTIONS = [
  { id: 'avs-worth', label: '值不值得做' },
  { id: 'avs-strategy', label: '总体策略' },
  { id: 'avs-arch', label: '架构' },
  { id: 'avs-models', label: '模型选型' },
  { id: 'avs-audio', label: '配乐与混音' },
  { id: 'avs-timeline', label: '时间轴协议' },
  { id: 'avs-hardware', label: '硬件' },
  { id: 'avs-build', label: '落地与质检' },
  { id: 'avs-milestones', label: '里程碑' },
  { id: 'avs-refs', label: '参考资料' },
] as const

const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九']

function Chapter({ id, no, title, plain, lead, note, children }: { id: string; no: number; note?: boolean; title: string; plain: string; lead?: React.ReactNode; children: React.ReactNode }): JSX.Element {
  return (
    <PlainFold id={id} note={note} title={`${CN_NUM[no - 1]}、${title}`} plain={plain}>
      {lead && <div className="opc-head"><p>{lead}</p></div>}
      {children}
    </PlainFold>
  )
}

function Refs({ refs }: { refs: number[] }): JSX.Element | null {
  if (refs.length === 0) return null
  return <span className="avs-refs-inline">{refs.map(n => <a key={n} href={`#avs-ref-${n}`}>[{n}]</a>)}</span>
}

function ModelTable({ label, rows, testId }: { label: string; rows: ModelRow[]; testId: string }): JSX.Element {
  return (
    <TableWrap label={label}>
      <table className="ui-table avs-table" data-testid={testId}>
        <thead>
          <tr><th scope="col">环节</th><th scope="col">本地首选 / 备选</th><th scope="col">商业优先候选</th><th scope="col">怎么用</th></tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.step}>
              <th scope="row">{r.step}<Refs refs={r.refs} /></th>
              <td>{r.local}</td>
              <td>{r.pro}</td>
              <td>{r.why}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  )
}

const TL_TOTAL = 120
const TL_ROW = 30

function TimelineDemo(): JSX.Element {
  const ticks = [0, 30, 60, 90, 120]
  return (
    <figure className="avs-tl">
      <svg viewBox={`0 0 100 ${TL_ROW * TIMELINE_DEMO.length + 16}`} preserveAspectRatio="none" role="img" aria-label="120 秒知识解说的时间轴示意：画面、旁白、音乐三轨" className="avs-tl__svg">
        {TIMELINE_DEMO.map((row, i) => row.blocks.map(b => (
          <rect key={`${row.track}-${b.label}`} className={`avs-tl__blk avs-tl__blk--${i}`} x={`${(b.from / TL_TOTAL) * 100 + 0.3}%`} y={i * TL_ROW + 4} width={`${((b.to - b.from) / TL_TOTAL) * 100 - 0.6}%`} height={TL_ROW - 8} rx="1" />
        )))}
      </svg>
      <div className="avs-tl__labels" aria-hidden="true">
        {TIMELINE_DEMO.map(row => (
          <div key={row.track} className="avs-tl__row">
            <span className="avs-tl__track">{row.track}</span>
            <span className="avs-tl__blocks">{row.blocks.map(b => `${b.label}（${b.from}–${b.to} 秒）`).join(' · ')}</span>
          </div>
        ))}
        <div className="avs-tl__ticks">{ticks.map(t => <span key={t}>{t}s</span>)}</div>
      </div>
      <figcaption>旁白先生成，量出真实长度后再定镜头时长；字幕跟着每一句旁白走。所有元素用统一的整数帧或毫秒计时。</figcaption>
    </figure>
  )
}

export default function AiVideoStudio(): JSX.Element {
  return (
    <Page className="hub-page opc-page avs-page gp-page">
      <Link className="opc-back" to="/life"><ArrowLeft size={16} aria-hidden="true" />自由之路</Link>
      <header className="page-head opc-hero">
        <h1 data-scene="studio">AI 视频工作室</h1>
        <p className="avs-actions">
          <a className="tool-btn" href={AVS_PDF} download><Download size={16} aria-hidden="true" />下载原版 PDF（13 页）</a>
          <Link className="tool-btn" to="/life/ai-short-drama">短剧线：AI 短剧工作台</Link>
          <Link className="tool-btn" to="/life/one-person-company">回到我的一人公司</Link>
        </p>
      </header>

      <PlainCard
        testId="avs-card"
        title="把文章自动做成视频：建议先别装，用现成工具做 3 条试试"
        action={<>「自动录单」的文章写好以后，用现成工具做一条 60–90 秒的视频，最多花 {STUDIO_GATES[0].cap}。</>}
        rows={[
          { id: 'state', label: '做到哪了', word: '没安装、没测试、没样片', tone: 'mid' },
          { id: 'have', label: '有没有现成的', word: '有，剪映和谷歌都在做', tone: 'mid' },
          { id: 'when', label: '什么时候写程序', word: '3 条发完有陌生人来问，再写最费时的一步', tone: 'mid' },
        ]}
        note={<>市场情况查于 {TOOLS_CHECKED}，技术资料核查于 {AVS_CHECKED}。这是建议，做不做由我定，现在还没定。</>}
      />

      <AnchorNav items={SECTIONS} label="本页目录" classPrefix="opc-toc" />

      <PlainFold id="avs-worth" title="值不值得做：先手工，再决定写不写程序" plain="已经有现成工具；投资类视频还要看账号资质。先做 3 条看有没有人问" defaultOpen>
        <Worth rows={STUDIO_WORTH} testId="avs-worth-rows" />
        <h3 className="opp-sub">一关一关来</h3>
        <TrialGates gates={STUDIO_GATES} testId="avs-gates" />
        <p className="opc-fine">做视频占用原来写文章的时间，每周总时间不增加。几条、几小时是先估的，跑完一轮再调。</p>
      </PlainFold>

      <PlainFold id="avs-about" title="这页是什么" plain="从一篇文档到成片的全套设计，还没开始装">
        <p>从一篇文档到一部完整视频：自动导演、分镜、画面、配音、配乐、混音、字幕、渲染与质检。本地优先，商业旗舰做补充，模型都能替换。适用于财经研究、技术教学、知识解说、音乐 MV 与短剧，是一人公司里「AI 创意」和「投资内容」两条线共用的生产工具。</p>
        <Note>
          <p>这是一份工程设计方案（{AVS_VERSION}，资料核查 {AVS_CHECKED}），还没有在任何设备上安装、跑性能测试或生成样片。下面各章留着备查，过了上面的第 4 关再拿出来用；第 3 关只写最费时的那一步。</p>
        </Note>
      <blockquote className="opc-motto" data-testid="avs-core">{AVS_CORE}</blockquote>

      </PlainFold>

      <Chapter id="avs-strategy" no={1} title="总体策略与边界" plain="默认用自己的电脑做，不够好才用付费服务" lead={<>同一套代码、同一份项目协议、两类供应商，另加一个混合路由。</>}>
        <div className="avs-modes" data-testid="avs-modes">
          {MODES.map(m => (
            <article key={m.id} className="avs-mode">
              <h3><span className="avs-mode__id">{m.id}</span>{m.name}</h3>
              <p className="avs-mode__use">{m.use}</p>
              <p>{m.rule}</p>
            </article>
          ))}
        </div>
        <h3 className="opc-sub">第一版范围</h3>
        <dl className="avs-dl">
          {SCOPE.map(s => <div key={s.name}><dt>{s.name}</dt><dd>{s.text}</dd></div>)}
        </dl>
        <h3 className="opc-sub">为什么不全程文生视频</h3>
        <p className="avs-p">{WHY_NOT_T2V}</p>
        <p className="opc-fine">文中的「商业最优」指中文知识视频和自动化 API 的优先候选，不代表实测过的全球第一；所有模型都要用同一批素材做 A/B 测试。</p>
</Chapter>

      <Chapter id="avs-arch" no={2} title="端到端架构" plain="分步做：写稿、出素材、拼时间线、检查" lead={<>四个核心引擎：导演、素材、时间轴、质量。</>}>
        <ol className="avs-flow" data-testid="avs-flow">
          {PIPELINE.map(s => (
            <li key={s.no} className="avs-flow__step">
              <span className="avs-flow__no">{s.no}</span>
              <div>
                <strong>{s.name}</strong>
                {s.detail && <span className="avs-flow__detail">{s.detail}</span>}
                {s.parts && (
                  <ul className="avs-flow__parts">
                    {s.parts.map(p => <li key={p.name}><strong>{p.name}</strong><span>{p.detail}</span></li>)}
                  </ul>
                )}
              </div>
            </li>
          ))}
        </ol>
        <h3 className="opc-sub">执行与数据层</h3>
        <dl className="avs-dl">
          {STACK.map(s => <div key={s.part}><dt>{s.part}</dt><dd>{s.impl}</dd></div>)}
        </dl>
        <p className="opc-fine">素材生成可以并行，但本地 GPU 任务按显存预算串行调度，避免 LLM、视频、音乐模型同时占满内存。</p>
</Chapter>

      <Chapter id="avs-models" no={3} title="模型选型" plain="每一步都备好一个本地工具和一个付费工具" lead={<>每一环都留一个本地首选和一个商业高质量候选；方括号是参考资料编号。生成模型变得快，优先选权重、运行时和授权都能确认的。</>}>
        <h3 className="opc-sub">理解、配音、字幕</h3>
        <ModelTable label="模型选型：理解、配音、字幕" rows={MODELS_A} testId="avs-models-a" />
        <p className="avs-p"><strong>中文配音流程：</strong>{VOICE_FLOW.join(' → ')}。</p>
        <p className="opc-fine">Mac 上 Qwen3-TTS 可先试 MLX-Audio 实现<Refs refs={[8]} />，它是独立的运行时适配，功能不一定和原项目完全相同。Intel XPU 要单项验收，不能假设 CUDA 脚本直接能用。</p>
        <h3 className="opc-sub">图像、视频、音乐</h3>
        <ModelTable label="模型选型：图像、视频、音乐" rows={MODELS_B} testId="avs-models-b" />
        <p className="avs-p"><strong>非生成式模块更重要：</strong>{NON_GENERATIVE}</p>
        <p className="opc-fine">Suno 适合写歌，但自动化工程优先选有正式 API、能控制纯音乐、授权可审计的服务。模型能在本地跑，不等于能商用。</p>
</Chapter>

      <Chapter id="avs-audio" no={4} title="配乐与混音" plain="先定情绪再找音乐，音量按固定算法调" lead={<>核心是情绪规划 + 素材检索 + 生成补足 + 音乐剪辑，不是每个镜头生成一首歌；音量交给确定性算法，不让大模型去猜分贝。</>}>
        <h3 className="opc-sub">导演给出的音乐意图（风格初值）</h3>
        <TableWrap label="音乐意图">
          <table className="ui-table avs-table" data-testid="avs-music-plan">
            <thead><tr><th scope="col">主题</th><th scope="col">风格</th><th scope="col">速度 / 音色</th></tr></thead>
            <tbody>
              {MUSIC_PLAN.map(m => <tr key={m.theme}><th scope="row">{m.theme}</th><td>{m.style}</td><td>{m.tempo}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
        <p className="opc-fine">只是风格规则的初值，不是生成模型能保证的。财经内容不要用音乐夸大风险，或制造虚假的投资紧迫感。</p>
        <h3 className="opc-sub">配乐流程</h3>
        <ol className="avs-steps">{MUSIC_FLOW.map(s => <li key={s}>{s}</li>)}</ol>
        <p className="avs-p"><strong>素材库记什么：</strong>{MUSIC_META}</p>
        <p className="avs-p"><strong>积累个人审美：</strong>{MUSIC_TASTE}</p>
        <p className="opc-fine">ACE-Step 的自然语言控制不保证每一秒的情绪都对得上；需要精确转折时，用几段同风格的音乐按节拍对齐、交叉淡化。</p>
        <h3 className="opc-sub">自动混音参数（初值）</h3>
        <TableWrap label="混音参数">
          <table className="ui-table avs-table" data-testid="avs-mix">
            <thead><tr><th scope="col">参数</th><th scope="col">建议初值</th><th scope="col">意义</th></tr></thead>
            <tbody>
              {MIX_PARAMS.map(m => <tr key={m.name}><th scope="row">{m.name}</th><td>{m.value}</td><td>{m.why}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
        <p className="avs-p"><strong>信号流：</strong>旁白（清理、响度预处理）、配乐（剪辑、初始增益）、音效（定位、峰值限制）→ 人声 VAD 生成时间轴包络 → 音乐闪避 → 分轨混合 → 两遍 loudnorm → 峰值检测 → AAC / WAV。FFmpeg 实现<Refs refs={[17]} />：</p>
        <pre className="avs-code"><code>{FFMPEG_CHAIN}</code></pre>
        <p className="opc-fine">音乐的基准增益和额外闪避是两个独立变量，要分开控制。短片或纯旁白段落的 LUFS 统计会波动，检测时用有效人声窗口和最终整段响度。</p>
</Chapter>

      <Chapter id="avs-timeline" no={5} title="时间轴与工程协议" plain="用一份清单把画面、旁白、音乐对齐" lead={<>一份自定义的项目 JSON（不是哪家厂商的 API）把画面、旁白、音乐、混音参数串起来。</>}>
        <TimelineDemo />
        <pre className="avs-code" data-testid="avs-json"><code>{PROJECT_JSON}</code></pre>
        <p className="avs-p">{TIMELINE_RULE}</p>
</Chapter>

      <Chapter id="avs-hardware" no={6} title="本地硬件与部署" plain="现有设备和打算买的电脑，各能跑什么" lead={<>针对已有的 Intel B60 设备，以及计划中的 96GB / 128GB Apple Silicon 主机。</>}>
        <TableWrap label="各模块在三类硬件上的跑法">
          <table className="ui-table avs-table" data-testid="avs-hardware">
            <thead><tr><th scope="col">模块</th><th scope="col">Mac 96 / 128GB</th><th scope="col">Intel B60</th><th scope="col">NVIDIA 24 / 32GB</th></tr></thead>
            <tbody>
              {HARDWARE.map(h => <tr key={h.part}><th scope="row">{h.part}</th><td>{h.mac}</td><td>{h.b60}</td><td>{h.nv}</td></tr>)}
            </tbody>
          </table>
        </TableWrap>
        <ul className="avs-list">{HARDWARE_FACTS.map(f => <li key={f}>{f}</li>)}</ul>
        <Note label="硬件打算"><p>{HARDWARE_PLAN}</p></Note>
</Chapter>

      <Chapter id="avs-build" no={7} title="工程落地、质检与成本" plain="每条视频都要出一份检查报告" lead={<>先定接口，再配供应商；每个模型都是能单独重启的进程。自动化不等于无条件发布，每条视频都出一份可追溯的 QA 报告。</>}>
        <h3 className="opc-sub">项目结构</h3>
        <pre className="avs-code"><code>{PROJECT_TREE}</code></pre>
        <h3 className="opc-sub">运行策略</h3>
        <dl className="avs-dl">{RUN_RULES.map(r => <div key={r.name}><dt>{r.name}</dt><dd>{r.text}</dd></div>)}</dl>
        <Note label="本地验收清单"><p>{OFFLINE_CHECK}</p></Note>
        <h3 className="opc-sub">质量检查</h3>
        <dl className="avs-dl" data-testid="avs-qa">{QA_CHECKS.map(q => <div key={q.name}><dt>{q.name}</dt><dd>{q.text}</dd></div>)}</dl>
        <h3 className="opc-sub">成本与产能（120 秒视频，规划示例）</h3>
        <ul className="avs-list">{COST_NOTES.map(c => <li key={c}>{c}</li>)}</ul>
</Chapter>

      <Chapter id="avs-milestones" no={8} title="开发里程碑" plain={`分 ${MILESTONES.length} 步做，过了上面的第 4 关才动手`} lead={<>按能交付的结果分阶段，不拿模型数量当进度。</>}>
        <ol className="avs-ms" data-testid="avs-milestones">
          {MILESTONES.map((m, i) => (
            <li key={m.id} className="avs-ms__item">
              <span className="avs-ms__id">{i + 1}</span>
              <div>
                <h3>{m.name}</h3>
                <p>{m.scope}</p>
                <p className="avs-ms__done">验收：{m.done}</p>
              </div>
            </li>
          ))}
        </ol>
        <h3 className="opc-sub">原来想的第一个用途：本站的投资内容</h3>
        <p className="avs-p">{FIRST_APP}</p>
        <p className="opc-fine">要发到视频平台，先弄清账号需要什么资质，没弄清之前不拿投资内容试。</p>
        <h3 className="opc-sub">最终推荐组合</h3>
        <div className="avs-modes">
          {FINAL_COMBOS.map(c => <article key={c.name} className="avs-mode"><h3>{c.name}</h3><p>{c.text}</p></article>)}
        </div>
</Chapter>

      <Chapter id="avs-refs" note no={9} title="参考资料" plain={`共 ${REFERENCES.length} 条出处，可点开核对`} lead={<>检索于 {AVS_CHECKED}。选型综合官方项目、模型卡、API 文档和工作流适配资料，不是同条件独立实测；版本、价格、授权以部署时的官方文档为准。</>}>
        <ol className="avs-reflist" data-testid="avs-refs">
          {REFERENCES.map(r => (
            <li key={r.no} id={`avs-ref-${r.no}`}>
              <span className="avs-reflist__no">[{r.no}]</span>{r.name}
              {r.urls.map((u, i) => <a key={u} href={u} target="_blank" rel="noopener noreferrer">链接 {i + 1}</a>)}
            </li>
          ))}
        </ol>
        <p className="opc-fine">所有成本、音频参数、模板数量和测试规模都是建议或示例。正式上线前要用实际机器、真实内容、最新服务条款和测试结果校准。开源代码与模型权重的许可证可能不同，要分别检查。</p>
</Chapter>
    </Page>
  )
}
