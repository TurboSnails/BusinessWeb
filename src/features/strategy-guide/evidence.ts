import type { Market, RegistryRow, Verdict } from '../research-registry/model'
import { fingerprintRow } from '../research-registry/nature-evidence'

/** 按具体主张列所需的原检验、前推和复核。审计行可作对照依据，无须把它归入「通过类」。 */
export const decisionSources = {
  baseline: [157],
  bear: [78, 86, 157],
  bonds: [93, 157],
  hk: [98, 111, 157],
  cn: [152, 157],
  short: [265, 267, 326, 364, 365],
} as const

// 只检查已人工核对过的主张。日期从原研究目录取得，前缀用于识别同一标签下不同候选的原判。
type Basis = { verdict: Verdict; path: string; headline: string; market?: Market }
const basis: Record<string, Basis> = {
  'L-078': { verdict: '部分成立', market: '美股', path: 'strategy-optimize-r2-2026-11-30/SPEC.md', headline: 'R2「历史未证伪」、R1「不通过」' },
  'L-086': { verdict: '进行中', market: '美股', path: 'refill-shadow-2026-11-30/SPEC.md', headline: '前推中：管理期货部分' },
  'L-093': { verdict: '部分成立', market: 'A股', path: 'cbond-double-low-2026-11-30/SPEC.md', headline: 'C1、C2 都「部分成立（历史）」，未过 R1' },
  'L-093#2': { verdict: '进行中', market: 'A股', path: 'cbond-forward-2026-11-30/SPEC.md', headline: '前推中。满 36 个月判定一次' },
  'L-098': { verdict: '通过类', market: '港股', path: 'hk-dividend-2026-11-30/RESULTS.md', headline: 'C1、C2 都「历史未证伪」' },
  'L-111': { verdict: '未能归类', path: 'hk-dividend-etf-cn-2026-11-30/SPEC.md', headline: '审计 / 描述' },
  'L-152': { verdict: '未能归类', market: 'A股', path: 'lowvol-broad-2026-12-16/RESULTS.md', headline: '探索，不判定' },
  'L-157': { verdict: '未能归类', market: '跨市场', path: 'full-rebacktest-2026-12-22/RESULTS.md', headline: '旧数字大多能复现。更正' },
  'L-265': { verdict: '未能归类', path: 'short-term-repo-clock-2026-12-26/RESULTS.md', headline: '6/8 达执行观察线' },
  'L-267': { verdict: '线索', path: 'short-term-cny-spread-2026-12-26/RESULTS.md', headline: '1/1 进入观察。11 次' },
  'L-326': { verdict: '未能归类', path: 'short-term-cny-quotes-2026-12-28/RESULTS.md', headline: '十年晚十五分钟' },
  'L-364': { verdict: '线索', path: 'short-term-qdii-gap-2026-12-28/RESULTS.md', headline: '3/4 观察' },
  'L-365': { verdict: '不通过', path: 'short-term-qdii-transfer-2026-12-28/RESULTS.md', headline: '0/4 观察' },
}

// 同时核对摘要以外的完整登记与本条短线明细。仅在重读原判后更新对应记录。
const reviewedRows: Record<string, string> = {
  'L-003': '371-3d1by3',
  'L-004': '167-gh4z9i',
  'L-007': '146-zzlxw',
  'L-010': '148-vv2pta',
  'L-012': '143-11629rt',
  'L-014': '140-1mkg20f',
  'L-015': '171-1v3wspg',
  'L-019': '151-fdjefc',
  'L-020': '140-10n4gho',
  'L-026': '303-1g95xmg',
  'L-028': '334-99wvcs',
  'L-029': '319-p7b928',
  'L-037': '369-1lzwle0',
  'L-038': '439-a79a2k',
  'L-039': '427-cjahkl',
  'L-040': '381-mrf6zk',
  'L-042': '401-6aptq3',
  'L-043': '433-u7cttq',
  'L-044': '196-q8dcn0',
  'L-045': '371-18ddsdn',
  'L-046': '154-vsplg0',
  'L-047': '388-8cbot4',
  'L-053': '968-1rh4wn5',
  'L-055': '509-1iqxad',
  'L-056': '702-pp6m91',
  'L-057': '570-1tafjed',
  'L-062': '523-7zzgfc',
  'L-064': '573-19vqgjg',
  'L-066': '348-c3v9qg',
  'L-067': '557-3roxz9',
  'L-068': '548-1d40bwa',
  'L-069': '419-3xuvus',
  'L-074': '722-g5z0wa',
  'L-077': '566-hja721',
  'L-078': '988-o339kz',
  'L-079': '755-6d6rk8',
  'L-081': '867-vtraxq',
  'L-083': '704-19lanlv',
  'L-086': '603-1fbgvkj',
  'L-087': '376-chvv6s',
  'L-092': '767-1kk1eaf',
  'L-093': '786-18q8f59',
  'L-093#2': '629-4uw9ib',
  'L-094': '768-1ix96a5',
  'L-095': '664-d3kiym',
  'L-096': '1028-pn6jh3',
  'L-098': '946-1fogedr',
  'L-099': '939-5y2x7d',
  'L-100': '1244-7uyk8g',
  'L-101': '1059-8h3ug',
  'L-102': '1333-1838vi2',
  'L-103': '983-av8iem',
  'L-104': '1038-1q90jmj',
  'L-105': '1227-14wqk6b',
  'L-106': '1540-15yvl4a',
  'L-107': '753-k3ww7q',
  'L-108': '969-1y8q2w6',
  'L-109': '618-1synzvb',
  'L-110': '585-7puh23',
  'L-111': '494-dschdf',
  'L-112': '838-3yu1wf',
  'L-113': '561-1mulnmf',
  'L-117': '1475-1whuhto',
  'L-123': '729-vgakto',
  'L-125': '1099-1x8ogfo',
  'L-128': '538-198udkx',
  'L-132': '1094-q07ebq',
  'L-133': '1100-1oxhbpq',
  'L-138': '663-1w75kh1',
  'L-139': '925-1kpdksb',
  'L-140': '776-1mxbecc',
  'L-141': '770-1moyt6n',
  'L-142': '624-1vy199a',
  'L-146': '548-1vtpkj1',
  'L-147': '571-1jtvt9',
  'L-149': '507-bec19t',
  'L-151': '304-am57cd',
  'L-152': '614-1p6h751',
  'L-153': '217-1gwfsp3',
  'L-154': '243-mj9ri4',
  'L-155': '243-1ldx4s8',
  'L-156': '222-1m81pu5',
  'L-157': '370-lm1c9q',
  'L-158': '423-5ocmki',
  'L-159': '568-hz2s6y',
  'L-180': '341-1gnsc60',
  'L-249': '346-1m7s4vy',
  'L-265': '389-1mowzuj',
  'L-267': '378-7cupol',
  'L-279': '339-15lvq12',
  'L-326': '324-11gazkd',
  'L-354': '386-773w8u',
  'L-364': '342-1qowmk1',
  'L-365': '339-pmvhs2',
  'L-396': '325-11kldd8',
  'L-412': '358-1q5a1iz',
  'L-413': '284-18ljw3w',
  'L-415': '344-gwxzn5',
}

export function matchesReviewedRow(row: RegistryRow) {
  return row.id === row.key.split('#')[0] && !row.warnings?.length && reviewedRows[row.key] === fingerprintRow(row)
}

export const idOf = (n: number) => 'L-' + String(n).padStart(3, '0')
export const requiredKeys = (n: number) => n === 93 ? ['L-093', 'L-093#2'] : [idOf(n)]

/** 同一策略的目录卡和目标卡共享复核依据。复核只建立关联，不重复收录登记。 */
export function familySources(ids: number[]) {
  const linked = [decisionSources.bear, decisionSources.bonds, decisionSources.hk, decisionSources.cn]
    .find(([primary]) => ids.includes(primary))
  return [...new Set([...ids, ...(linked ?? [])])]
}

export function evidenceIssues(rows: readonly RegistryRow[], ids: readonly number[]): string[] {
  const problems: string[] = []
  for (const n of ids) {
    const id = idOf(n)
    const required = requiredKeys(n)
    const related = rows.filter(r => r.id === id)
    const keys = new Set(related.map(r => r.key))
    if (related.length !== keys.size || [...keys].some(key => !required.includes(key))) problems.push(id + ' 编号异常重复')
    for (const key of required) {
      const r = related.find(row => row.key === key)
      if (!r) { problems.push('缺少登记 ' + key); continue }
      if (r.warnings?.length) { problems.push(key + ' 有登记警告'); continue }
      const rule = basis[key]
      const date = rule?.path.match(/\d{4}-\d{2}-\d{2}/)?.[0]
      if (rule && (r.date !== date || (rule.market && r.market !== rule.market) || !r.links.some(l => l.path === 'docs/research/' + rule.path))) {
        problems.push(key + ' 与复核时的研究来源不一致')
      } else if (rule && (r.verdict !== rule.verdict || !r.conclusion.startsWith(rule.headline))) {
        problems.push(key + ' 登记结论与原检验标记不一致')
      } else if ((rule || reviewedRows[key]) && !matchesReviewedRow(r)) {
        problems.push(key + ' 完整登记或明细与复核时不一致')
      }
    }
  }
  return problems
}

/** 用于当前配置和排名。尚未逐项核实的登记可以检索，但不能支撑当前建议。 */
export function reviewedIssue(rows: readonly RegistryRow[], sources: readonly number[]): string | null {
  const ids = [...new Set(sources)]
  const issue = evidenceIssues(rows, ids)[0]
  if (issue) return issue
  const unreviewed = ids.flatMap(requiredKeys)
    .find(key => !rows.some(row => row.key === key && matchesReviewedRow(row)))
  return unreviewed ? unreviewed + ' 完整登记尚未核对' : null
}
