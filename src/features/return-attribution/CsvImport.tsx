import React, { FormEvent, useId, useState } from 'react'
import {
  MAX_CSV_BYTES,
  MAX_IMPORT_ROWS,
  applyCsvImport,
  assertCsvFile,
  downloadTemplateCsv,
  previewCsvEntries,
  type CsvPreviewRow,
} from './csv'
import { kindLabels, type Ledger } from './types'
import './csvImport.css'

export function CsvImport({
  ledger,
  today,
  onSave,
  onCancel,
}: {
  ledger: Ledger
  today: string
  onSave: (next: Ledger) => string | null
  onCancel: () => void
}): JSX.Element {
  const baseId = useId()
  const [preview, setPreview] = useState<CsvPreviewRow[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const onFile = async (file: File | null) => {
    setPreview(null)
    if (error) setError('')
    if (!file) return
    setBusy(true)
    try {
      assertCsvFile(file)
      const text = await file.text()
      setPreview(previewCsvEntries(text))
    } catch (e) {
      setError(e instanceof Error ? e.message : '读取 CSV 失败')
    } finally {
      setBusy(false)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!preview || preview.length === 0) {
      setError('请先选择并预览 CSV')
      return
    }
    setBusy(true)
    try {
      const next = applyCsvImport(ledger, preview, today)
      const msg = onSave(next)
      if (msg) {
        setError(msg)
        return
      }
      setError('')
      setPreview(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="ra-csv" onSubmit={submit} noValidate>
      <header className="ra-csv__head">
        <h2 className="ra-csv__title">CSV 批量导入</h2>
        <p className="ra-csv__lead">
          下载 UTF-8 中文表头模板，按说明填写后导入。此处不识别券商原始对账单，请先整理为模板格式。文件在本机读取。
        </p>
      </header>

      <p className="ra-csv__warn" role="status">
        确认导入后将追加流水、同日按文件顺序排列，并清空全部期末市值与汇率。请导入完成后重新估值，否则总收益可能暂缺。
      </p>

      <div className="ra-csv__toolbar">
        <button
          type="button"
          className="tool-btn ra-csv__template"
          onClick={() => downloadTemplateCsv()}
        >
          下载 CSV 模板
        </button>
        <label className="ra-csv__file" htmlFor={`${baseId}-file`}>
          <span>选择 CSV 文件</span>
          <input
            id={`${baseId}-file`}
            type="file" disabled={busy}
            accept=".csv,text/csv,text/plain"
            onChange={e => {
              void onFile(e.target.files?.[0] ?? null)
              e.target.value = ''
            }}
          />
        </label>
      </div>
      <p className="ra-csv__hint">
        上限 {MAX_CSV_BYTES / 1024}KB、单次最多 {MAX_IMPORT_ROWS} 行。保留原表头，以 # 开头的示例会自动跳过。完全相同的流水会被拦截，多笔相同成交请用备注区分。
      </p>

      {preview && (
        <div className="ra-csv__preview">
          <h3 className="ra-csv__preview-title">预览（{preview.length} 条）— 确认后追加</h3>
          <div className="ra-csv__scroll" tabIndex={0} role="region" aria-label="导入预览">
            <table>
              <thead>
                <tr>
                  {['行', '日期', '类型', '币种', '金额', '汇率', '证券', '份额', '手续费', '税费', '转入金额', '转入汇率', '备注'].map(h => (
                    <th key={h} scope="col">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.map(row => (
                  <tr key={`${row.line}-${row.entry.id}`}>
                    <td>{row.line}</td>
                    <td>{row.entry.date}</td>
                    <td>{kindLabels[row.entry.kind]}</td>
                    <td>{row.entry.currency}</td>
                    <td>{row.entry.amount}</td>
                    <td>{row.entry.rate}</td>
                    <td>{row.entry.symbol ?? '—'}</td>
                    <td>{row.entry.shares ?? '—'}</td>
                    <td>{row.entry.fee}</td>
                    <td>{row.entry.tax}</td>
                    <td>{row.entry.toCurrency ? row.entry.toCurrency + ' ' + row.entry.toAmount : '—'}</td>
                    <td>{row.entry.toRate ?? '—'}</td>
                    <td>{row.entry.note ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {error && <p className="ra-csv__error" role="alert">{error}</p>}

      <div className="ra-csv__actions">
        <button type="submit" className="tool-btn ra-csv__save" disabled={busy || !preview}>
          确认导入
        </button>
        <button type="button" className="tool-btn ra-csv__cancel" onClick={onCancel} disabled={busy}>
          取消
        </button>
      </div>
    </form>
  )
}
