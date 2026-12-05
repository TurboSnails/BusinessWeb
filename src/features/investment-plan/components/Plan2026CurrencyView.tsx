import React from 'react'
import { BUCKET_LABELS, type ExposureBucket, calculateCurrencyExposure } from '../../plan/currencyExposure'
import { fmtPct, num } from '../planFormat'
import { Note } from './planUi'
import { type Holding } from '../plan2026Data'

export const CurrencyView: React.FC<{ rows: Holding[]; useAmount: boolean }> = ({ rows, useAmount }) => {
  const exp = calculateCurrencyExposure(rows.map(r => ({ name: r.name, weight: useAmount ? num(r.amount) || 0 : num(r.target) || 0 })))
  if (!exp.shares) return null
  const shares = exp.shares
  return (
    <div className="plan-mt-lg">
      <div className="plan-subhead">币种敞口：资产的价格由哪种货币决定</div>
      <div className="ui-cluster">
        {(Object.keys(BUCKET_LABELS) as ExposureBucket[]).filter(k => shares[k] > 0).map(k => (
          <div key={k} className="plan-mini">
            <div className="plan-xs plan-muted">{BUCKET_LABELS[k]}</div>
            <div className="plan-mini__value">{fmtPct(shares[k] * 100, 0)}</div>
          </div>
        ))}
      </div>
      <div className="plan-mt">
        <Note tone={(exp.foreignShare ?? 0) >= 0.5 ? 'yellow' : 'gray'}>
          非人民币定价的资产合计约 {fmtPct((exp.foreignShare ?? 0) * 100, 0)}。人民币升值时，这一块折算回人民币的收益会被吃掉一部分，贬值时则相反；它和资产自身涨跌是两回事，复盘时要分开看。港币与美元挂钩，所以恒生科技的汇率风险按美元看；黄金ETF虽用人民币交易，金价以美元定价，同样带美元敞口。上面的历史数据均未计汇率。
        </Note>
      </div>
    </div>
  )
}
