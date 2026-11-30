// 自由现金流统一口径（纯函数，无依赖）。DCF 预填库（scripts/dcf-prefill.mjs → src/features/dcf/autofill.ts、assessment.ts）
// 与估值工作台派生指标（server/valuation/data/derive.mjs）共用，避免三处各算各的（docs/dcf-methods.md 第 1 节）。
//
// 口径：企业自由现金流 FCFF = 经营现金流 − 资本开支 − 股权激励 + 计入经营活动的已付利息 ×（1 − 税率）
//   - 股权激励是真实成本（用股票代替现金发工资），数据源单列时一律扣除；A 股、港股标准化报表不单列，只能不扣并在说明里提示。
//   - 已付利息归属各准则不同：中国会计准则列筹资活动（经营现金流本来就是付息前，无需调整）；
//     美国会计准则列经营活动（需加回税后利息才是 FCFF）；港股按公司选择，标准化报表单列「已付利息(经营)」时加回。
//   - 折现率用 WACC、再从企业价值扣有息负债，所以现金流必须是付息前的 FCFF，不能混入付息后的口径（否则利息被扣两次）。
// 经营现金流里的利息收入不剔除（各市场都留在经营或投资活动，口径差异小于数据误差），见方法说明。

export const FCF_FORMULA = '经营现金流 − 资本开支 − 股权激励 + 计入经营活动的已付利息 ×（1 − 税率）'
/** 税率算不出时的默认值（中国企业所得税 25%、美国联邦 21% + 州税） */
export const FCF_TAX_DEFAULT = 0.25
/** 利息抵税用的有效税率区间：负税率或异常高税率都夹到这里 */
export const FCF_TAX_RANGE = [0, 0.4]

const finite = v => typeof v === 'number' && Number.isFinite(v)

/** 有效税率：所得税 ÷ 税前利润，夹在 0～40%；税前利润非正或缺失时用默认 25% */
export function shieldTaxRate(tax, pretax) {
  if (!finite(tax) || !finite(pretax) || pretax <= 0) return FCF_TAX_DEFAULT
  return Math.min(FCF_TAX_RANGE[1], Math.max(FCF_TAX_RANGE[0], tax / pretax))
}

/**
 * 一期的 FCFF。经营现金流或资本开支缺失返回 null（缺失不当 0）；股权激励、经营活动已付利息缺失视为数据源未单列，按 0。
 * @param {{ ocf: number|null, capex: number|null, sbc?: number|null, interestInOcf?: number|null, taxRate?: number }} p
 */
export function fcff({ ocf, capex, sbc = null, interestInOcf = null, taxRate = FCF_TAX_DEFAULT }) {
  if (!finite(ocf) || !finite(capex)) return null
  const t = finite(taxRate) ? Math.min(FCF_TAX_RANGE[1], Math.max(FCF_TAX_RANGE[0], taxRate)) : FCF_TAX_DEFAULT
  return ocf - capex - (finite(sbc) ? sbc : 0) + (finite(interestInOcf) ? interestInOcf : 0) * (1 - t)
}

/** 各市场已付利息在现金流量表里的位置（说明文字，页面与方法说明共用） */
export const INTEREST_CLASSIFICATION = {
  cn: '中国会计准则：已付利息列筹资活动，经营现金流是付息前口径，无需调整',
  hk: '港股：标准化现金流量表单列「已付利息(经营)」时加回税后利息；列在融资活动的不调整',
  us: '美国会计准则：已付利息列经营活动，加回税后已付利息（未披露已付利息时用利息支出近似）',
}
