import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { PROGRESS_KEY, readProgress, roadmapHtml, tasks, weeks } from '../features/ai-learning/roadmap'
import '../styles/ai-learning.css'
import { Page } from '../components/ui'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import '../styles/guide-plain.css'

/** 每一天的正文收起来，勾选框留在外面 */
const foldDays = (html: string): string => html.split(/(?=<h3 )/).map(chunk => {
  const day = chunk.match(/^(<h3 [^>]*>.*?<\/h3>)\s*(<div class="learning-days">[\s\S]*?<\/div>)([\s\S]*)$/)
  return day ? `<div class="gp-day"><details><summary>${day[1]}</summary>${day[3]}</details>${day[2]}</div>` : chunk
}).join('')

/** 章节编号 → 一句大白话；周章节另外带上天数进度 */
const PLAIN: Record<string, string> = {
  目录: '各章标题，点了就跳过去',
  1: '有安卓和后端底子，只补网页这一块',
  2: '八周后能自己把网站产品做到上线',
  3: '做一个用 AI 研究股票的网站',
  4: '每周交一样能用的东西，共 8 周',
  5: '补网页基础，做出自选股页面',
  6: '把页面拆成小块，做出看板',
  7: '变成能来回跳转的多页面网站',
  8: '能注册登录，各人数据分开存',
  9: 'AI 的分析能边写边显示',
  10: '让 AI 查资料、写研究报告',
  11: '加上套餐、付款测试和次数限制',
  12: '用正式网址上线',
  13: '有些技术现在先别学',
  14: '每天记一笔，最后按清单验收',
}

const [introHtml, ...chapterHtml] = roadmapHtml.split(/(?=<h2 id=)/)
const chapters = chapterHtml.map(chunk => {
  const [, id, inner] = chunk.match(/^<h2 id="([^"]*)">(.*?)<\/h2>/) as RegExpMatchArray
  const title = new DOMParser().parseFromString(inner, 'text/html').body.textContent ?? ''
  const week = Number(title.match(/Week (\d+)：/)?.[1] ?? 0)
  return { id, title, week, plain: PLAIN[title.split('.')[0]] ?? '', html: foldDays(chunk.slice(chunk.indexOf('</h2>') + 5)) }
})

/** 勾到过的最靠后的一周；那周全勾完了就算下一周；一个没勾是第 1 周 */
function currentWeek(done: Set<string>): number {
  let week = Math.max(1, ...tasks.filter(task => done.has(task.id)).map(task => task.week))
  while (week < weeks.length && tasks.filter(task => task.week === week).every(task => done.has(task.id))) week++
  return week
}

export default function AiLearningPlan(): JSX.Element {
  const [completed, setCompleted] = useState(readProgress)
  const [saveError, setSaveError] = useState(false)
  const documentRef = useRef<HTMLDivElement>(null)
  // 只在进页时定一次，勾选过程中不自动收起正在看的那一周
  const [openWeek] = useState(() => currentWeek(new Set(completed)))
  const done = new Set(completed)
  const daysDone = tasks.filter(task => task.day && done.has(task.id)).length
  const checks = tasks.filter(task => !task.day)
  const checksDone = checks.filter(task => done.has(task.id)).length
  const week = currentWeek(done)
  const finished = tasks.filter(task => task.week > 0).every(task => done.has(task.id))

  useEffect(() => {
    documentRef.current?.querySelectorAll<HTMLInputElement>('input[data-task]').forEach(input => {
      input.checked = completed.includes(input.dataset.task ?? '')
    })
  }, [completed])

  function toggle(event: React.MouseEvent<HTMLDivElement>) {
    const input = event.target
    if (!(input instanceof HTMLInputElement) || !input.dataset.task) return
    const id = input.dataset.task
    const next = input.checked ? [...new Set([...completed, id])] : completed.filter(item => item !== id)
    setCompleted(next)
    try {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(next))
      setSaveError(false)
    } catch { setSaveError(true) }
  }

  return (
    <Page className="animate-fade-in lab-page learning-page gp-page">
      <Link to="/ai" className="lab-back">← AI实验室</Link>
      <header className="page-head">
        <h1 data-scene="studio">AI 全栈 8 周实战学习路线</h1>
        <a className="learning-download" href={`${import.meta.env.BASE_URL}ai-learning/${encodeURIComponent('AI全栈8周学习路线.md')}`} download="AI全栈8周学习路线.md">下载学习计划（Markdown）</a>
      </header>
      <PlainCard
        testId="roadmap-card"
        title="8 周做出一个能上线的 AI 网站产品"
        action={finished ? '八周都勾完了，对照最后一章的清单验收。' : <>现在学第 {week} 周，打开下面那一章，做完一天勾一天。</>}
        rows={[
          { id: 'week', label: '这一周', word: weeks[week - 1].title, tone: 'mid' },
          { id: 'days', label: '已经学了', word: `${daysDone} / 56 天`, tone: 'mid' },
          { id: 'how', label: '怎么学', word: '两成看资料，八成动手做', tone: 'mid' },
        ]}
        note="20% 学习，80% 实践。围绕一个真实产品，从 Web 基础走到 AI SaaS 上线。"
      />
      <section className="learning-progress" aria-label="学习进度">
        <div className="learning-progress__summary" aria-live="polite">
          <strong>已完成 {daysDone} / 56 天</strong>
          <span>{Math.round(daysDone / 56 * 100)}%</span>
        </div>
        <progress aria-label="总体学习进度" value={daysDone} max={56} />
        <p>验收项 {checksDone} / {checks.length} · 勾选后自动保存在当前浏览器。</p>
        {saveError && <p role="alert">当前浏览器无法保存进度，离开页面后本次更改可能丢失。</p>}
        <details className="gp-weeks">
        <summary>看八周各学了几天</summary>
        <nav className="learning-weeks ui-tones" aria-label="每周学习进度">
          {weeks.map(w => {
            const count = tasks.filter(task => task.week === w.number && task.day && done.has(task.id)).length
            return <a key={w.number} href={`#${w.anchor}`} aria-label={`Week ${w.number} 学习进度`}>
              <strong>Week {w.number}</strong><span>{w.title}</span><span>{count} / 7 天</span>
              <progress aria-label={`第 ${w.number} 周`} value={count} max={7} />
            </a>
          })}
        </nav>
        </details>
      </section>
      <div ref={documentRef} className="gp-roadmap" onClick={toggle}>
        {chapters.map((chapter, i) => {
          const count = tasks.filter(task => task.week === chapter.week && task.day && done.has(task.id)).length
          return (
            <PlainFold
              key={chapter.id}
              id={chapter.id}
              title={chapter.title}
              plain={chapter.week ? `${count} / 7 天 · ${chapter.plain}` : chapter.plain}
              defaultOpen={chapter.week === openWeek}
            >
              {/* 第一章前面带上全文开头的目标和原则 */}
              <div className="learning-document" dangerouslySetInnerHTML={{ __html: (i === 0 ? introHtml : '') + chapter.html }} />
            </PlainFold>
          )
        })}
      </div>
    </Page>
  )
}
