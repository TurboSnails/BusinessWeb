import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ADAS_LEVELS, ADAS_PICKS, ADAS_PICKS_ASOF, ADAS_SUMMARY } from './futureTrendsAdasPicks'
import { AI_LEVELS, AI_PICKS, AI_PICKS_ASOF, AI_PICKS_SUMMARY } from './futureTrendsAiPicks'
import type { AiLevel, AiPick } from './futureTrendsAiPicks'
import {
  NOTE_OVERRIDE_CODES, NOTE_OVERRIDES_ASOF, SECTOR_PICKS, SECTOR_PICKS_ASOF, US_PICKS, US_PICKS_ASOF,
} from './futureTrendsSectorPicks'
import type { SectorPicks } from './futureTrendsSectorPicks'

function find(group: SectorPicks, code: string): { pick: AiPick; level: AiLevel } {
  const pick = group.picks.find(p => p.code === code)
  const level = group.levels.find(l => l.code === code)
  if (!pick || !level) throw new Error(`${group.title} 缺少 ${code}`)
  return { pick, level }
}

/** [代码, 评级, 买入区里必须出现的门槛文字] */
type Expect = [string, string, string]

function check(group: SectorPicks, rows: Expect[]): void {
  for (const [code, tier, zone] of rows) {
    const { pick, level } = find(group, code)
    expect(pick.tier, `${group.title} ${code}`).toBe(tier)
    expect(level.buy, `${group.title} ${code}`).toContain(zone)
    expect(pick.note, `${group.title} ${code}`).toContain('研究笔记')
  }
}

describe('专题研究笔记覆盖层（scripts/future-trends-picks/notes.py）', () => {
  it('创新药十家与石药按 2026-12-06 创新药研究笔记的评级与 2:1 门槛', () => {
    check(SECTOR_PICKS.biotech, [
      ['ONC / 6160.HK / 688235', '高质量不追价', '≤US$267'],
      ['600276 / 1276.HK', '观察', '≤HK$39.6'],
      ['1801.HK', '观察', '≤HK$66.7'],
      ['9926.HK', '事件观察', '≤HK$65'],
      ['6990.HK', '不追价', '≤HK$257'],
      ['LEGN', '条件关注', '≤US$17.2'],
      ['3692.HK', '观察', '≤HK$26'],
      ['2269.HK', '事件观察', '≤HK$25.1'],
      ['HCM / 0013.HK', '观察', '≤US$12.5'],
      ['688506', '事件观察', '不设买入价'],
      ['1093.HK', '观察', '≤HK$6.9'],
    ])
    // 赔率按现价和笔记情景重算：传奇 US$19.28、情景 13.1 / 25.5 / 41 → 约 1.0:1
    expect(find(SECTOR_PICKS.biotech, 'LEGN').pick.ratio).toBe('1.01:1')
    expect(find(SECTOR_PICKS.biotech, '688506').pick.ratio).toBe('不估值')
    // 主价格用笔记所用的上市地
    expect(find(SECTOR_PICKS.biotech, 'ONC / 6160.HK / 688235').pick.price.startsWith('US$')).toBe(true)
    expect(find(SECTOR_PICKS.biotech, '600276 / 1276.HK').pick.price.startsWith('HK$')).toBe(true)
  })

  it('机器人、半导体、海外组的笔记评级保持（含笔记新增的极智嘉、长鑫）', () => {
    check(SECTOR_PICKS.robot, [
      ['300124', '高质量不追价', '≤46.3 元'],
      ['9880.HK', '高风险观察', '≤HK$39.5'],
      ['688836', '回避', '≤140 元'],
      ['002050', '不追价', 'H 股 2050.HK ≤HK$18'],
      ['2590.HK', '条件关注', '≤HK$5.1'],
    ])
    check(SECTOR_PICKS.semi, [
      ['002371', '高质量不追价', '≤367 元'],
      ['688981 / 0981.HK', '条件关注', '≤HK$41.3'],
      ['688347 / 1347.HK', '观察', '≤HK$40'],
      ['688019', '高质量不追价', '≤153 元'],
      ['688825', '不追价', '≤19.9 元'],
    ])
    expect(find(SECTOR_PICKS.semi, '688981 / 0981.HK').pick.ratio).toBe('0.60:1')
    check(US_PICKS.robot, [['6954.T', '观察', '≤¥4,210'], ['SYM', '观察', '≤US$23.6']])
    check(US_PICKS.adas, [['MBLY', '条件关注', '≤US$4.4'], ['TSLA', '不追价', '≤US$150']])
    expect(find(US_PICKS.robot, 'TSLA').pick.tier).toBe('事件观察')
  })

  it('同一公司出现在多个组时评级一致（安集在半导体与新材料）', () => {
    expect(find(SECTOR_PICKS.material, '688019').pick.tier).toBe(find(SECTOR_PICKS.semi, '688019').pick.tier)
  })

  it('新材料组补全研究判断后覆盖扩容名单', () => {
    expect(SECTOR_PICKS.material.picks.length).toBeGreaterThanOrEqual(100)
    expect(SECTOR_PICKS.material.summary.find(s => s.label === '适合买')?.text).toContain('121')
    expect(find(SECTOR_PICKS.material, '603993').pick.moat).toBe('高')
    expect(find(SECTOR_PICKS.material, '000970').pick.tier).toBe('回避追高')
    expect(find(SECTOR_PICKS.material, '600884').pick.tier).toBe('条件关注')
  })

  it('AI 排序的中芯、寒武纪、海光按半导体研究笔记', () => {
    const rows: Expect[] = [
      ['688981 / 0981.HK', '条件关注', 'HK$41.3'],
      ['688256', '高风险观察', '≤498 元'],
      ['688041', '不追价', '≤101 元'],
    ]
    for (const [code, tier, zone] of rows) {
      const pick = AI_PICKS.find(p => p.code === code)
      expect(pick?.tier, code).toBe(tier)
      expect(pick?.note, code).toContain('中国半导体研究笔记')
      expect(AI_LEVELS.find(l => l.code === code)?.buy, code).toContain(zone)
    }
    // AI 排序与赛道排序对中芯的评级一致
    expect(AI_PICKS.find(p => p.code === '688981 / 0981.HK')?.tier).toBe(find(SECTOR_PICKS.semi, '688981 / 0981.HK').pick.tier)
  })

  it('notes.py 里的每个覆盖键都在生成文件里生效', () => {
    const src = readFileSync(resolve('scripts/future-trends-picks/notes.py'), 'utf8')
    const block = src.slice(src.indexOf('NOTE_OVERRIDES = {'), src.indexOf('\nNEW = {'))
    const keys = [...block.matchAll(/^ {4}'([^']+)': dict\(/gm)].map(m => m[1].split('@')[0])
    expect(keys.length).toBeGreaterThan(40)
    for (const code of keys) expect(NOTE_OVERRIDE_CODES, code).toContain(code)
    expect(NOTE_OVERRIDES_ASOF).toBe('2026-12-06')
  })
})

/** 价格后括号里的行情日（MM-DD），如 HK$50.85（12-04）、18.52（12-04；…） */
function priceDates(price: string): string[] {
  return [...price.matchAll(/（(\d{2}-\d{2})[）；]/g)].map(m => m[1])
}

describe('行情日常量与数据一致', () => {
  it('四组排序同一个行情日', () => {
    expect(SECTOR_PICKS_ASOF).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(US_PICKS_ASOF).toBe(SECTOR_PICKS_ASOF)
    expect(AI_PICKS_ASOF).toBe(SECTOR_PICKS_ASOF)
    expect(ADAS_PICKS_ASOF).toBe(SECTOR_PICKS_ASOF)
  })

  it('价格里标的行情日都等于常量，不残留旧快照日期', () => {
    const groups: [string, AiPick[]][] = [
      ...Object.entries(SECTOR_PICKS).map(([k, v]) => [`cn:${k}`, v.picks] as [string, AiPick[]]),
      ...Object.entries(US_PICKS).map(([k, v]) => [`us:${k}`, v.picks] as [string, AiPick[]]),
      ['ai', AI_PICKS], ['adas', ADAS_PICKS],
    ]
    const md = SECTOR_PICKS_ASOF.slice(5)
    let tagged = 0
    for (const [id, picks] of groups) {
      for (const p of picks) {
        expect(p.price, `${id} ${p.name}`).not.toMatch(/10-07|09-30/)
        for (const d of priceDates(p.price)) { expect(d, `${id} ${p.name} ${p.price}`).toBe(md); tagged++ }
        // 笔记覆盖写在说明里的“价格 MM-DD”也必须是同一天
        for (const m of p.note.matchAll(/研究笔记，价格 (\d{2}-\d{2})）/g)) expect(m[1], `${id} ${p.name}`).toBe(md)
      }
    }
    expect(tagged).toBeGreaterThan(200)
  })

  it('智能驾驶库内三情景公司的距买点按新价重算', () => {
    // 亚太股份 12-04 收盘 8.14 元，库内 2:1 价 8.0 元
    expect(ADAS_PICKS.find(p => p.code === '002284')?.price).toBe('8.14')
    expect(ADAS_LEVELS.find(l => l.code === '002284')?.gap).toBe('现价附近')
  })
})

/** 智能驾驶里沿用公司研究库三情景的五家：情景本身仍是库内 09-30 研究口径（库未重估），说明里要写清楚并附程序化对照 */
const LIBRARY_CODES = ['002594 / 1211.HK', '300496', '600699', '603197', '002284']
const isNote = (p: AiPick): boolean => NOTE_OVERRIDE_CODES.includes(p.code)
const STALE = /09-30|旧情景|(?<!\d)H1 营收|单季营收|分位/

describe('AI、智能驾驶排序按前三季度财报与同一程序化模型重建', () => {
  it('程序化建模的公司不残留 09-30 旧情景、H1 增速与区间分位', () => {
    const groups: [string, AiPick[], AiLevel[]][] = [['ai', AI_PICKS, AI_LEVELS], ['adas', ADAS_PICKS, ADAS_LEVELS]]
    for (const [id, picks, levels] of groups) {
      const modelled = picks.filter(p => !isNote(p) && !LIBRARY_CODES.includes(p.code) && p.price !== '未取')
      expect(modelled.length, id).toBeGreaterThan(14)
      for (const p of modelled) {
        const level = levels.find(l => l.code === p.code)
        for (const text of [p.note, p.risk, p.upDown, p.ratio, level?.buy ?? '', level?.trigger ?? '']) {
          expect(text, `${id} ${p.name}`).not.toMatch(STALE)
        }
        // 说明里是本次财报句：A 股为 2026 前三季度，港股、中概为最近一期
        expect(p.note, `${id} ${p.name}`).toMatch(/2026 前三季度|2026H1|2026Q3|截至 2026-09/)
        expect(p.growthRate, `${id} ${p.name}`).toBeDefined()
      }
    }
  })

  it('工业富联、浪潮信息、胜宏科技按新情景重估，不再是旧情景失效或旧情景 7:1', () => {
    const get = (code: string): AiPick => {
      const p = AI_PICKS.find(x => x.code === code)
      if (!p) throw new Error(code)
      return p
    }
    for (const code of ['601138', '000977', '300476']) {
      expect(get(code).ratio, code).toMatch(/^\d+\.\d{2}:1$/)
      expect(get(code).upDown, code).not.toContain('旧')
    }
    expect(get('601138').tier).toBe('条件关注') // 赔率 ≥ 2:1
    expect(Number(get('300476').ratio.split(':')[0])).toBeLessThan(2)
    expect(AI_LEVELS.find(l => l.code === '601138')?.buy).toMatch(/^≤\d/)
  })

  it('库内三情景的五家写明来源与程序化对照', () => {
    for (const code of LIBRARY_CODES) {
      const p = ADAS_PICKS.find(x => x.code === code)
      expect(p?.note, code).toContain('库内三情景')
      expect(p?.note, code).toContain('程序化模型对照')
    }
  })

  it('智能驾驶研究笔记的公司（含新增的 Momenta）按笔记评级与门槛', () => {
    const rows: Expect[] = [
      ['603596', '条件关注', '≤16.8 元'],
      ['HSAI', '条件关注', '≤US$12.3'],
      ['2498.HK', '回避', '≤HK$7'],
      ['9868.HK / XPEV', '观察', '≤US$7'],
      ['6880.HK', '观察', '≤HK$168'],
      ['688326', '回避', '≤38 元'],
      ['PONY', '高风险观察', '≤US$2.8'],
    ]
    for (const [code, tier, zone] of rows) {
      const p = ADAS_PICKS.find(x => x.code === code)
      expect(p?.tier, code).toBe(tier)
      expect(p?.note, code).toContain('智能驾驶研究笔记')
      expect(ADAS_LEVELS.find(l => l.code === code)?.buy, code).toContain(zone)
      expect(NOTE_OVERRIDE_CODES, code).toContain(code)
    }
    expect(ADAS_PICKS.find(p => p.code === '9888.HK / BIDU')?.ratio).toBe('不估值')
    // 速腾的智能驾驶笔记评级只套在智能驾驶组，机器人组仍是程序化结果
    expect(find(SECTOR_PICKS.robot, '2498.HK').pick.tier).not.toBe('回避')
  })

  it('汇总不再引用 09-30 快照或旧情景', () => {
    for (const text of [...Object.values(AI_PICKS_SUMMARY), ...Object.values(ADAS_SUMMARY)]) {
      expect(text).not.toMatch(/旧情景失效|旧情景赔率|09-30 快照|旧情景的公司里/)
    }
    expect(AI_PICKS_SUMMARY.buy).toContain('工业富联')
  })
})

describe('机器人概念股按 2026-12-06 智能机器人研究笔记评为回避', () => {
  it('笔记点名的 8 家都是回避、不估值、不设买入价', () => {
    const codes = ['603728', '003021', '603009', '603667', '300580', '002747', '688585', '002896']
    for (const code of codes) {
      const { pick, level } = find(SECTOR_PICKS.robot, code)
      expect(pick.tier, code).toBe('回避')
      expect(pick.ratio, code).toBe('不估值')
      expect(pick.note, code).toContain('智能机器人研究笔记')
      expect(level.buy, code).toContain('不设买入价')
      expect(NOTE_OVERRIDE_CODES, code).toContain(code)
    }
  })
})

describe('海外 AI 应用组', () => {
  it('生成文件里有 aiapp 组：12 家、四段汇总与页脚', () => {
    const g = US_PICKS.aiapp
    expect(g).toBeDefined()
    expect(g.title).toBe('AI 应用')
    expect(g.picks).toHaveLength(12)
    expect(g.summary.map(s => s.label)).toEqual(['适合买', '有壁垒', '增长空间', '回避'])
    expect(g.footer).toContain(US_PICKS_ASOF)
    expect(find(g, 'GOOGL').pick.ratio).toBe('2.33:1')
    expect(g.summary[0].text).toContain('2.33')
  })
})
