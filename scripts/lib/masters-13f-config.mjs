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
