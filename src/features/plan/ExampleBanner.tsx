// 投资计划页（作者示例）页首：说明本页不保存；旧 plan2026:* 记录可逐项复制，并始终保留下载原文入口。
import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Info } from 'lucide-react'
import { localToday } from '../invest-start/checks'
import { downloadTextFile } from '../investment-plan/backup'
import {
  LEGACY_DISMISS_KEY,
  hasLegacyRawRecord,
  hasLegacyUserData,
  legacyExportJson,
  planLegacyMerge,
  readLegacyUnmapped,
} from '../investment-plan/legacyImport'
import { buildMigrationPreview } from '../investment-plan/migration'
import { createEmptyPlan } from '../investment-plan/types'

export const MY_PLAN_IMPORT_HREF = '/invest/my-plan?from=plan2026'

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

type LegacyState = { mappable: string[]; unmapped: string[] } | null

/** 只读本机；不显示金额（旧页金额只在「我的计划」里本人确认后展示） */
function readLegacyState(storage: Storage | null): LegacyState {
  if (!storage || !hasLegacyRawRecord(storage)) return null
  try {
    if (storage.getItem(LEGACY_DISMISS_KEY) || !hasLegacyUserData(storage)) return { mappable: [], unmapped: [] }
  } catch {
    /* 读不到偏好就照常提示 */
  }
  const now = new Date().toISOString()
  const preview = buildMigrationPreview(storage, localToday(), { includeCashflow: true })
  const mappable = planLegacyMerge(preview, createEmptyPlan(now, 'preview'))
    .filter(i => i.status === 'import')
    .map(i => i.label)
  return { mappable, unmapped: readLegacyUnmapped(storage).map(u => u.label) }
}

export function ExampleBanner(): JSX.Element {
  const storage = useMemo(safeStorage, [])
  const [legacy, setLegacy] = useState<LegacyState>(() => readLegacyState(storage))

  const dismiss = (): void => {
    try {
      storage?.setItem(LEGACY_DISMISS_KEY, new Date().toISOString())
    } catch {
      /* 写不进也只是本次隐藏 */
    }
    setLegacy({ mappable: [], unmapped: [] })
  }

  return (
    <div className="plan-example-banner">
      <div className="plan-note is-blue" role="note">
        <Info size={16} aria-hidden="true" />
        <div>
          <strong>作者示例，不保存。</strong>
          本页的金额、比例、勾选和登记都是作者的示例，可以改着试算，刷新就恢复，不会存到这台设备。记录你自己的计划与持仓，请用
          <Link to="/invest/my-plan?view=local">「我的计划」</Link>。
        </div>
      </div>
      {legacy && (
        <section className="plan-note is-yellow plan-legacy-card" aria-labelledby="plan-legacy-title">
          <Info size={16} aria-hidden="true" />
          <div>
            <h2 id="plan-legacy-title" className="plan-legacy-card__title">
              这台设备上还有你以前在本页存下的记录
            </h2>
            <p>本页以前会把填写存在浏览器里，现在不再读取和保存。原记录没有删除，可以复制到「我的计划」。</p>
            {legacy.mappable.length > 0 && <p>还能带过去：{legacy.mappable.join('、')}（复制前会让你逐项核对）。</p>}
            {legacy.unmapped.length > 0 && <p>带不过去：{legacy.unmapped.join('、')}。可以先下载原记录自存。</p>}
            {legacy.mappable.length === 0 && legacy.unmapped.length === 0 && <p>没有待复制的项；原记录仍可随时下载。</p>}
            <div className="plan-legacy-card__actions">
              {legacy.mappable.length > 0 && (
                <Link className="tool-btn" to={MY_PLAN_IMPORT_HREF}>
                  复制到我的计划
                </Link>
              )}
              <button
                type="button"
                className="tool-btn"
                onClick={() => {
                  const now = new Date().toISOString()
                  downloadTextFile(`plan2026-原记录-${now.slice(0, 10)}.json`, legacyExportJson(storage, now), 'application/json')
                }}
              >
                下载原记录
              </button>
              {(legacy.mappable.length > 0 || legacy.unmapped.length > 0) && (
                <button type="button" className="tool-btn" onClick={dismiss}>
                  隐藏复制提示
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
