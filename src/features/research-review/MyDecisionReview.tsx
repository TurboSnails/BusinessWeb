// /invest/review 顶部「我的决策复盘」：只读本机候选记录的个人区，与下方作者存档严格分开。
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Badge, Callout, Card } from '../../components/ui'
import { localDay } from '../../utils/date'
import { MARKET_LABEL } from '../candidates/markets'
import { DECISION_ACTIONS } from '../candidates/validation'
import { buildReviewRows, readLocalCandidates, type ReadResult, type ReviewBucket, type ReviewRow } from './myReview'

const BUCKET_LABEL: Record<ReviewBucket, string> = { overdue: '已逾期', today: '今天到期', upcoming: '以后', unrecorded: '还没写决策记录' }
const BUCKET_TONE: Record<ReviewBucket, 'up' | 'warm' | 'muted'> = { overdue: 'up', today: 'warm', upcoming: 'muted', unrecorded: 'muted' }
const BUCKETS: ReviewBucket[] = ['overdue', 'today', 'upcoming', 'unrecorded']

function Row({ row }: { row: ReviewRow }): JSX.Element {
  const { item, latest } = row
  const code = encodeURIComponent(item.code)
  const name = `${MARKET_LABEL[item.market]} ${item.code}`
  return (
    <li className="mr-row">
      <details className="mr-row__details">
        <summary>
          <span className="mr-row__who">{name}</span>
          <span className="mr-row__meta">
            {latest
              ? <>最近记录：{DECISION_ACTIONS[latest.action]} · 复查日 {latest.nextCheck}{row.overdueDays ? `（逾期 ${row.overdueDays} 天）` : ''}</>
              : <>尚无决策记录</>}
          </span>
        </summary>
        <div className="mr-row__body">
          {latest ? (
            <dl className="mr-fields">
              <dt>上次理由</dt><dd>{latest.why}</dd>
              <dt>证伪条件</dt><dd>{latest.wrong}</dd>
              <dt>下次复查日</dt><dd>{latest.nextCheck}</dd>
              <dt>记录时间</dt><dd>{latest.at.slice(0, 10)}{row.recordCount > 1 ? ` · 该公司共 ${row.recordCount} 条记录，此处只看最新一条` : ''}</dd>
            </dl>
          ) : <p className="mr-empty-row">这家公司还在候选池里，没写过决策记录。</p>}
          {latest?.action === 'sell' && <p className="mr-caution">最近一条记为「卖出」，不等于已清仓；实际持仓以你的账户为准。</p>}
          <p className="mr-links">
            <Link className="tool-btn" to={`/research-notes/${item.market}/${code}`}>看这家公司</Link>
            <Link className="tool-btn" to="/candidates">去候选池操作</Link>
            <Link className="tool-btn" to={`/invest?${new URLSearchParams({ q: item.code })}`}>在全投资搜索中查找</Link>
          </p>
        </div>
      </details>
    </li>
  )
}

export default function MyDecisionReview({ today = localDay(), read = readLocalCandidates }: { today?: string; read?: () => ReadResult }): JSX.Element {
  const result = useMemo(() => read(), [read])
  const rows = useMemo(() => (result.status === 'ok' ? buildReviewRows(result.items, today) : []), [result, today])
  return (
    <section className="mr-section" aria-labelledby="mr-title">
      <h2 id="mr-title" className="rr-h2">我的决策复盘</h2>
      <Link className="tool-btn" to="/invest/decision-quality">评估每一条决策，查看反复出现的错误</Link>
      <p className="mr-scope" role="note">
        <Badge tone="up">仅本机</Badge>
        <span>读取这台设备浏览器里的候选记录，不上传、不同步、不修改；换设备或清除浏览器数据后看到的会不同。只按你自己写下的复查日整理，不计算收益或胜率。</span>
      </p>
      {result.status === 'unreadable' && (
        <Callout tone="warn" title="读不到本机候选记录">
          浏览器存储被禁用，或记录格式无法识别。本页没有改动任何内容。可到<Link to="/candidates">候选池</Link>查看；如需恢复，请先在那里导出备份再处理。
        </Callout>
      )}
      {result.status === 'empty' && (
        <Callout tone="info" title="这台设备上还没有候选记录">
          在<Link to="/candidates">候选池</Link>加入公司并写下理由、证伪条件和下次复查日，这里就会按复查日排好队。
        </Callout>
      )}
      {result.status === 'ok' && BUCKETS.map(b => {
        const list = rows.filter(r => r.bucket === b)
        if (!list.length) return null
        return (
          <Card key={b} as="section" className="mr-group" title={`${BUCKET_LABEL[b]}（${list.length}）`} actions={<Badge tone={BUCKET_TONE[b]}>{BUCKET_LABEL[b]}</Badge>}>
            <ul className="mr-list">{list.map(r => <Row key={`${r.item.market}:${r.item.code}`} row={r} />)}</ul>
          </Card>
        )
      })}
      <p className="rr-note">每家公司只取最新一条决策记录。下方「作者存档」是 2026-12-08 的作者评估，与这里的个人记录无关。</p>
    </section>
  )
}
