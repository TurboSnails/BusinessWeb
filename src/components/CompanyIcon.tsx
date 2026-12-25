import React, { useState } from 'react'
import iconList from '../data/companyIcons.json'
import { withBase } from '../data/notesLinks'

const available = new Set(Object.entries(iconList as Record<string, string>).flatMap(([m, codes]) => codes.split(' ').filter(Boolean).map(c => `${m}-${c}`)))

/** 图标文件名：纳指与中概沿用美股；港股代码补足五位。没有图标时返回 null。 */
export function companyIconKey(market: string, code: string): string | null {
  const m = market === 'ndx' || market === 'adr' ? 'us' : market
  const raw = code.trim().toUpperCase().replace(/\.(HK|SS|SZ|SH|BJ)$/, '')
  const key = `${m}-${m === 'hk' ? raw.padStart(5, '0') : raw}`
  return available.has(key) ? key : null
}

/** 没有图标时用的两个字：中文名取开头两个字，「中国」打头的往后取，免得都一样；没有中文名返回 undefined */
export function iconLabel(name: string | undefined): string | undefined {
  const han = /^[\u4e00-\u9fff]{2,}/.exec((name ?? '').trim())?.[0]
  return han?.replace(/^中国(?=..)/, '').slice(0, 2)
}

/** 公司图标：优先用公司官网的图标，没有或加载失败时显示公司名的两个字，没有中文名才显示代码。旁边已有公司名，读屏跳过。 */
export function CompanyIcon({ market, code, name, label = iconLabel(name), large = false }: { market: string; code: string; name?: string; label?: string; large?: boolean }): JSX.Element {
  const key = companyIconKey(market, code)
  const [failed, setFailed] = useState<string | null>(null)
  const size = large ? 54 : 42
  const cls = `rf-mono${large ? ' rf-mono--lg' : ''}`
  if (!key || failed === key) {
    const text = label ?? code
    return <span className={text.length > 5 ? `${cls} rf-mono--long` : cls} aria-hidden="true">{text}</span>
  }
  return <span className={`${cls} rf-mono--logo`} aria-hidden="true">
    <img src={withBase(`/company-icons/${key}.webp`)} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setFailed(key)} />
  </span>
}
