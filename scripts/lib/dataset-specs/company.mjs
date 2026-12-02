// 公司估值覆盖层 company-valuations/{cn,hk,us,adr,ndx}.json 的外壳规则（见 index.mjs）。
// 生产：scripts/rebuild-company-valuations.mjs（公司行情刷新工作流每天跑，Python 生成到临时目录、校验通过后才替换并加外壳）；
// 单独跑 build-company-valuations-*.py 且输出到 public/data 时由 dataset_envelope.write_enveloped 加外壳。
// asOf 用文件自带的 asOf（估值基准日 = 本批 --as-of，每条记录的 asOf 必须与它相同，是估值技能的文件契约，不能改名）；
// 记录里的行情日（records[].price.date）由巡检 checkValuations 另按行情阈值判断，价格与行情快照一致由
// scripts/price-source-of-truth.test.mjs 检查。基准日取纽约日期（工作流 D），所以日历按美股。
import { isoDay, maxIsoDate, mostlyBehind, src } from './common.mjs'

const CURRENCY = { cn: 'CNY', hk: 'HKD', us: 'USD', adr: 'USD', ndx: 'USD' }

function valuationSpec(market) {
  return {
    shape: 'inline', schemaVersion: 1, frequency: 'daily', calendar: 'us', expectedLagDays: 3, currency: CURRENCY[market], indent: 2,
    units: {
      'records[].price.value': '上市地币种（见 records[].price.currency）；本轮保留，机读优先 priceRef',
      'records[].priceRef': '{key, closeDate} → companyMarketSnapshot；无行情时 null',
      'records[].value.low|base|high': '上市地币种（每股）',
      'records[].comparison.low|base|high': 'ratio（估值 / 现价 − 1）',
    },
    derive(body) {
      const records = Array.isArray(body?.records) ? body.records : []
      // 来源：记录里出现过的来源 id（每个 id 取第一次出现的路径）；取数时间记录里只有日期，不填
      const seen = new Map()
      for (const r of records) for (const s of r?.sources ?? []) if (s?.id && !seen.has(s.id)) seen.set(s.id, typeof s.url === 'string' ? s.url : null)
      const priceDates = records.map(r => r?.price?.date ?? null)
      const newest = maxIsoDate(priceDates)
      return {
        asOf: isoDay(body?.asOf),
        source: seen.size ? [...seen].map(([id, url]) => src(id, url)) : [src('company-valuations', null)],
        // 行情日落后于本批最新行情日的记录超过一成（行情没刷到）→ partial；没有价格的记录（停牌等）不算
        status: mostlyBehind(priceDates.filter(Boolean), newest) ? 'partial' : 'complete',
      }
    },
  }
}

export const exact = Object.fromEntries(Object.keys(CURRENCY).map(m => [`company-valuations/${m}.json`, valuationSpec(m)]))
export const patterns = []
