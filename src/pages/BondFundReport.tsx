import React, { useState } from 'react'
import { isWide } from '../hooks/useWide'
import PlainCard from '../components/PlainCard'
import { Page } from '../components/ui'
import InvestmentOutline, { type OutlineItem } from '../components/InvestmentOutline'
import reportHtml from '../content/bond-fund-recommendation.html?raw'
import '../styles/plain-fold.css'
import '../styles/bond-fund-report.css'

// 这份报告是随项目保存的静态原文；只提取 body，使其在站点导航内展示。
const rawBody = reportHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? ''

export const BOND_REPORT_DATE = '2026-10-14'

const TAG_GROUP: Record<string, string> = { 环境: '背景', 档一: '基金档位', 档二: '基金档位', 档三: '基金档位', 经理: '经理与配置', 配置: '经理与配置' }

// 只给原文里的 <h2> 补 id（属性），正文文字不动；目录标签取「标签 · 标题」，括号里的补充说明不进目录。
const outline: OutlineItem[] = []
const reportBody = rawBody.replace(/<h2>(\s*<span class="tag">([^<]*)<\/span>([^<]*))<\/h2>/g, (_m, inner: string, tag: string, title: string) => {
  const id = `bond-report-sec-${outline.length + 1}`
  outline.push({ id, label: `${tag} · ${title.replace(/[（(].*$/, '').trim()}`, group: TAG_GROUP[tag] ?? '正文' })
  return `<h2 id="${id}">${inner}</h2>`
})

// 原文分块收起（只在外面套壳，文字不动）；rows 是该块表格里的行数
const PLAIN: Record<string, (rows: number) => string> = {
  环境: () => '原报告的数字：收益越高的类型，跌得通常也越深。',
  档一: n => `跌得最少的一类，原报告列了 ${n} 只短期债券基金。`,
  档二: n => `原报告列了 ${n} 只中长期债券基金，其中有的被提示风险偏大。`,
  档三: n => `带一点股票，赚得可能多、跌得也更深；原报告列了 ${n} 只。`,
  经理: () => '这些基金的经理各自怎么做。',
  配置: () => '按能忍多少亏损，原报告分成求稳、均衡、进取三档。',
}

const CHEVRON = '<svg class="pf-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
const fold = (head: string, plain: string, body: string): string =>
  `<details class="pf-fold bond-fold" data-outline-open=""><summary class="summary-plain pf-summary">${head}<span class="pf-plain">${plain}</span>${CHEVRON}</summary><div class="pf-body">${body}</div></details>`

const foldedBody = reportBody
  .replace(/<section>\s*(<h2 id="[^"]+">\s*<span class="tag">([^<]*)<\/span>[\s\S]*?<\/h2>)([\s\S]*?)<\/section>/g,
    (_m, head: string, tag: string, body: string) => `<section>${fold(head, PLAIN[tag]?.(body.match(/<tr><td/g)?.length ?? 0) ?? '', body)}</section>`)
  .replace(/(<div class="warnbox">[\s\S]*?<\/div>\s*<div class="callout">[\s\S]*?<\/div>)/,
    (_m, body: string) => `<section>${fold('<h3>数据来源和一句话结论</h3>', '数据是公开资料汇总；原报告结论是短期债券打底，想多赚再加带股票的。', body)}</section>`)
  .replace(/(<div class="warnbox">\s*📌[\s\S]*?<\/div>)/,
    (_m, body: string) => `<section>${fold('<h3>风险提示</h3>', '过去赚得好，不代表以后也好。', body)}</section>`)

function daysSince(date: string): number {
  return Math.max(0, Math.floor((Date.now() - Date.parse(`${date}T00:00:00+08:00`)) / 86_400_000))
}

export default function BondFundReport(): JSX.Element {
  const [html] = useState(() => isWide() ? foldedBody.replaceAll('<details class="pf-fold', '<details open class="pf-fold') : foldedBody)
  const age = daysSince(BOND_REPORT_DATE)
  return (
    <Page className="bond-report-page">
      <div role="note" aria-label="存档说明">
        <PlainCard
          testId="bond-plain"
          title={`这是 ${BOND_REPORT_DATE} 的旧报告，不再更新`}
          action="别直接照着买。买之前先看基金公司最新公告和基金合同。"
          rows={[
            { id: 'safe', label: '想求稳的', word: '原报告看中短期债券基金', tone: 'mid' },
            { id: 'mid', label: '能忍小波动的', word: '中长期债券基金', tone: 'mid' },
            { id: 'bold', label: '能忍 5% 以上亏损的', word: '带一点股票的债券基金', tone: 'mid' },
          ]}
          note={`原始报告存档（${BOND_REPORT_DATE}），已存 ${age} 天。文中的基金数据和结论来自用户提供的文件，页面未逐条复核；原文未附可直接核对的来源链接。`}
        />
      </div>
      {outline.length >= 4 && <InvestmentOutline label="债基报告目录" items={outline} />}
      <article className="bond-report" aria-label="债基推荐报告原文" dangerouslySetInnerHTML={{ __html: html }} />
    </Page>
  )
}
