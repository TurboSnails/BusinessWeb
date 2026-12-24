import React from 'react'
import { Marked } from 'marked'
import markdown from '../../content/dropshipping-strategy.md?raw'
import downloadUrl from '../../content/dropshipping-strategy.md?url'
import DropshippingCalculator from './DropshippingCalculator'
import PlainFold from '../PlainFold'
import '../../styles/ai-learning.css'
import '../../styles/skill-guide.css'

// 仅渲染随代码审阅的本地文章，不接收用户输入的 HTML。
const parser = new Marked({ renderer: {
  // 标题由页面和收起块给出
  heading({ depth, tokens }) {
    return depth === 1 ? '' : `<h${depth}>${this.parser.parseInline(tokens)}</h${depth}>\n`
  },
} })
/** 每章一句大白话，顺序同原文 */
const PLAIN = [
  '别人发货，你负责卖和售后，出问题算你的',
  '先只选一个平台，看清它让不让代发',
  '先拿熟悉的桌面小物件试，买样品再上架',
  '示例一单赚 20 元，扣掉固定开支后剩得很少',
  '准备约 2000 元，亏满 1000 元就停',
  '分四周走，每周要拿出一样看得见的结果',
  '没人看和没人买是两回事，一次只改一处',
  '花钱前先写好什么情况停、什么情况加',
  '从核对库存到记账，一单五步',
  '先手工做，重复多了再让电脑帮忙',
  '规则来自哪里、哪天查的，上架前要再查',
]
// 按二级标题切成一章一块；第一段开头说明放进第一章里
const [introMd, ...chapterMd] = markdown.split(/^(?=## )/m)
const sections = chapterMd.map((md, i) => {
  const [heading, ...body] = md.split('\n')
  return { id: `dropshipping-section-${i + 1}`, title: heading.slice(3), plain: PLAIN[i] ?? '', html: parser.parse((i === 0 ? introMd : '') + body.join('\n')) as string }
})

export default function DropshippingStrategy(): JSX.Element {
  return <div className="dropshipping-strategy learning-page">
    <div className="dropshipping-downloads">
      <a className="learning-download" href={downloadUrl} download="无货源电商-30天实施方案.md">下载完整方案</a>
      <a className="learning-download" href={`${import.meta.env.BASE_URL}templates/dropshipping-orders.csv`} download="无货源电商-订单记账模板.csv">下载订单记账模板</a>
    </div>
    <details className="gp-weeks">
      <summary>目录</summary>
      <nav className="skill-guide-toc" aria-label="无货源电商实施目录">
        <ol>
          <li><a href="#dropshipping-calculator">利润测算</a></li>
          {sections.map(section => <li key={section.id}><a href={`#${section.id}`}>{section.title}</a></li>)}
        </ol>
      </nav>
    </details>
    <PlainFold id="dropshipping-calculator" title="利润测算" plain="示例：一单赚 20 元，一个月 30 单只剩 100 元，可改数字自己算">
      <DropshippingCalculator />
    </PlainFold>
    <article aria-label="无货源电商说明与实施建议">
      {sections.map(section => (
        <PlainFold key={section.id} id={section.id} title={section.title} plain={section.plain}>
          <div className="learning-document" dangerouslySetInnerHTML={{ __html: section.html }} />
        </PlainFold>
      ))}
    </article>
  </div>
}
