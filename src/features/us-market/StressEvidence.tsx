import React from 'react'
import { proxies, type EvidenceRow } from './stressEvidenceModel'
import './stressEvidence.css'

type EvidenceId = EvidenceRow['id']

type Meta = {
  id: EvidenceId
  group: 'proxy' | 'side'
  name: string
  meaning: string
  limit: string
  /** 一手产品页 / 数据页；欧元债相对回报另附 IBGX */
  links: { label: string; href: string }[]
  format: (v: number) => string
}

const MISSING = '暂缺'

const signed = (v: number, digits: number): string => {
  const body = Math.abs(v).toFixed(digits)
  if (v > 0) return `+${body}`
  if (v < 0) return `−${body}`
  return body
}

/** 产品 id：239637 EEM · 239565 HYG · 251726 IEAC · 251843 IHYG · 251736 IBGX（实测产品页） */
const META: Record<EvidenceId, Meta> = {
  eem: {
    id: 'eem',
    group: 'proxy',
    name: '新兴市场股票 · EEM',
    meaning: '与 20 个观测日前相比，EEM 流通份额的变化率。',
    limit: '单只基金的份额增减无法代表整个新兴市场的资金净流量。',
    links: [
      { label: 'iShares EEM（239637）', href: 'https://www.ishares.com/us/products/239637/ishares-msci-emerging-markets-etf' },
    ],
    format: v => `${signed(v, 2)}%`,
  },
  hyg: {
    id: 'hyg',
    group: 'proxy',
    name: '高收益债 · HYG',
    meaning: '与 20 个观测日前相比，HYG 流通份额的变化率。',
    limit: '份额变化可用于观察申赎，不能直接换算成全市场资金流量。',
    links: [
      { label: 'iShares HYG（239565）', href: 'https://www.ishares.com/us/products/239565/ishares-iboxx-high-yield-corporate-bond-etf' },
    ],
    format: v => `${signed(v, 2)}%`,
  },
  ieac: {
    id: 'ieac',
    group: 'proxy',
    name: '欧元投资级债 · IEAC',
    meaning: 'IEAC 近 20 个共同观测日的含分红回报减去欧元 3–5 年政府债基金 IBGX 的同期回报。',
    limit: '负值表示跑输政府债基金。两者久期不同，不能据此反推信用违约互换（CDS）报价。',
    links: [
      { label: 'iShares IEAC（251726）', href: 'https://www.ishares.com/uk/individual/en/products/251726/ishares-core-corp-bond-ucits-etf-ieac' },
      { label: 'iShares IBGX（251736）', href: 'https://www.ishares.com/uk/individual/en/products/251736/IBGX' },
    ],
    format: v => `${signed(v, 2)} 百分点`,
  },
  ihyg: {
    id: 'ihyg',
    group: 'proxy',
    name: '欧元高收益债 · IHYG',
    meaning: 'IHYG 近 20 个共同观测日的含分红回报减去欧元 3–5 年政府债基金 IBGX 的同期回报。',
    limit: '负值表示跑输政府债基金。回报差同时受利率、久期和信用风险影响。',
    links: [
      { label: 'iShares IHYG（251843）', href: 'https://www.ishares.com/uk/individual/en/products/251843/ishares-euro-high-yield-corporate-bond-ucits-etf' },
      { label: 'iShares IBGX（251736）', href: 'https://www.ishares.com/uk/individual/en/products/251736/IBGX' },
    ],
    format: v => `${signed(v, 2)} 百分点`,
  },
  de: {
    id: 'de',
    group: 'side',
    name: '德国企业债利差',
    meaning: '德国央行公布的企业债收益率减去德国公共部门债券收益率。',
    limit: '反映德国国内的融资成本差距，未按评级和期限配对。',
    links: [
      {
        label: 'Bundesbank 企业债 X2000',
        href: 'https://api.statistiken.bundesbank.de/rest/download/BBSIS/D.I.UMR.RD.EUR.X2000.B.A.A.R.A.A._Z._Z.A?format=csv&lang=en',
      },
      {
        label: 'Bundesbank 公共债 S13',
        href: 'https://api.statistiken.bundesbank.de/rest/download/BBSIS/D.I.UMR.RD.EUR.S13.B.A.A.R.A.A._Z._Z.A?format=csv&lang=en',
      },
    ],
    format: v => `${v.toFixed(1)} bp`,
  },
  cash: {
    id: 'cash',
    group: 'side',
    name: '欧元货币市场压力',
    meaning: '欧洲央行系统性压力综合指标（CISS）中，货币市场分项的贡献值。',
    limit: '数值越高，该分项对整体压力的贡献越大。不能换算成利差。',
    links: [
      {
        label: 'ECB CISS SS_MMN.CON',
        href: 'https://data-api.ecb.europa.eu/service/data/CISS/D.U2.Z0Z.4F.EC.SS_MMN.CON?format=csvdata',
      },
      { label: 'ECB Data Portal · CISS', href: 'https://data.ecb.europa.eu/data/datasets/CISS' },
    ],
    format: v => v.toFixed(4),
  },
  swap: {
    id: 'swap',
    group: 'side',
    name: '美联储流动性互换余额',
    meaning: '美联储与其他央行之间流动性互换的周三余额。',
    limit: '观察央行资金使用规模，不代表欧元或日元的跨币种基差报价。',
    links: [
      { label: 'FRED SWPT', href: 'https://fred.stlouisfed.org/series/SWPT' },
      {
        label: 'Fed H.4.1',
        href: 'https://www.federalreserve.gov/releases/h41/',
      },
    ],
    format: v =>
      `${new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 }).format(v)} 百万美元`,
  },
}

const PROXY_ORDER = [...proxies]
const SIDE_ORDER: EvidenceId[] = ['de', 'cash', 'swap']

function valueText(meta: Meta, value: number | null): string {
  return value === null || !Number.isFinite(value) ? MISSING : meta.format(value)
}

function RowView({ row }: { row: EvidenceRow }): JSX.Element {
  const meta = META[row.id]
  return (
    <li className="us-evidence__row" data-id={row.id} data-stale={row.stale ? 'true' : 'false'} data-carried={row.carried ? 'true' : 'false'}>
      <div className="us-evidence__row-head">
        <span className="us-evidence__name">{meta.name}</span>
        <span className="us-evidence__tags">
          {row.stale && <span className="us-evidence__tag">旧值</span>}
          {row.carried && <span className="us-evidence__tag">沿用</span>}
        </span>
      </div>
      <dl className="us-evidence__facts">
        <div>
          <dt>观察日</dt>
          <dd>{row.date ? <time dateTime={row.date}>{row.date}</time> : MISSING}</dd>
        </div>
        {meta.group === 'proxy' && <div>
          <dt>变化起点</dt>
          <dd>{row.start ? <time dateTime={row.start}>{row.start}</time> : MISSING}</dd>
        </div>}
        <div>
          <dt>{meta.group === 'side' ? '观测值' : row.id === 'eem' || row.id === 'hyg' ? '份额变化' : '回报差'}</dt>
          <dd className="us-evidence__value">{valueText(meta, row.value)}</dd>
        </div>
      </dl>
      <details>
      <summary>口径与来源</summary>
      <p className="us-evidence__meaning">{meta.meaning}</p>
      <p className="us-evidence__limit">{meta.limit}</p>
      <p className="us-evidence__sources">
        来源
        {meta.links.map((link, i) => (
          <React.Fragment key={link.href}>
            {i === 0 ? '　' : ' · '}
            <a href={link.href} target="_blank" rel="noopener noreferrer">{link.label}</a>
          </React.Fragment>
        ))}
      </p>
      </details>
    </li>
  )
}

function Group({
  title,
  hint,
  ids,
  byId,
}: {
  title: string
  hint: string
  ids: readonly EvidenceId[]
  byId: Map<EvidenceId, EvidenceRow>
}): JSX.Element | null {
  const rows = ids.map(id => byId.get(id)).filter((r): r is EvidenceRow => Boolean(r))
  if (!rows.length) return null
  return (
    <section className="us-evidence__group" aria-label={title}>
      <h4 className="us-evidence__group-title">
        {title}
        <span className="us-evidence__group-hint">{hint}</span>
      </h4>
      <ul className="us-evidence__list">{rows.map(r => <RowView key={r.id} row={r} />)}</ul>
    </section>
  )
}

/** 专题页旁证观察区：只展示，不计分、不编造红绿灯 */
export function StressEvidence({ rows }: { rows: EvidenceRow[] }): JSX.Element {
  const byId = new Map(rows.map(r => [r.id, r]))
  return (
    <section className="us-evidence" aria-label="压力旁证观察">
      <header className="us-evidence__head">
        <h3>资金流与信用压力补充观察</h3>
        <p className="us-evidence__note">以下数据不计入主版和扩充版。日期为各来源的观测日，公布时间可能更晚。</p>
      </header>
      <Group
        title="4 项替代观察"
        hint="份额变化率与欧元公司债基金相对政府债基金的总回报差"
        ids={PROXY_ORDER}
        byId={byId}
      />
      <Group
        title="3 项独立参考"
        hint="各项单位和更新时间不同，请分开阅读。"
        ids={SIDE_ORDER}
        byId={byId}
      />
    </section>
  )
}

export const EVIDENCE_META = META
export const EVIDENCE_MISSING = MISSING
