// 额外观察与冻结的两套计票序列分开。只发布各项计算结果，不打包工作簿或历史序列。
import './fred-user-agent.mjs'
import { isCalendarDate } from './dataset-envelope.mjs'
import { parseShares, parseGrowth } from './stress-ishares.mjs'
import { parseEcbCsv, parseBundesbankCsv, parseFredCsv } from './stress-signal.mjs'

const cashKey = 'D.U2.Z0Z.4F.EC.SS_MMN.CON'
const bbkKey = sector => 'D.I.UMR.RD.EUR.' + sector + '.B.A.A.R.A.A._Z._Z.A'
const bbk = sector => 'https://api.statistiken.bundesbank.de/rest/download/BBSIS/' + bbkKey(sector) + '?format=csv&lang=en'
function fund(id, us = false) {
  const market = us ? 'blk-one01' : 'uk-retail01'
  const lang = us ? 'us-ishares&locale=en_US' : 'ishares-uk&locale=en_GB'
  return 'https://www.blackrock.com/varnish-api/' + market +
    '-product-data/product-data/api/v1/get-fund-document?appType=PRODUCT_PAGE&appSubType=ISHARES&targetSite=' +
    lang + '&portfolioId=' + id + '&component=fundDownload' + (us ? '' : 'V2') + '&userType=individual'
}
export const evidenceUrls = {
  eem: fund(239637,true), hyg: fund(239565,true),
  ieac: fund(251726), ihyg: fund(251843), ibgx: fund(251736),
  corp: bbk('X2000'), pub: bbk('S13'),
  cash: 'https://data-api.ecb.europa.eu/service/data/CISS/' + cashKey + '?format=csvdata',
  swap: 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=SWPT',
}

export function parseEvidence(id, raw) {
  if (id === 'eem' || id === 'hyg') return parseShares(raw,id.toUpperCase())
  if (['ieac','ihyg','ibgx'].includes(id)) return parseGrowth(raw,id.toUpperCase())
  const lines = raw.trim().split(/\r?\n/)
  if (id === 'swap' && lines[0] === 'observation_date,SWPT') return parseFredCsv(raw)
  if (id === 'cash' && lines[0].startsWith('KEY,') &&
      lines.slice(1).every(line => line.startsWith('CISS.' + cashKey + ','))) return parseEcbCsv(raw)
  if ((id === 'corp' || id === 'pub') && lines[0].split(',')[1] === 'BBSIS.' + bbkKey(id === 'corp' ? 'X2000' : 'S13') &&
      lines.includes('BBK_UNIT_ENG,percent,')) return parseBundesbankCsv(raw)
  throw new Error('序列代码或单位不符')
}

// 分源限时、限制工作簿并发，任何单项失败都不能阻断原信号。
export async function collectEvidence(read) {
  const pending = Object.keys(evidenceUrls)
  const series = {}
  async function next() {
    while (pending.length) {
      const id = pending.shift()
      try {
        const data = parseEvidence(id,await read(id,evidenceUrls[id]))
        if (!data.d.length) throw new Error('无观测')
        series[id] = data
      } catch (error) {
        console.warn('压力补充数据 ' + id + ' 不可用，' + error.message)
      }
    }
  }
  await Promise.all([next(),next(),next()])
  return series
}

const dependencies = {
  eem:['eem'], hyg:['hyg'], ieac:['ieac','ibgx'], ihyg:['ihyg','ibgx'],
  de:['corp','pub'], cash:['cash'], swap:['swap'],
}

function observation(id,series,asOf) {
  const [a,b] = dependencies[id]
  if (!series[a] || (b && !series[b])) return null
  const first = series[a]
  const second = b ? new Map(series[b].d.map((d,i)=>[d,series[b].v[i]])) : null
  const window = ['de','cash','swap'].includes(id) ? 1 : 21
  const matched = []
  for (let i=first.d.length-1; i>=0 && matched.length<window; i--) {
    const d=first.d[i]
    if (d>asOf || (second && !second.has(d))) continue
    const x = first.v[i], y = second?.get(d)
    if (!isCalendarDate(d) || !Number.isFinite(x) || (b && !Number.isFinite(y)) ||
        (window > 1 && (x <= 0 || (b && y <= 0)))) return null
    matched.push({d, x, y})
  }
  if (matched.length !== window) return null
  const end = matched[0]
  let start = null
  let value = end.x
  if (id === 'de') value = (end.x-end.y)*100
  if (window > 1) {
    // 只用同期端点。过长的缺口、拆并份额等跳变宁缺毋滥。
    for (let i=1;i<window;i++) {
      const cur=matched[i-1], prev=matched[i]
      if (cur.d <= prev.d || Date.parse(cur.d)-Date.parse(prev.d)>7*86400000 ||
          (!b && Math.abs(cur.x/prev.x-1)>=0.4)) return null
    }
    const base = matched.at(-1)
    start = base.d
    if (Date.parse(end.d)-Date.parse(start)>40*86400000) return null
    value = 100 * (end.x/base.x - (b ? end.y/base.y : 1))
  }
  if (!Number.isFinite(value)) return null
  return {id, date:end.d, start, value:Number(value.toFixed(6)), carried:false}
}

export function buildEvidence(series,asOf,previous) {
  const rows = Object.keys(dependencies).map(id=>{
    const row = observation(id,series,asOf)
    const prior = Array.isArray(previous?.rows) ? previous.rows.find(r=>r?.id===id) : null
    if (prior && Number.isFinite(prior.value) && isCalendarDate(prior.date) && prior.date<=asOf &&
        (['de','cash','swap'].includes(id) ? prior.start === null : isCalendarDate(prior.start) && prior.start < prior.date) &&
        (!row || prior.date>row.date)) {
      return {...prior, carried:true}
    }
    return row ?? {id,date:null,start:null,value:null,carried:false}
  })
  const sources=Object.entries(evidenceUrls).map(([id,url])=>({id,url,ok:!!series[id]}))
  return {asOf,rows,sources}
}
