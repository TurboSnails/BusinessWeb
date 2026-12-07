import type { MemoryData } from '../../us-data-center/feeds'

const hist = (points: [string, number][]): [string, number][] => points

export const memoryFixture: MemoryData = {
  fetchedAt: '2026-12-04T19:44:28.345Z',
  source: 'DRAMeXchange（TrendForce 集邦咨询）首页公开现货价',
  sourceUrl: 'https://www.dramexchange.com/',
  unit: 'USD',
  groups: [
    { id: 'dram', label: 'DRAM 颗粒现货', note: '日更', cadence: 'daily', date: '2026-12-07', time: '14:30', rangeLabel: '高 / 低' },
    { id: 'module', label: 'DRAM 内存条现货', note: '周更', cadence: 'weekly', date: '2026-11-23', time: null, rangeLabel: '高 / 低' },
    { id: 'wafer', label: 'NAND 晶圆现货', note: '周更', cadence: 'weekly', date: '2026-11-23', time: null, rangeLabel: '高 / 低' },
    { id: 'gddr', label: 'GDDR 显存现货', note: '周更', cadence: 'weekly', date: '2026-11-23', time: null, rangeLabel: '高 / 低' },
  ],
  items: [
    {
      id: 'module:ddr5-rdimm-32gb-4800-5600', group: 'module', name: 'DDR5 RDIMM 32GB 4800/5600',
      latest: { date: '2026-11-23', avg: 1645, high: 1700, low: 1600, change: 5.2 },
      history: hist([['2025-12-22', 447.5], ['2026-01-26', 520], ['2026-06-01', 900], ['2026-10-20', 1400], ['2026-11-16', 1550], ['2026-11-23', 1645]]),
    },
    {
      id: 'dram:ddr5-16gb-2gx8-4800-5600', group: 'dram', name: 'DDR5 16Gb (2Gx8) 4800/5600',
      latest: { date: '2026-12-04', avg: 57.833, high: 60, low: 55, change: 1.1 },
      history: hist([['2026-01-02', 29.803], ['2026-01-09', 31], ['2026-06-01', 40], ['2026-11-04', 50], ['2026-12-04', 57.833]]),
    },
    {
      id: 'dram:ddr4-16gb-2gx8-3200', group: 'dram', name: 'DDR4 16Gb (2Gx8)3200',
      latest: { date: '2026-12-04', avg: 73.5, high: 75, low: 72, change: 0.4 },
      history: hist([['2026-01-02', 65.561], ['2026-01-09', 66], ['2026-06-01', 68], ['2026-11-04', 72], ['2026-12-04', 73.5]]),
    },
    {
      id: 'wafer:512gb-tlc', group: 'wafer', name: '512Gb TLC',
      latest: { date: '2026-11-23', avg: 13.786, high: 14, low: 13, change: 2 },
      history: hist([['2025-12-22', 8], ['2026-06-01', 10], ['2026-11-23', 13.786]]),
    },
    {
      id: 'gddr:gddr6-8gb', group: 'gddr', name: 'GDDR6 8Gb',
      latest: { date: '2026-11-23', avg: 12.562, high: 13, low: 12, change: -1 },
      history: hist([['2025-12-22', 11], ['2026-06-01', 12], ['2026-11-23', 12.562]]),
    },
  ],
}

/** 只有英雄品、没有对照颗粒时的样本 */
export const heroOnlyFixture: MemoryData = {
  ...memoryFixture,
  items: [memoryFixture.items[0]],
}

/** 历史不足两点：解读不应胡说 */
export const thinHistoryFixture: MemoryData = {
  ...memoryFixture,
  items: memoryFixture.items.map(item => ({
    ...item,
    history: [item.history.at(-1)!] as [string, number][],
  })),
}
