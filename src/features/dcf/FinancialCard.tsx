// 金融企业估值卡片：PB-ROE 为主、股息贴现作对照（4.6）。DCF 页选中银行、保险、券商时代替三情景结论显示。
import { CREDIBILITY_LABEL } from "./assessment.ts";
import type { FinancialValuation } from "./financialModel.ts";
import { formatPrice } from "./units.ts";
import type { Currency } from "./types.ts";

export function FinancialCard({ v, currency, price }: { v: FinancialValuation; currency: Currency; price: number }): JSX.Element {
  return (
    <div className={`dcf-verdict-card is-${v.tone}`}>
      <p className="dcf-verdict-card__lead">{v.verdict}</p>
      <div className="dcf-scenarios">
        <div className="dcf-scenario is-base">
          <small>PB-ROE 合理价</small>
          <strong>{formatPrice(v.fair, currency)}</strong>
          <small>合理市净率 {v.justifiedPb != null ? `${v.justifiedPb.toFixed(2)} 倍` : "—"}</small>
        </div>
        <div className="dcf-scenario is-buy">
          <small>买入参考价</small>
          <strong>{formatPrice(v.buyBelow, currency)}</strong>
          <small>{v.credibility ? `可信度${CREDIBILITY_LABEL[v.credibility]}` : "—"}</small>
        </div>
        <div className="dcf-scenario">
          <small>股息贴现（对照）</small>
          <strong>{formatPrice(v.ddm?.fair ?? null, currency)}</strong>
          <small>{v.ddm ? `每股股息 ${formatPrice(v.ddm.dps, currency)}` : "未取到每股股息"}</small>
        </div>
        <div className="dcf-scenario">
          <small>现价</small>
          <strong>{formatPrice(price, currency)}</strong>
          <small>市净率 {v.currentPb != null ? `${v.currentPb.toFixed(2)} 倍` : "—"}{v.impliedCoe != null ? ` · 隐含股权成本 ${(v.impliedCoe * 100).toFixed(1)}%` : ""}</small>
        </div>
      </div>
      <div className="dcf-verdict-card__block">
        <h3>模型输入</h3>
        <ul className="dcf-notes">
          {v.inputs.map((row) => <li key={row.label}><strong>{row.label}</strong>：{row.value}</li>)}
        </ul>
        <p className="dcf-muted">{v.reason}。股息贴现 = 每股股息 ×(1 + g) ÷ (股权成本 − g)，只作对照；分红率随监管与资本充足率变化，不单独作为结论。</p>
        {v.credibilityReasons.length > 0 && <p className="dcf-muted">可信度依据：{v.credibilityReasons.join("；")}</p>}
      </div>
    </div>
  );
}
