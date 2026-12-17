import threeReturns from '../../../data-raw/strategy-health/three.json'
import cn from '../../../docs/research/factorlab-confirm-2026Q4/forward.json'
import hk from '../../../docs/research/factorlab-confirm-2026Q4/forward-hk.json'
import { arr, obj } from '../strategy-lab/monitor/shadowChecks'
import type { Inputs } from './health'
import type { MonitorRecord } from '../strategy-lab/monitor/records'
import { empty, type Forward } from './forward'
import { allocations } from './allocations'
import { rotations } from './rotations'
import { factorPairs } from './factorPairs'
import { erpPair } from './erpPair'
import { etfPath, silverPath } from './observations'
import { dailyUS, monthlyUS } from './usPaths'
import { three } from './three'

export function additional(record:MonitorRecord, loaded:Inputs,today:string):Forward {
  const key=record.sources[0]
  const raw=loaded[key]?.data
  switch(record.id) {
    case 'factorlab-cn': return factorPairs(record.id,cn,today)
    case 'factorlab-hk': return factorPairs(record.id,hk,today)
    case 'factorlab-us': return empty('restricted','美股因子候选','待登记','计划 2027 年 1 月预注册，候选与基准尚未冻结。')
    case 'crypto-l039': return empty('restricted','BTC 200 日均线择时','同波动固定仓位，每月调回','预定 2029-12-01 揭盲，之前仅展示留档完整度与信号。','','daily')
  }
  switch(key) {
    case 'erp': return erpPair(loaded.erp?.text,loaded.limitdown?.data,today)
    case 'etf': return etfPath(raw,loaded.etfArchive,today)
    case 'gsrSilver': return silverPath(raw,today)
    case 'defensive': case 'sector': case 'style': return rotations(key,raw,today)
    case 'threeMarket': {
      const book=allocations(key,raw,today)
      if (book.mode==='invalid') return book
      const path=three(threeReturns,today)
      const targets=arr(obj(raw)?.returns)
      for (const item of arr(threeReturns.months)) {
        const month=obj(item)
        const matches=targets.filter(t=>obj(t)?.month===month?.t)
        const weights=obj(obj(matches[0])?.weights)
        if (!weights || matches.length!==1 || ['us','a','h','cash'].some(k=>weights[k]!==obj(month?.w)?.[k]))
          return empty('invalid',path.basis,path.benchmark,'结算所用权重与原始冻结仓位不符')
      }
      return path
    }
    case 'turbMf': case 'l077k2': return allocations(key,raw,today)
    case 'vt3': return dailyUS(key,loaded,today)
    case 'macro': case 'late': case 'refill': {
      const settled=monthlyUS(key,loaded,today)
      return settled.mode==='waiting' ? dailyUS(key,loaded,today) : settled
    }
    default: return empty('restricted',record.name,'待登记','尚无可核对的前推规则')
  }
}
