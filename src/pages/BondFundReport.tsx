import React from 'react'
import { Badge, Page } from '../components/ui'
import InvestmentOutline, { type OutlineItem } from '../components/InvestmentOutline'
import reportHtml from '../content/bond-fund-recommendation.html?raw'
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

function daysSince(date: string): number {
  return Math.max(0, Math.floor((Date.now() - Date.parse(`${date}T00:00:00+08:00`)) / 86_400_000))
}

export default function BondFundReport(): JSX.Element {
  const age = daysSince(BOND_REPORT_DATE)
  return (
    <Page className="bond-report-page">
      <p className="bond-report-notice" role="note">
        <span className="bond-report-notice__head">
          <Badge tone="warm">存档</Badge>
          <strong>原始报告 · {BOND_REPORT_DATE}</strong>
          <span className="bond-report-notice__age">已存 {age} 天，不再更新</span>
        </span>
        原始报告存档（{BOND_REPORT_DATE}）。文中的基金数据和结论来自用户提供的文件，页面未逐条复核；原文未附可直接核对的来源链接。请在决策前查看基金公司最新公告和基金合同。
      </p>
      {outline.length >= 4 && <InvestmentOutline label="债基报告目录" items={outline} />}
      <article className="bond-report" aria-label="债基推荐报告原文" dangerouslySetInnerHTML={{ __html: reportBody }} />
    </Page>
  )
}
