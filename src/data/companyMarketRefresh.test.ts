import { describe, expect, it } from 'vitest'
import { applyCompanyMarketRefresh } from './companyMarketRefresh'
import type { Company } from './companies'
import { parseScenarioPriceText as sp } from './scenarioPrice'

const company = (): Company => ({
  market:'us',code:'TEST',name:'测试公司',sector:'测试',batch:'测试',rating:'观察',
  headline:'基于旧价格的研究判断',asOf:'研究 2026-09-30',
  metrics:[['价格锚点','$100（2026-09-30 收盘）'],['TTM PE','20×'],['最新单季','2026Q2']],
  thesis:[],risk:[],next:[],ratioNote:'旧赔率 2:1',
  scenarios:[{name:'悲观',price:sp('$80'),change:'−20%',assumption:'旧假设',trigger:'待验证'},
    {name:'基准',price:sp('$140'),change:'+40%',assumption:'旧假设',trigger:'待验证'}],
})
const quote = {price:120,currency:'USD',marketTime:'2026-10-12T16:00:02-04:00',date:'2026-10-12',
  checkedAt:'2026-10-13T09:00:00Z',source:'research/data-refresh-2026-10-13/tencent-quotes.json',
  provider:'腾讯延迟行情',session:'收盘后最后报价（非交易所认证）',
  financialPeriod:'2026-06-30',trailingPE:24,forwardPE:null,low52:70,high52:150}

describe('本轮行情与旧研究模型分别标时',()=>{
  it('刷新当前价与来源时间，保留旧价格及研究日期',()=>{
    const old=company(),updated=applyCompanyMarketRefresh(old,quote)
    expect(updated.metrics.find(([k])=>k==='价格锚点')?.[1]).toContain('120')
    expect(updated.metrics.find(([k])=>k==='价格锚点')?.[1]).toContain('2026-10-12')
    expect(updated.metrics.some(([k,v])=>k.startsWith('上轮')&&v.includes('$100'))).toBe(true)
    expect(updated.asOf).toContain('2026-09-30')
    expect(updated.asOf).toContain('2026-10-13')
    expect(old.metrics[0][1]).toContain('$100')
    expect(updated.marketRefresh?.priceRef).toEqual({ key: 'us:TEST', closeDate: '2026-10-12' })
    expect(updated.marketRefresh?.trailingPE).toBe(24)
    expect(updated.marketRefresh?.forwardPE).toBe(null)
    expect(updated.marketRefresh?.low52).toBe(70)
    expect(updated.marketRefresh?.high52).toBe(150)
    expect(updated.metrics.find(([k])=>k==='本轮供应商 TTM PE')?.[1]).toBe('24.00×；供应商滚动口径，需核实原文')
  })
  it('供应商估值时点与报价日不同时分开展示，不把估值日填成价格日',()=>{
    // 对齐珂玛科技 cn:301611：腾讯价 12-16、Yahoo PE 时点 12-10
    const updated=applyCompanyMarketRefresh(company(),{
      ...quote,price:78.42,currency:'CNY',date:'2026-12-16',
      marketTime:'2026-12-16T16:14:42+08:00',checkedAt:'2026-12-16T22:30:50.108407+00:00',
      trailingPE:174.26666,forwardPE:46.958084,
      valuationMarketTime:'2026-12-10T15:04:10+08:00',
    })
    expect(updated.marketRefresh?.priceDate).toBe('2026-12-16')
    expect(updated.metrics.find(([k])=>k==='价格锚点')?.[1]).toContain('2026-12-16')
    const valuationTime=updated.metrics.find(([k])=>k==='本轮供应商估值时间')?.[1]
    expect(valuationTime).toContain('2026-12-10T15:04:10+08:00')
    expect(valuationTime).toContain('与腾讯报价可能有时点差异')
    expect(valuationTime).not.toContain('2026-12-16')
    expect(updated.metrics.find(([k])=>k==='本轮供应商 TTM PE')?.[1]).toContain('174.27×')
  })
  it('只重算旧情景相对新价的收益，明确模型未重估',()=>{
    const updated=applyCompanyMarketRefresh(company(),quote)
    expect(updated.scenarios?.[1].change).toContain('+16.7%')
    expect(updated.ratioNote).toContain('0.50:1')
    expect(updated.ratioNote).toContain('未重估')
    expect(updated.headline).toBe('基于旧价格的研究判断')
  })
  it('多次刷新只替换现价：不叠加上一轮刷新价，原研究价只留一条，旧前缀被清除',()=>{
    const first=applyCompanyMarketRefresh({...company(),headline:'原研究（行情已更新，模型待复核）：基于旧价格的研究判断'},quote)
    const second=applyCompanyMarketRefresh(first,{...quote,price:125,date:'2026-10-19',marketTime:'2026-10-19T16:00:00-04:00',checkedAt:'2026-10-20T09:00:00Z'})
    const third=applyCompanyMarketRefresh(second,{...quote,price:130,date:'2026-10-26',marketTime:'2026-10-26T16:00:00-04:00',checkedAt:'2026-10-27T09:00:00Z'})
    expect(third.headline).toBe('基于旧价格的研究判断')
    expect(third.metrics.filter(([k])=>k==='价格锚点')).toHaveLength(1)
    expect(third.metrics.find(([k])=>k==='价格锚点')?.[1]).toContain('130')
    const archived=third.metrics.filter(([k])=>k==='上轮价格锚点（原研究口径）')
    expect(archived).toHaveLength(1)
    expect(archived[0][1]).toContain('$100')
    expect(third.metrics.some(([,v])=>v.includes('US$120')||v.includes('US$125'))).toBe(false)
  })
  it('价格越过基准或悲观端时不产生负数/无穷赔率',()=>{
    for(const price of [70,80,140,150]){
      const updated=applyCompanyMarketRefresh(company(),{...quote,price})
      expect(updated.ratioNote).toContain('不适用')
      expect(updated.ratioNote).not.toMatch(/Infinity|NaN/)
    }
  })
  it('拒绝无效价格、未来/无效日期及早于旧锚点的报价',()=>{
    for(const q of [{...quote,price:0},{...quote,price:NaN},{...quote,date:'2026-09-01',marketTime:'2026-09-01T16:00:00-04:00'},
      {...quote,date:'2026-10-99'},{...quote,date:'2026-10-20',marketTime:'2026-10-20T16:00:00-04:00'}]){
      const c=company();expect(applyCompanyMarketRefresh(c,q)).toBe(c)
    }
  })
  it('重复应用不重复添加历史指标或更新时间',()=>{
    const once=applyCompanyMarketRefresh(company(),quote)
    expect(applyCompanyMarketRefresh(once,quote)).toEqual(once)
  })
  it('程序化旧情景不因新行情得到认证赔率',()=>{
    const updated=applyCompanyMarketRefresh({...company(),auto:true},quote)
    expect(updated.ratioNote).toContain('程序化')
    expect(updated.ratioNote).not.toContain('0.50:1')
  })
  it('旧复核层再次覆盖价格时，本轮报价仍在最后生效',()=>{
    const once=applyCompanyMarketRefresh(company(),quote)
    const staleOverride={...once,metrics:company().metrics,asOf:'旧复核 2026-09-30'}
    expect(applyCompanyMarketRefresh(staleOverride,quote).metrics[0][1]).toContain('120')
  })
  it('上市状态待核的供应商报价只作历史参考，不重新认证赔率',()=>{
    const updated=applyCompanyMarketRefresh(company(),{...quote,tradabilityNote:'换股/终止上市流程，当前可交易性未认证'})
    expect(updated.metrics[0][1]).toContain('历史参考')
    expect(updated.marketRefresh?.tradability).toBe('unverified')
    expect(updated.ratioNote).toContain('可交易性未认证')
    expect(updated.ratioNote).not.toContain('0.50:1')
    expect(updated.scenarios?.[1].change).toContain('待重估')
  })
  it('已撤回的盈利模型不因新价格被重新算为有效赔率',()=>{
    const updated=applyCompanyMarketRefresh({...company(),ratioNote:'指引下调后，旧赔率不作为当前判断'},quote)
    expect(updated.ratioNote).toContain('已撤回')
    expect(updated.ratioNote).not.toContain('0.50:1')
  })

  describe('估值初稿覆盖层（2026-10-20）',()=>{
    const draft=():Company=>({...company(),
      pitfalls:['估值初稿（未认证）；旧事实复核源 public/research/hk-2026-10-07；价格 2026-10-20'],
      ratioNote:'现价 US$100；(140−100)÷(100−80)=2.00:1',
      scenarios:[{name:'悲观',price:sp('US$80.00（估值初稿）'),change:'-20%',assumption:'前瞻 EPS × 行业 PE',trigger:'待验证'},
        {name:'基准',price:sp('US$140.00（估值初稿）'),change:'+40%',assumption:'前瞻 EPS × 行业 PE',trigger:'待验证'}]})
    it('带「（估值初稿）」后缀的情景价也按新价复算，不被当作旧情景或解析失败',()=>{
      const updated=applyCompanyMarketRefresh(draft(),quote)
      expect(updated.scenarios?.[1].change).toBe('+16.7%（估值初稿／新报价）')
      expect(updated.scenarios?.[0].assumption).toBe('前瞻 EPS × 行业 PE')
      expect(updated.ratioNote).toContain('0.50:1')
      expect(updated.ratioNote).toContain('估值初稿（未认证）')
      expect(updated.ratioNote).toContain('评级不自动调整')
      expect(updated.ratioNote).not.toContain('旧情景')
    })
    it('价格越过端点时赔率不适用，且仍不说旧情景',()=>{
      for(const price of [70,80,140,150]){
        const updated=applyCompanyMarketRefresh(draft(),{...quote,price})
        expect(updated.ratioNote).toContain('赔率不适用')
        expect(updated.ratioNote).not.toMatch(/Infinity|NaN|旧情景/)
      }
    })
    it('A 股 10-07 估值初稿（元为单位、无口径行标记）同样按新价复算，并保留「不认证可交易赔率」',()=>{
      const cn:Company={...company(),market:'cn',pitfalls:['财务来源：公司公告'],
        scenarios:[{name:'悲观',price:sp('80.00 元（估值初稿）'),change:'-20%',assumption:'扣非 EPS × PE',trigger:'待验证'},
          {name:'基准',price:sp('140.00 元（估值初稿）'),change:'+40%',assumption:'扣非 EPS × PE',trigger:'待验证'}]}
      const updated=applyCompanyMarketRefresh(cn,{...quote,currency:'CNY'})
      expect(updated.scenarios?.[1].change).toBe('+16.7%（估值初稿／新报价）')
      expect(updated.scenarios?.[1].assumption).toBe('扣非 EPS × PE')
      expect(updated.ratioNote).toContain('0.50:1')
      expect(updated.ratioNote).toContain('不认证可交易赔率')
      expect(updated.ratioNote).not.toContain('旧情景')
    })
    it('旧版适配器已写进静态数据的「原研究假设（未重估）」前缀，估值初稿重新应用时被去掉',()=>{
      const cn:Company={...company(),market:'cn',
        scenarios:[{name:'悲观',price:sp('80.00 元（估值初稿）'),change:'待核',assumption:'原研究假设（未重估）：扣非 EPS × PE',trigger:'待验证'},
          {name:'基准',price:sp('140.00 元（估值初稿）'),change:'待核',assumption:'原研究假设（未重估）：扣非 EPS × PE',trigger:'待验证'}]}
      const updated=applyCompanyMarketRefresh(cn,{...quote,currency:'CNY'})
      expect(updated.scenarios?.every(sc=>sc.assumption==='扣非 EPS × PE')).toBe(true)
    })
    it('旧研究页（情景价是纯数字）仍按旧情景处理',()=>{
      const updated=applyCompanyMarketRefresh(company(),quote)
      expect(updated.scenarios?.[1].change).toContain('旧情景／新报价')
      expect(updated.scenarios?.[1].assumption).toBe('原研究假设（未重估）：旧假设')
    })
    it('情景价全为 MISSING 的初稿保留自己的说明，不被改写成旧情景话术',()=>{
      const missing={...draft(),ratioNote:'现价 US$100；[MISSING]：TTM EPS 为负，不给赔率',
        scenarios:draft().scenarios!.map(sc=>({...sc,price:sp('[MISSING]（未建立可核验价值）')}))}
      const updated=applyCompanyMarketRefresh(missing,quote)
      expect(updated.ratioNote).toBe('现价 US$100；[MISSING]：TTM EPS 为负，不给赔率')
      expect(updated.scenarios?.every(sc=>sc.change==='不适用／待核')).toBe(true)
      expect(updated.scenarios?.[0].assumption).toBe('前瞻 EPS × 行业 PE')
    })
  })
})
