import React from 'react'
import type { ChangesView, ReleaseStatus } from './changes'
import PlainFold from '../../components/PlainFold'
import { changesPlain } from './plain'

const STATUS_TEXT: Record<ReleaseStatus, string> = {
  new: '新发布',
  revised: '修订',
  same: '无新发布',
  unknown: '',
}

function statusText(view: ChangesView, row: ChangesView['rows'][number]): string {
  const parts: string[] = []
  if (view.weekSnapshot && row.weekStatus !== 'unknown') {
    parts.push(`周：${STATUS_TEXT[row.weekStatus]}${row.weekStatus === 'revised' && row.revisedFrom ? `（原 ${row.revisedFrom}）` : ''}`)
  }
  if (view.monthSnapshot && row.monthStatus !== 'unknown') {
    parts.push(`月：${STATUS_TEXT[row.monthStatus]}${row.monthStatus === 'revised' && row.revisedFrom && row.weekStatus !== 'revised' ? `（原 ${row.revisedFrom}）` : ''}`)
  }
  return parts.join(' · ')
}

function snapshotLead(view: ChangesView): string {
  if (!view.since) return '新发布 / 修订的区分要靠每天的读数快照，快照文件暂时读不到，只显示数值变化。'
  if (!view.weekSnapshot) return `新发布 / 修订的区分要靠每天的读数快照，自 ${view.since} 起积累，满一周后显示。`
  if (!view.monthSnapshot) return `读数快照自 ${view.since} 起积累：已可区分本周是新发布还是修订，满一个月后再加上月度对比。`
  return `读数快照自 ${view.since} 起积累。“修订”指观测日没变、数值被改了。`
}

export default function OverviewChanges({ view }: { view: ChangesView }): JSX.Element {
  return (
    <PlainFold id="mm-changes" className="mm-ctx" title="这周、这个月变了什么" plain={changesPlain(view)}>
      <p className="mm-overview__section-lead">
        {`以 ${view.asOf} 为基准，对比 ${view.weekRef}（一周前）与 ${view.monthRef}（一月前）当天或之前最近的观测。月度宏观数据与上一期比，周列留空。`}
      </p>
      <p className="mm-overview__section-lead">{snapshotLead(view)}</p>
      <div className="mm-ctx__changes" role="table" aria-label="关键读数的周 / 月变化">
        <div className="mm-ctx__change mm-ctx__change--head" role="row">
          <span role="columnheader">读数</span>
          <span role="columnheader">现值</span>
          <span role="columnheader">较一周前</span>
          <span role="columnheader">较一月前</span>
        </div>
        {view.rows.map(row => {
          const status = statusText(view, row)
          return (
            <div key={row.key} className="mm-ctx__change" role="row">
              <span role="rowheader" className="mm-ctx__change-name">
                {row.label}
                {status && <span className="mm-ctx__change-status">{status}</span>}
              </span>
              <span role="cell" className="mm-ctx__change-value">
                {row.currentText}
                {row.current && <span className="mm-overview__muted">{row.current[0]}</span>}
              </span>
              <span role="cell" data-label="较一周前">{row.week}</span>
              <span role="cell" data-label="较一月前">{row.month}</span>
            </div>
          )
        })}
      </div>
      <p className="mm-overview__muted mm-ctx__foot">
        对比值取自当前修订版的历史序列；快照里记录的是每天当时看到的观测日与数值，用来判断是新发布还是修订。
      </p>
    </PlainFold>
  )
}
