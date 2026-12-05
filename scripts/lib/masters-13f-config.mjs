export const MASTERS_13F = [
  { slug: 'buffett', name: '沃伦·巴菲特', group: 'value', filer: '伯克希尔·哈撒韦', cik: '1067983' },
  { slug: 'duan-yongping', name: '段永平', group: 'value', filer: 'H&H International Investment', cik: '1759760' },
  { slug: 'li-lu', name: '李录', group: 'value', filer: '喜马拉雅资本', cik: '1709323' },
  { slug: 'ackman', name: '比尔·阿克曼', group: 'value', filer: '潘兴广场资本', cik: '1336528' },
  { slug: 'akre', name: '查克·阿克雷', group: 'value', filer: 'Akre Capital Management', cik: '1112520' },
  { slug: 'terry-smith', name: '特里·史密斯', group: 'value', filer: 'Fundsmith', cik: '1569205' },
  { slug: 'druckenmiller', name: '斯坦利·德鲁肯米勒', group: 'macro', filer: 'Duquesne Family Office', cik: '1536411' },
  // 以下五家机构及其 13F-HR 记录于 2026-12-05 在 SEC EDGAR 核定。
  { slug: 'dalio', name: '瑞·达利欧', group: 'macro', filer: 'Bridgewater Associates', cik: '1350694' },
  { slug: 'marks', name: '霍华德·马克斯', group: 'macro', filer: 'Oaktree Capital Management', cik: '949509' },
  { slug: 'tudor-jones', name: '保罗·都铎·琼斯', group: 'macro', filer: 'Tudor Investment', cik: '923093' },
  { slug: 'soros', name: '乔治·索罗斯', group: 'macro', filer: 'Soros Fund Management', cik: '1029160' },
  { slug: 'grantham', name: '杰里米·格兰瑟姆', group: 'macro', filer: 'Grantham, Mayo, Van Otterloo & Co. (GMO)', cik: '1352662' },
]

export const DECEASED = [
  { slug: 'templeton', name: '约翰·邓普顿爵士', reason: '已去世，没有 13F' },
  { slug: 'zweig', name: '马丁·茨威格', reason: '已去世，没有 13F' },
  { slug: 'kostolany', name: '安德烈·科斯托拉尼', reason: '已去世，没有 13F' },
]

// The reporting-manager numbers are verified against EDGAR Form 13F notices.
// Hartree's 2026Q3 filing identifies a different Oaktree entity (CIK 1790787).
export const NOTICE_REPORTERS = {
  ackman: {
    fileNumber: '028-11694',
    reporters: [{ cik: '2026053', fileNumber: '028-25746', name: 'Pershing Square Inc.' }],
    note: '潘兴广场资本自 2026 年第二季度起提交 13F-NT，由 Pershing Square Inc. 披露。此处只计入明确归于潘兴广场资本的持仓。',
  },
  marks: {
    fileNumber: '028-05050',
    reporters: [
      { cik: '1001085', fileNumber: '028-14349', name: 'Brookfield' },
      { cik: '1692234', fileNumber: '028-17598', name: 'Russell Investments' },
    ],
    note: 'Oaktree 第三季度提交 13F-NT。此处合并 Brookfield 与 Russell Investments 明确归于 Oaktree Capital Management 的持仓。Hartree 的公开申报列的是另一家 Oaktree 机构。',
  },
}

// Verified against same-quarter SEC information tables for the same CUSIP.
// Each comment gives the benchmark accession and an example implied share price
// (raw here → USD in the benchmark); at least two CUSIPs agreed per exception.
export const THOUSAND_DOLLAR_ACCESSIONS = new Set([
  // Duquesne Family Office
  '0001536411-26-000011', // 0001350694-26-000004, NTRA 0.41331 → 413.31
  '0001536411-26-000006', // 0001350694-26-000003, SNDK 2.273725 → 2,273.7287
  '0001536411-26-000004', // 0001350694-26-000002, MELI 1.72885 → 1,729.02
  '0001536411-26-000002', // 0001350694-26-000001, MELI 2.014253 → 2,014.26
  '0001536411-25-000017', // 0001172661-25-004777, MELI 2.336933 → 2,336.94
  '0001536411-25-000011', // 0001172661-25-003151, MELI 2.613625 → 2,613.6298
  '0001536411-25-000008', // 0001172661-25-001828, MELI 1.950861 → 1,950.8702
  '0001536411-25-000006', // 0001172661-25-000823, MELI 1.700437 → 1,700.4403
  '0001536411-24-000009', // 0001172661-24-004671, MELI 2.051964 → 2,051.9603
  '0001536411-24-000007', // 0001172661-24-003581, MELI 1.643411 → 1,643.40
  '0001536411-24-000005', // 0001172661-24-002257, NVDA 0.90356 → 903.56
  '0001536411-24-000002', // 0001172661-24-001126, ADBE 0.596614 → 596.6001
  '0001536411-23-000008', // 0001172661-23-003769, AVGO 0.830587 → 830.58
  '0001536411-23-000006', // 0001172661-23-002943, LLY 0.46898 → 468.98
  '0001536411-23-000005', // 0001172661-23-002051, HUBS 0.428768 → 428.7503
  // Himalaya Capital Management
  '0001709323-24-000004', // 0001172661-24-002257, AAPL 0.17148 → 171.48
  '0001709323-24-000001', // 0001172661-24-001126, BRK.B 0.35666 → 356.6597
  '0001709323-23-000006', // 0001172661-23-003769, BRK.B 0.350299 → 350.30
  '0001709323-23-000005', // 0001172661-23-002943, BRK.B 0.341 → 341.00
  '0001709323-23-000004', // 0001172661-23-002051, BRK.B 0.30877 → 308.77
  '0001709323-23-000001', // 0001172661-23-000737, BRK.B 0.3089 → 308.90
  // Tudor Investment
  '0000950123-23-005121', // 0001172661-23-002051, ABT 0.101262 → 101.26
  '0000950123-23-002502', // 0001172661-23-000737, AES 0.028754 → 28.76
])
