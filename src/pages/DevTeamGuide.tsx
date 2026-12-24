import React from 'react'
import { Link } from 'react-router-dom'
import { Marked } from 'marked'
import { Page } from '../components/ui'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import '../styles/guide-plain.css'
import markdown from '../content/dev-team-README.md?raw'
import downloadUrl from '../content/dev-team-README.md?url'
import '../styles/ai-learning.css'
import '../styles/skill-guide.css'

const parser = new Marked({ renderer: {
  // The page header supplies the document title.
  heading({ depth, tokens }) {
    return depth === 1 ? '' : `<h${depth}>${this.parser.parseInline(tokens)}</h${depth}>\n`
  },
} })
// Only the reviewed, repository-owned README is rendered, never user input.
// 按二级标题切成一章一块：第一段是开头说明，其余每章收起。
const [introMd, ...chapterMd] = markdown.split(/^(?=## )/m)
const intro = parser.parse(introMd) as string
/** 每章一句大白话，顺序同 README */
const PLAIN = [
  '要装好三样东西，至少有一个能用的 AI 工具',
  '解压、装进项目、自检一次',
  '自动猜的文件夹可能不对，要自己填一下',
  '说一句话交任务，队长拆开派给别人',
  '先从只看不改的检查用起',
  '有些功能还没试过，别当成已验证',
  '升级前先比较差异，免得丢掉改动',
]
const sections = chapterMd.map((md, i) => {
  const [heading, ...body] = md.split('\n')
  return { id: `dev-team-section-${i + 1}`, title: heading.slice(3).replace(/`/g, ''), plain: PLAIN[i] ?? '', html: parser.parse(body.join('\n')) as string }
})

export default function DevTeamGuide(): JSX.Element {
  return (
    <Page variant="reading" className="lab-page learning-page skill-guide-page gp-page">
      <Link to="/ai#lab-skills" className="lab-back">← 返回 AI 实验室</Link>
      <header className="page-head">
        <h1 data-scene="studio">dev-team 使用说明</h1>
        <div className="skill-download-actions">
          <a className="skill-download" href={`${import.meta.env.BASE_URL}ai-skills/dev-team.zip`} download="dev-team.zip">下载 dev-team ZIP</a>
          <a className="skill-guide" href={downloadUrl} download="dev-team-README.md">下载原文（Markdown）</a>
        </div>
      </header>
      <PlainCard
        testId="dev-team-card"
        title="让一个 AI 当队长，派活给别的 AI 干"
        action="先装进一个项目、跑一次自检，再填好配置里的文件夹。"
        rows={[
          { id: 'need', label: '要先有', word: 'Node 20+、Orca、能用的 AI 工具', tone: 'mid' },
          { id: 'first', label: '第一次用', word: '只让它检查，不让改', tone: 'mid' },
          { id: 'checked', label: '还没试过', word: '让它改代码、多任务同时做', tone: 'mid' },
        ]}
        note="从安装、自检和项目配置开始，了解派工、审查、交接与验证范围。"
      />
      <nav className="skill-guide-toc" aria-label="使用说明目录">
        <ol>{sections.map(section => <li key={section.id}><a href={`#${section.id}`}>{section.title}</a></li>)}</ol>
      </nav>
      <article className="gp-article" aria-label="dev-team 完整使用说明">
        <PlainFold id="dev-team-about" title="这个包是什么" plain="里面是技能本体和说明，不带任何私人信息">
          <div className="learning-document" dangerouslySetInnerHTML={{ __html: intro }} />
        </PlainFold>
        {sections.map(section => (
          <PlainFold key={section.id} id={section.id} title={section.title} plain={section.plain}>
            <div className="learning-document" dangerouslySetInnerHTML={{ __html: section.html }} />
          </PlainFold>
        ))}
      </article>
    </Page>
  )
}
