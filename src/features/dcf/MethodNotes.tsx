// DCF 页「估值口径」说明：与 docs/dcf-methods.md 同步的精简版，规则数字直接取自代码常量，避免文字与实现脱节。
import { AUTO_RULES, perpetualFor, type PrefillLibrary } from "./autofill.ts";
import { ASSESSMENT_RULES } from "./assessment.ts";
import { FCF_FORMULA, INTEREST_CLASSIFICATION } from "../../../scripts/lib/fcf.mjs";

export function MethodNotes({ riskFree }: { riskFree: PrefillLibrary["riskFree"] | null }): JSX.Element {
  const cn = riskFree?.cn.value, us = riskFree?.us.value;
  return (
    <details className="dcf-card dcf-methods">
      <summary><strong>估值口径</strong><span className="dcf-muted"> · 合理价按什么规则算的（一键估算与列表里的自动 DCF 用同一套规则）</span></summary>
      <ol className="dcf-notes">
        <li><strong>自由现金流（三处统一）</strong>：FCFF = {FCF_FORMULA}。DCF 预填、估值工作台派生指标、列表摘要都用这一个定义。
          <ul>
            <li>{INTEREST_CLASSIFICATION.cn}</li>
            <li>{INTEREST_CLASSIFICATION.hk}</li>
            <li>{INTEREST_CLASSIFICATION.us}</li>
            <li>集团财务公司（A 股，如贵州茅台）：替集团收存款、放贷款的进出会记在经营现金流里，不是做生意挣的钱，已减掉；对应的存款算负债，放出去的钱算投资。</li>
            <li>股权激励：美股按 SEC 披露扣除；A 股、港股标准化报表不单列，未扣（页面会提示，科技公司偏高）。</li>
          </ul>
        </li>
        <li><strong>期间</strong>：起始现金流取近 {AUTO_RULES.fcfYears} 期平均；有比年报更新且现金流齐全的季报、中报时，滚动 12 个月（TTM = 最近财年 + 本年累计 − 去年同期累计）<strong>取代最近财年</strong>，再与此前两个财年取平均，不与最近财年重复加权。现金、负债、少数股东权益取最新一期资产负债表。美股外国发行人（20-F）没有季报 XBRL，只用年报。</li>
        <li><strong>折现率与永续增长按现金流币种</strong>：人民币现金流（A 股、港股中资、中概 ADR）用中国 10 年期国债{cn != null ? `（${cn.toFixed(2)}%）` : ""}，港元、美元用美国 10 年期国债{us != null ? `（${us.toFixed(2)}%）` : ""}。永续增长不高于该币种无风险利率，向下取到 0.5%、上限 {AUTO_RULES.perpetualCap}%{cn != null && us != null ? `：人民币 ${perpetualFor(cn)}%、美元/港元 ${perpetualFor(us)}%` : ""}。股权风险溢价 A 股 {AUTO_RULES.erp.cn}%、港股 {AUTO_RULES.erp.hk}%、美股 {AUTO_RULES.erp.us}%（中概 ADR 按 A 股）；WACC 夹在 A 股 {AUTO_RULES.wacc.cn.join("～")}%、港股 {AUTO_RULES.wacc.hk.join("～")}%、美股 {AUTO_RULES.wacc.us.join("～")}%。</li>
        <li><strong>A+H 公司</strong>：H 股统一用 A 股的财务数据、总股本、β 与折现率，H 股合理价 = A 股合理价 × 人民币兑港元汇率；两地价差是资金面差异，不改变内在价值。汇率暂取预填库当日汇率（统一汇率表上线后切换）。</li>
        <li><strong>存托凭证</strong>：股数按证券主数据的 ADS 比例折成 ADS 当量（拼多多 1 ADS = 4 股普通股）；比例未知时不预填股数、不给自动估值。</li>
        <li><strong>缺失与异常</strong>：有息负债缺失，或负债为 0 但仍有利息支出时，保留空值并标「数据不全」，不按 0 继续出价。股权价值不为正时同样不发布合理价。基准合理价超过现价 {ASSESSMENT_RULES.outlierMultiple} 倍时标为「合理价异常，需人工核对」，不参与筛选与提醒；低于现价 1/3 时仅把可信度降至最多中。</li>
        <li><strong>金融企业</strong>：银行、保险、券商（美股按 SIC 60–63 行业）不套 DCF，改用 PB-ROE：合理价 = 每股普通股净资产 ×（ROE − g）÷（股权成本 − g），ROE 取近 3 年平均；股权成本使用独立 10% 下限，不套用 WACC 的 8% 下限，永续增长同上；股息贴现作对照。列表里显示为「PB-ROE」，不当成 DCF 买点。</li>
      </ol>
    </details>
  );
}
