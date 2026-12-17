export interface EtfItem {
  ticker: string
  name: string
  issuer: string
  /** 跟踪的指数 / 持仓方法 */
  tracks: string
  /** 一句话定位 */
  focus: string
  /** 详细介绍 */
  intro: string
  /** 适合谁 / 怎么用 */
  fit: string
  /** 主要风险 */
  risk: string
  /** 来自视频清单 */
  fromVideo?: boolean
  /** 核验日与原件日期分开；没有 asOf 时，源未单列该字段生效日。 */
  verification?: { checkedAt: string; sources: { url: string; asOf?: string }[] }
}

export interface EtfSchool {
  id: string
  title: string
  /** 这个流派的核心思路 */
  idea: string
  etfs: EtfItem[]
}

export const ETF_DISCLAIMER =
  '卡片列出核验日期和原始资料。费率、规模、成分与调仓规则可能调整，请以发行人最新公告和基金招募说明书为准。内容仅供研究，不构成买卖建议。'

export const ETF_SCHOOLS: EtfSchool[] = [
  {
    id: 'broad',
    title: '一、宽基指数：买下整个市场',
    idea: '不选股、不选行业，按市值加权持有一篮子大市场，赚市场平均回报。成本最低、最省心，是大多数人的核心仓位。',
    etfs: [
      {
        ticker: 'VOO', name: 'Vanguard S&P 500 ETF', issuer: 'Vanguard',
        verification: { checkedAt: '2026-10-13', sources: [{ url: 'https://www.sec.gov/Archives/edgar/data/36405/000003640526000183/f44783d1.htm', asOf: '2026-04-28' }] },
        tracks: '标普 500 指数（美国大盘 500 家）',
        focus: '标普 500 的低成本代表',
        intro: '追踪标普 500，按市值加权，前十大权重股（苹果、微软、英伟达、亚马逊等）合计占比较高，因此“500 家”实际上明显偏向大型科技。Vanguard 的 2026-04-28 招募说明书列总年度运营费用 0.03%/年（2026-10-13 核验 SEC 原件）。同类产品还有 IVV（iShares）和 SPY（SPDR）。',
        fit: '作为核心仓位长期持有、定期定额。不想研究个股、也不想判断行业的人。',
        risk: '市值加权会让少数巨头主导走势；熊市中大盘同样大幅回撤，历史上出现过跌去一半的阶段。',
        fromVideo: true,
      },
      {
        ticker: 'VTI', name: 'Vanguard Morningstar Total Stock Market ETF', issuer: 'Vanguard',
        verification: { checkedAt: '2026-10-13', sources: [{ url: 'https://personal1.vanguard.com/pub/Pdf/sp970.pdf', asOf: '2026-07-29' }] },
        tracks: 'Morningstar 美国全市场指数（原 CRSP US Total Market Index；大中小微盘）',
        focus: '覆盖美股全部上市公司',
        intro: '比 VOO 多覆盖了中小微盘，成分数以几千只计，但因为市值加权，实际走势与标普 500 高度接近。2026-04-28 招募说明书列总年度运营费用 0.03%/年；发行人 2026-07-29 补充文件将基金与指数更名为 Morningstar 系列，投资目标与策略保持不变（2026-10-13 核验 Vanguard 原件）。',
        fit: '想“一只买下整个美国”的人；与 VOO 二选一即可，没必要同时持有。',
        risk: '与 VOO 一样受大型股主导，分散度提升有限。',
      },
      {
        ticker: 'QQQ', name: 'Invesco QQQ ETF', issuer: 'Invesco',
        verification: { checkedAt: '2026-10-13', sources: [{ url: 'https://www.invesco.com/qqq-etf/en/market-outlook/whats-new-about-qqq.html', asOf: '2025-12-22' }, { url: 'https://www.invesco.com/qqq-etf/en/home.html' }] },
        tracks: '纳斯达克 100 指数（纳斯达克上市的最大 100 家非金融公司）',
        focus: '大型科技与成长股的代表',
        intro: '集中在科技、通信与可选消费，不含金融股。成分少、集中度高，因此长期波动和弹性都大于标普 500。Invesco 于 2025-12-22 公告已转为开放式 ETF，费用率从 0.20% 降至 0.18%/年（2026-10-13 核验发行人官网）。同类还有 QQQM（Invesco，同指数）。',
        fit: '愿意承受更大波动、看好科技成长的人，常作为核心仓位之外的“进攻”部分。',
        risk: '行业集中；2022 年这类成长股曾大幅回撤，估值收缩时跌幅显著大于标普 500。',
      },
      {
        ticker: 'IWM', name: 'iShares Russell 2000 ETF', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/239710/ishares-russell-2000-etf' }] },
        tracks: 'Russell 2000 指数（美国小盘股）',
        focus: '美国小盘股',
        intro: '追踪 Russell 2000，覆盖美国市值靠后的小盘股一篮子。小公司对利率与国内经济更敏感，与大盘科技走势经常错位。',
        fit: '想补充大盘之外的分散，或关注利率与国内经济周期差异的人。',
        risk: '波动通常大于大盘；成分盈利质量参差，长期相对大盘的超额并不稳定。',
      },
      {
        ticker: 'DIA', name: 'SPDR Dow Jones Industrial Average ETF Trust', issuer: 'State Street (SPDR)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ssga.com/us/en/intermediary/etfs/funds/spdr-dow-jones-industrial-average-etf-trust-dia' }] },
        tracks: 'Dow Jones Industrial Average（道琼斯工业平均指数，30 只蓝筹，价格加权）',
        focus: '价格加权的 30 只老牌蓝筹',
        intro: '正式产品名是 State Street SPDR Dow Jones Industrial Average ETF Trust，追踪道指价格与收益表现。道指按股价而非市值加权，股价高的公司权重更大；成分仅 30 只，行业结构与市值加权大盘（如标普 500）差别明显。',
        fit: '想要偏传统蓝筹、结构不同于市值加权宽基的人。',
        risk: '只有 30 只，集中度高；价格加权不反映公司真实市值规模，个别高价股可主导走势。',
      },
    ],
  },
  {
    id: 'factor',
    title: '二、因子 / Smart Beta：按规则挑一类特征',
    idea: '仍是指数化，但不按纯市值，而是按动量、质量、低波动等“因子”筛选加权。目标是在某种市场环境里比大盘更好，代价是某些阶段会明显落后。',
    etfs: [
      {
        ticker: 'SPMO', name: 'Invesco S&P 500 Momentum ETF', issuer: 'Invesco',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.invesco.com/us/en/financial-products/etfs/invesco-sp-500-momentum-etf.html' }] },
        tracks: 'S&P 500 Momentum 指数',
        focus: '追强势：从标普 500 里挑动量得分高的股票',
        intro: '追踪 S&P 500 Momentum：在标普 500 中按动量得分选股，成分按市值与动量得分加权。基金与指数通常在每年 3 月、9 月第三个周五重组再平衡，持仓会随领涨板块轮动换血。同类有 MTUM（iShares，全市场动量）。',
        fit: '相信“强者恒强”的趋势类投资者，想要比标普 500 更偏进攻的版本。',
        risk: '动量风格在拐点处容易“接最后一棒”，反转时可能比大盘跌得更多；半年调仓有滞后；基金为非分散化结构，集中度与波动可能更高。',
        fromVideo: true,
      },
      {
        ticker: 'QUAL', name: 'iShares MSCI USA Quality Factor ETF', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/256101/ishares-msci-usa-quality-factor-etf' }] },
        tracks: 'MSCI USA Sector Neutral Quality 指数',
        focus: '高 ROE、盈利稳定、低负债（行业中性）',
        intro: '按高净资产收益率、稳定盈利与低负债筛选，并做行业中性约束，避免质量因子变成单一行业押注。',
        fit: '想要“好公司”特征敞口、但不想自己挑个股的人。',
        risk: '质量指标基于财务数据，估值已高时仍可能被纳入；风格轮动阶段可能落后市值加权宽基。',
      },
      {
        ticker: 'RSP', name: 'Invesco S&P 500 Equal Weight ETF', issuer: 'Invesco',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.invesco.com/us/en/financial-products/etfs/invesco-sp-500-equal-weight-etf.html' }] },
        tracks: 'S&P 500 Equal Weight 指数',
        focus: '标普 500 等权：降低巨头集中度',
        intro: '追踪 S&P 500 Equal Weight：成分与市值加权标普 500 相同，但每只权重相等；基金与指数通常季度再平衡、年度重组。结果会抬高标普 500 内相对较小公司的权重，降低少数巨头主导。',
        fit: '担心市值加权大盘集中度过高、想要更分散暴露的人。',
        risk: '巨头主导行情中常落后市值加权标普 500；再平衡换手更高；中等市值公司对不利消息更敏感、波动可能更大。',
      },
    ],
  },
  {
    id: 'dividend',
    title: '三、红利 / 股息：高分红派（美国与全球）',
    idea: '按股息率或“连续分红 + 财务健康”选股，现金流稳、偏价值与防御。这里比较美国红利、美国以外的红利策略和全球高股息策略。A 股与港股的红利低波产品见下一节。选法不同，持仓和风险差别很大，要看指数规则而不是只看名字里的“红利”。',
    etfs: [
      {
        ticker: 'SCHD', name: 'Schwab U.S. Dividend Equity ETF', issuer: 'Charles Schwab',
        verification: {
          checkedAt: '2026-12-17',
          sources: [
            { url: 'https://www.schwabassetmanagement.com/products/schd' },
            { url: 'https://www.sec.gov/Archives/edgar/data/1454889/000110465925123312/tm2526338-14_497k.htm', asOf: '2025-12-22' },
          ],
        },
        tracks: 'Dow Jones U.S. Dividend 100 指数',
        focus: '股息 + 质量：高分红且财务健康的公司',
        intro: '追踪 Dow Jones U.S. Dividend 100：约 100 只美国高股息股，排除 REIT 等；入选需至少连续 10 年分红，并在股息率靠前的候选里按现金流/负债、ROE、股息率与五年股息增速等财务比率打分。权重为修正市值加权，有个股与行业上限；指数年审、季度再平衡。同类有 VIG（股息增长）、VYM（高股息）、DGRO。',
        fit: '看重现金流和分红、偏价值与防御风格的人。',
        risk: '红利风格在成长股主导行情中可能长期落后宽基；公司削减或停止分红会削弱收入与价格；行业集中时波动放大；股息不是保证。',
      },
      {
        ticker: 'VIG', name: 'Vanguard Dividend Appreciation ETF', issuer: 'Vanguard',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://investor.vanguard.com/investment-products/etfs/profile/vig' }] },
        tracks: 'S&P U.S. Dividend Growers 指数',
        focus: '股息增长：有持续提高分红记录的公司',
        intro: '追踪 S&P U.S. Dividend Growers：成分是有持续提高分红记录的美国股票；基金采用全复制。强调“分红能增长”而非最高当期股息率，因此当期股息率通常低于纯高股息产品。同类有 DGRO（iShares）。',
        fit: '想要“分红增长 + 质量”的平衡，不想追最高股息率的人。',
        risk: '当期股息率偏低，不适合主要靠分红现金流生活；指数可能阶段性集中在少数行业，防御性会随行业权重变化；股票市场整体下跌时同样回撤。',
      },
      {
        ticker: 'VYM', name: 'Vanguard High Dividend Yield ETF', issuer: 'Vanguard',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://investor.vanguard.com/investment-products/etfs/profile/vym' }] },
        tracks: 'FTSE High Dividend Yield 指数',
        focus: '美国高股息股票（排除 REIT）',
        intro: '追踪 FTSE High Dividend Yield：筛选预期股息率高于平均的美国普通股，排除 REIT；基金全复制指数权重。相对标普 500 更偏价值与高派息行业，科技权重通常更低。同类有 HDV、DVY。',
        fit: '偏价值、偏防御，想提高组合当期股息收入的人。',
        risk: '高股息有时反映股价下跌或基本面走弱（价值陷阱）；金融、能源等周期行业权重可升高；成长股主导的牛市中常落后标普 500。',
      },
      {
        ticker: 'VYMI', name: 'Vanguard International High Dividend Yield ETF', issuer: 'Vanguard',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://investor.vanguard.com/investment-products/etfs/profile/vymi' }] },
        tracks: 'FTSE All-World ex US High Dividend Yield 指数',
        focus: '全球（除美国）高股息：发达 + 新兴',
        intro: '追踪 FTSE All-World ex US High Dividend Yield：覆盖美国之外发达与新兴市场中预期股息率高于平均的公司；基金用抽样近似指数特征。海外分红常被来源国预扣税，到手股息可能低于标称。同类有 IDV、FGD。',
        fit: '已有美国红利 / 宽基，想再补美国之外高股息分散的人。',
        risk: '汇率波动；新兴市场与国别政策风险更高；行业与国家权重会集中；预扣税与各国分红政策差异影响到手收益。',
      },
      {
        ticker: 'SDIV', name: 'Global X SuperDividend ETF', issuer: 'Global X',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.globalxetfs.com/funds/sdiv/' }] },
        tracks: 'Solactive Global SuperDividend 指数（全球最高股息约 100 只，等权）',
        focus: '全球最高股息率股票篮，等权、月度分红',
        intro: '被动追踪 Solactive Global SuperDividend：在全球范围内筛股息率最高、且股息预期至少稳定的约 100 只股票并等权配置，覆盖发达与新兴市场；目标按月分配。发行人明确提示分配中可能含资本返还（return of capital），高分配率不等于高总回报。',
        fit: '只适合清楚高息与资本返还风险、小仓位尝试的人。',
        risk: '极高股息常伴随基本面与国家/行业集中压力；分配可能含资本返还，侵蚀本金；净值可长期跑输宽基，“高分红”不等于“高总回报”。',
      },
    ],
  },
  {
    id: 'divlowvol',
    title: '四、红利低波：中国 / 香港 / 全球的主流代表',
    idea: '同时筛“股息高”和“波动低”，追求稳定现金流加更浅的回撤，是偏防御的组合。在 A 股、港股、美股和全球都有对应的主流产品，思路相近但规则不同，不要混为一谈。',
    etfs: [
      {
        ticker: '512890', name: '红利低波 ETF（华泰柏瑞）', issuer: '华泰柏瑞基金',
        verification: {
          checkedAt: '2026-12-17',
          sources: [
            { url: 'https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-07-25/512890_20260725_XXNK.pdf', asOf: '2026-07-13' },
            { url: 'https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-12-09/512890_20261209_E9NL.pdf', asOf: '2026-12-09' },
            { url: 'https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/indices/detail/files/zh_CN/H30269factsheet.pdf', asOf: '2026-11-30' },
          ],
        },
        tracks: '中证红利低波动指数（H30269）',
        focus: 'A 股红利低波：高股息 + 低波动筛选',
        intro: '指数从中证全指中筛选连续现金分红、股息率较高且波动较低的 50 只证券，按股息率加权。2026 年 12 月 14 日起，股利支付率筛选和个股权重上限规则有调整。563020 也跟踪这条指数，可以比较两只基金的流动性和跟踪误差。',
        fit: '想用场内工具做 A 股红利低波底仓、并接受传统高息板块暴露的人。',
        risk: '行业常偏向银行、公用、能源、交运等；成长行情中易落后。指数编制与权重规则会变（含 2026-12-14 起的方案修订）。二级市场仍有折溢价、停牌与跟踪误差风险；分红政策变化直接影响股息。',
      },
      {
        ticker: '563020', name: '红利低波动 ETF（易方达）', issuer: '易方达基金',
        verification: { checkedAt: '2026-10-13', sources: [{ url: 'https://cdn.efunds.com.cn/owch/data/bulletin/20260626/易方达中证红利低波动交易型开放式指数证券投资基金更新的招募说明书.pdf', asOf: '2026-06-26' }] },
        tracks: '中证红利低波动指数（H30269）',
        focus: '与 512890 同一指数的另一只主流产品',
        intro: '跟踪同一指数。发行人 2026-06-26 更新招募说明书第 68 页列年管理费 0.15%、托管费 0.05%，两项合计 0.20%/年，另有交易等实际费用，不能等同全部持有成本（2026-10-13 核验易方达原件）。同指数产品之间的差别主要在费用、规模、流动性与溢折价。',
        fit: '想买同一指数、比较费率与流动性的人。',
        risk: '同 512890。',
      },
      {
        ticker: '515450', name: '红利低波 50 ETF（南方）', issuer: '南方基金',
        verification: {
          checkedAt: '2026-12-17',
          sources: [
            { url: 'https://www.nffund.com/nfwebApi/DownLoader.java?fileName=%E5%8D%97%E6%96%B9%E6%A0%87%E6%99%AE%E4%B8%AD%E5%9B%BDA%E8%82%A1%E5%A4%A7%E7%9B%98%E7%BA%A2%E5%88%A9%E4%BD%8E%E6%B3%A250%E4%BA%A4%E6%98%93%E5%9E%8B%E5%BC%80%E6%94%BE%E5%BC%8F%E6%8C%87%E6%95%B0%E8%AF%81%E5%88%B8%E6%8A%95%E8%B5%84%E5%9F%BA%E9%87%91%E6%8B%9B%E5%8B%9F%E8%AF%B4%E6%98%8E%E4%B9%A6%EF%BC%88%E6%9B%B4%E6%96%B0%EF%BC%89&filePath=%2Fmain%2Ffiles%2F2026%2F11%2F26%2F317450420588.pdf&utf8=1', asOf: '2026-11-04' },
            { url: 'https://www.nffund.com/new/personal-financing/detail.html?fundCode=515450' },
          ],
        },
        tracks: '标普中国 A 股大盘红利低波 50 指数（SPCLLHCP）',
        focus: '另一套规则的 A 股大盘红利低波（标普编制）',
        intro: '标普从中国 A 股大盘股中选出 50 只高股息、低波动的股票。与 512890 跟踪的中证红利低波动指数相比，候选范围与选股步骤不同，即使名称相似，持仓和收益也会有差异。',
        fit: '希望了解大盘红利策略，并与中证红利低波动指数比较的人。',
        risk: '同样易集中于高息传统板块；规则、加权与调样节奏不同于中证红利低波，不能互换。二级市场有折溢价与跟踪误差；指数编制规则变更风险。',
      },
      {
        ticker: '159545', name: '恒生红利低波 ETF（易方达）', issuer: '易方达基金',
        verification: { checkedAt: '2026-10-13', sources: [{ url: 'https://cdn.efunds.com.cn/owch/data/bulletin/20260910/易方达恒生港股通红利低波动交易型开放式指数证券投资基金更新的招募说明书.pdf', asOf: '2026-09-10' }] },
        tracks: '恒生港股通红利低波动指数（2026-09-14 起使用新名称）',
        focus: '港股红利低波的主流产品',
        intro: '从港股通标的中选出 50 只股息率较高、股价波动相对较低的公司。发行人 2026-09-10 更新招募说明书确认基金与指数自 09-14 更名，按净股息率加权、单股上限 5%；第 67 页列年管理费 0.15%、托管费 0.05%，两项合计 0.20%，另有交易及跨境实际费用（2026-10-13 核验易方达原件）。港股通渠道的红利税口径与 A 股不同。',
        fit: '想在 A 股红利低波之外分散到港股的人。',
        risk: '港币汇率；行业集中在金融与能源；红利税与分红政策可能变化；港股流动性与估值波动大于 A 股。',
      },
      {
        ticker: 'SPHD', name: 'Invesco S&P 500 High Dividend Low Volatility ETF', issuer: 'Invesco',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.invesco.com/us/en/financial-products/etfs/invesco-sp-500-high-dividend-low-volatility-etf.html' }] },
        tracks: 'S&P 500 Low Volatility High Dividend 指数',
        focus: '标普 500 高股息 + 低波动筛选',
        intro: '追踪 S&P 500 Low Volatility High Dividend：约 50 只历史上高股息且低波动的标普 500 成分；基金与指数通常在 1 月、7 月半年度再平衡重组。产品名是 High Dividend Low Volatility，指数正式名把 Low Volatility 放前。通常月度分红。',
        fit: '想要美股“高息 + 低波筛选”、并接受行业偏向的人。',
        risk: '即使设有行业和个股权重上限，组合仍可能偏向地产、公用事业等利率敏感板块；高息股仍可能基本面走弱；低波不保证回撤更浅；上涨行情弹性弱。',
      },
      {
        ticker: 'SPLV', name: 'Invesco S&P 500 Low Volatility ETF', issuer: 'Invesco',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.invesco.com/us/en/financial-products/etfs/invesco-sp-500-low-volatility-etf.html' }] },
        tracks: 'S&P 500 Low Volatility 指数',
        focus: '标普 500 中过去一年已实现波动最低的约 100 只',
        intro: '追踪 S&P 500 Low Volatility：从标普 500 中选出过去 12 个月已实现波动率最低的约 100 只；基金与指数通常在 2/5/8/11 月季度再平衡重组，不按股息筛选。与 USMV 不同：SPLV 是直接按波动排名选股，无额外行业约束。',
        fit: '想降低美股组合波动、接受防御板块阶段性集中的人。',
        risk: '无行业上限时可能集中在公用事业、金融、地产等；利率环境变化时相对表现会变；快速上涨行情中常落后；低波不保证未来波动更低。',
      },
      {
        ticker: 'USMV', name: 'iShares MSCI USA Min Vol Factor ETF', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/239695/ishares-msci-usa-minimum-volatility-etf' }] },
        tracks: 'MSCI USA Minimum Volatility 指数',
        focus: '美国低波动因子',
        intro: '追踪以降低整体波动为目标构建的美国股票指数，并非固定押某一防御行业。行业权重随优化结果变化，勿按某一时点板块占比外推。',
        fit: '对回撤敏感、想降低美股组合波动的人。',
        risk: '上涨行情中常落后市值加权宽基；利率环境变化时相对表现也会变；优化结果不保证未来波动更低。',
      },
      {
        ticker: 'ACWV', name: 'iShares MSCI Global Min Vol Factor ETF', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/239605/ishares-msci-global-min-vol-factor-etf' }] },
        tracks: 'MSCI All Country World Minimum Volatility 指数（净回报）',
        focus: '全球（发达+新兴）低波',
        intro: '正式名称为 Global Min Vol Factor；基准仍是 MSCI ACWI 最小波动率（净回报）。在全球股票中构建整体波动更低的组合，美国通常占较大比重，并分散到日本及新兴市场等。',
        fit: '想用一只产品做全球低波配置的人。',
        risk: '美国权重仍高，分散有限；汇率波动；上涨行情中弹性弱；新兴市场政策与流动性风险。',
      },
      {
        ticker: 'EFAV', name: 'iShares MSCI EAFE Min Vol Factor ETF', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/239626/ishares-msci-eafe-min-vol-factor-etf' }] },
        tracks: 'MSCI EAFE Minimum Volatility 指数（净回报）',
        focus: '发达市场（除美国、加拿大）低波',
        intro: '覆盖欧洲、日本、澳洲等 EAFE 市场的低波动组合，不含美国与加拿大。与高股息国际产品选股逻辑不同。',
        fit: '想补美国之外发达市场且偏防御的人。',
        risk: '汇率；欧洲与日本的经济与政策风险；低波策略不保证回撤更浅；地区与行业权重会随优化变化。',
      },
    ],
  },
  {
    id: 'theme',
    title: '五、主题 / 产业赛道：押一条产业链',
    idea: '围绕一个产业主题（半导体、AI 硬件、存储等）集中持有。弹性大、集中度高，既可能大涨也可能大回撤，应当控制仓位，视为“卫星仓位”。',
    etfs: [
      {
        ticker: 'MAGS', name: 'Roundhill Magnificent Seven ETF', issuer: 'Roundhill Investments',
        verification: { checkedAt: '2026-10-13', sources: [{ url: 'https://www.roundhillinvestments.com/assets/pdfs/MAGS_Summary_Prospectus.pdf', asOf: '2026-04-30' }, { url: 'https://www.roundhillinvestments.com/etf/mags/' }] },
        tracks: 'Magnificent Seven（七巨头）等权',
        focus: '把七家美股巨头打包',
        intro: '提供 Alphabet、亚马逊、苹果、Meta、微软、英伟达、特斯拉七家公司的等权敞口，按季度再平衡，主要通过掉期、远期合约及股票持仓实现，并非仅直接持有七只股票。2026-04-30 招募说明书列管理费 0.29%、总年度运营费用 0.30%（含间接基金费用 0.01%）；2026-10-13 核验。2023-04-11 上市。相比 QQQ 更集中；等权使较小公司的权重高于市值加权组合。',
        fit: '想用一只产品直接持有七巨头、又不想自己再平衡的人。',
        risk: '集中于七家公司，任何一家出问题影响都很大；与 VOO 和 QQQ 重叠，叠加持有会提高集中度；使用衍生品另有对手方与跟踪风险。',
        fromVideo: true,
      },
      {
        ticker: 'SOXX', name: 'iShares Semiconductor ETF', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/239705/ishares-semiconductor-etf' }] },
        tracks: 'NYSE Semiconductor 指数',
        focus: '半导体设计、制造与设备',
        intro: '追踪 NYSE Semiconductor 指数，覆盖半导体与半导体设备公司。成分与权重会变；与同主题产品（如 SMH）的集中度差异要以最新持仓为准，不宜固定成“一定更分散”。',
        fit: '看好半导体产业链、作为卫星仓位的人。',
        risk: '单一行业集中；库存与资本开支周期带来大幅回撤；与 AI 资本开支高度相关。',
        fromVideo: true,
      },
      {
        ticker: 'SMH', name: 'VanEck Semiconductor ETF', issuer: 'VanEck',
        verification: { checkedAt: '2026-10-13', sources: [{ url: 'https://www.vaneck.com/us/en/investments/semiconductor-etf-smh/' }] },
        tracks: 'MVIS US Listed Semiconductor 25 指数',
        focus: '半导体龙头，高度集中',
        intro: '跟踪 25 只美国上市半导体龙头的指数，发行人 2026-10-09 持仓包含股票与现金等共 26 项，英伟达占 19.60%、台积电 ADR 占 9.26%。VanEck 当前产品页列总费用率 0.35%/年，未单列费率生效日（2026-10-13 核验发行人官网）。',
        fit: '想直接押注龙头、能接受高集中度的人。',
        risk: '前几大持仓决定了绝大部分走势，集中度比 SOXX 更高；龙头估值回落时跌幅更大。',
        fromVideo: true,
      },
      {
        ticker: 'DRAM', name: 'Roundhill Memory ETF', issuer: 'Roundhill Investments',
        verification: { checkedAt: '2026-10-13', sources: [{ url: 'https://www.roundhillinvestments.com/etf/dram/' }] },
        tracks: '全球存储芯片与存储设备公司',
        focus: '押存储周期：DRAM、NAND、硬盘',
        intro: '主动管理的全球存储主题 ETF，覆盖 HBM、DRAM、NAND 与存储设备。发行人页面 2026-09-30 主要敞口包括美光、三星、SK 海力士、CXMT 与希捷；费用率 0.65%/年、上市日 2026-04-02（2026-10-13 核验）。当日可访问页面未返回完整持仓数量及权重，旧“约 9 只、前三各四分之一”不再作为当前持仓快照。',
        fit: '明确想押存储这条细分链的人，作为小比例卫星仓位。',
        risk: '成立时间短、历史很短；行业与个股集中度须用最新完整持仓核算；存储价格有强周期，供过于求时价格和股价可能一起下跌；包含海外敞口，还有汇率和跨市场交易时间差。',
        fromVideo: true,
      },
      {
        ticker: 'XLK', name: 'State Street Technology Select Sector SPDR ETF', issuer: 'State Street (SPDR)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ssga.com/us/en/intermediary/etfs/funds/the-technology-select-sector-spdr-fund-xlk' }] },
        tracks: 'Technology Select Sector Index（标普 500 信息技术板块）',
        focus: '大盘科技板块（硬件、软件、半导体、IT 服务等）',
        intro: '追踪 Technology Select Sector Index，成分取自标普 500 中归入信息技术的公司（硬件与外围、软件、通信设备、半导体、IT 服务、电子元件等）。Select Sector SPDR 系列对应标普 500 全部十一只板块指数，同系列还有 XLC、XLE、XLF、XLV、XLI、XLY、XLP、XLU、XLB、XLRE 等。',
        fit: '想按宏观周期（见“宏观温度”页）切换行业的人。',
        risk: '单一行业与头部个股集中；行业轮动判断错误成本高；非分散化行业基金波动通常大于宽基。',
      },
      {
        ticker: 'ARKK', name: 'ARK Innovation ETF', issuer: 'ARK Invest',
        verification: {
          checkedAt: '2026-12-17',
          sources: [
            { url: 'https://www.ark-funds.com/funds/arkk' },
            { url: 'https://www.sec.gov/Archives/edgar/data/1579982/000121390026124814/ea0312309-02_497k.htm', asOf: '2026-11-30' },
          ],
        },
        tracks: '主动管理：颠覆式创新主题股票（无跟踪指数）',
        focus: '主动管理的高成长创新股',
        intro: '不跟踪指数。按 2026-11-30 Summary Prospectus：正常情况下至少 80% 资产投向与“颠覆式创新”相关的国内外股票；主题覆盖基因组、自动化/制造、能源转型、人工智能、下一代互联网、区块链与金融科技等。持仓集中、换手与波动通常很高。',
        fit: '少量资金押高风险高弹性的创新主题。',
        risk: '主动管理加主题/个股集中；成长股估值收缩阶段回撤可以非常深；业绩高度依赖投研判断，无指数锚。',
      },
    ],
  },
  {
    id: 'global',
    title: '六、全球 / 区域：分散到美国之外',
    idea: '把单一国家风险分散到全球或特定地区。美国之外的市场估值、行业结构和货币都不同，与美股的相关性并不是 100%。',
    etfs: [
      {
        ticker: 'VT', name: 'Vanguard Total World Stock ETF', issuer: 'Vanguard',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://investor.vanguard.com/investment-products/etfs/profile/vt' }] },
        tracks: 'FTSE Global All Cap 指数',
        focus: '一只买下全球股市（含美国）',
        intro: '追踪 FTSE Global All Cap：市值加权覆盖全球大中小盘，含发达与新兴市场；基金用抽样近似指数。北美通常占六成上下，其余为欧洲、亚太与新兴市场，权重随市值变化，勿按某一时点外推。',
        fit: '想用一只产品做全球股票配置的人。',
        risk: '美国/北美权重仍很高，分散度有限；新兴市场与汇率风险；全球股市同步下跌时同样大幅回撤。',
      },
      {
        ticker: 'VXUS', name: 'Vanguard Total International Stock ETF', issuer: 'Vanguard',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://investor.vanguard.com/investment-products/etfs/profile/vxus' }] },
        tracks: 'FTSE Global All Cap ex US 指数',
        focus: '除美国外的全球股市（发达 + 新兴）',
        intro: '追踪 FTSE Global All Cap ex US：覆盖美国之外发达与新兴市场的大中小盘；被动指数方法。常与 VOO / VTI 搭配补足海外敞口。欧洲与亚太通常权重大，新兴市场也占可观比重，具体以最新持仓为准。',
        fit: '在美股核心仓位之外再加海外分散的人。',
        risk: '汇率与国别政策风险；新兴市场波动与托管/流动性风险更高；相对美股的长期表现不稳定，不保证补齐就能跑赢。',
      },
      {
        ticker: 'VWO', name: 'Vanguard FTSE Emerging Markets ETF', issuer: 'Vanguard',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://investor.vanguard.com/investment-products/etfs/profile/vwo' }] },
        tracks: 'FTSE Emerging Markets All Cap China A Inclusion 指数',
        focus: '新兴市场全盘（含中国 A 股纳入口径）',
        intro: '正式基准是 FTSE Emerging Markets All Cap China A Inclusion（市值加权大中小盘，含中国 A 股纳入规则），不是简称里的笼统 “Emerging Markets”。发行人示例国家含中国、巴西、台湾、南非等。同类 EEM/IEMG 用 MSCI，对韩国、台湾、A 股权重定义不同，持仓会差一截。',
        fit: '看好新兴市场长期增长、并接受国别集中的人。',
        risk: '新兴市场政治、监管、托管与流动性风险更高；对中国及相关结构（含 A 股可及性、VIE 等）敏感；汇率波动大；少数国家可主导走势。',
      },
      {
        ticker: 'KWEB', name: 'KraneShares CSI China Internet ETF', issuer: 'KraneShares',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://kraneshares.com/kweb/' }] },
        tracks: 'CSI Overseas China Internet Index（中证海外中国互联网指数，自由流通市值加权）',
        focus: '海外上市的中国互联网与相关科技公司',
        intro: '追踪中证海外中国互联网指数：成分是主营互联网及相关技术的中国公司，在港交所、纳斯达克或纽交所交易，按自由流通市值加权。持仓以港股与美股 ADR 为主，龙头权重会随市值变化，勿把某一时点名单当永久结构。同类有 MCHI（全中国）、FXI（中国大盘）等，口径不同。',
        fit: '想直接押中国互联网平台与相关科技敞口的人。',
        risk: '监管政策与地缘风险；波动极大；大量中概涉及 VIE 等跨境持股结构，存在法律与可执行性不确定性；溢折价与跨市场时差也会放大短期偏离。',
      },
    ],
  },
  {
    id: 'cn',
    title: '七、A 股 / 港股常见 ETF（场内）',
    idea: '国内场内 ETF 同样是“指数化、低成本”工具，常见一类是宽基指数，一类是行业 / 策略，另有跨境 ETF 投美股和商品。国内按交易所代码买入，具体份额与溢价请在行情软件中核对。',
    etfs: [
      {
        ticker: '510300', name: '沪深 300 ETF（华泰柏瑞）', issuer: '华泰柏瑞基金',
        verification: {
          checkedAt: '2026-12-17',
          sources: [
            { url: 'https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-08-13/510300_20260813_FPSL.pdf', asOf: '2026-07-31' },
            { url: 'https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-11-24/510300_20261124_2XJH.pdf', asOf: '2026-11-24' },
          ],
        },
        tracks: '沪深 300 指数（000300）',
        focus: 'A 股大盘蓝筹宽基的场内代表',
        intro: '用完全复制法跟踪沪深 300。指数按流动性和总市值等条件选取 300 只代表性证券，权重随调整市值变化。159919 和 510310 等产品也跟踪沪深 300，比较时可关注成交价差与跟踪误差。',
        fit: '想配置 A 股大盘核心敞口、用场内宽基做底仓的人。',
        risk: 'A 股系统性与政策周期风险；市值加权下头部行业与个股权重会主导走势。二级市场有折溢价、停牌与跟踪误差；可投资科创板/存托凭证带来额外交易与流动性差异。',
      },
      {
        ticker: '510500', name: '中证 500 ETF（南方）', issuer: '南方基金',
        verification: {
          checkedAt: '2026-12-17',
          sources: [
            { url: 'https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-07-29/510500_20260729_5BN0.pdf', asOf: '2026-07-29' },
            { url: 'https://www.nffund.com/new/personal-financing/detail.html?fundCode=510500' },
            { url: 'https://www.nffund.com/main/files/2026/08/28/223078883675.pdf', asOf: '2026-06-30' },
          ],
        },
        tracks: '中证 500 指数（000905）',
        focus: 'A 股中盘宽基（剔除大盘后的 500 只）',
        intro: '中证 500 先剔除沪深 300 样本和过去一年日均总市值排名前 300 的证券，再按流动性和市值等条件选出 500 只。它能补充大盘股以外的市场表现，仍有明确的规模与流动性门槛。',
        fit: '已有大盘敞口、想补充 A 股中盘层的人。',
        risk: '波动通常高于沪深 300；行业与风格轮动更明显，制造/科技等权重会变。二级市场折溢价与跟踪误差；指数调样与成份停牌可扩大偏离。',
      },
      {
        ticker: '159915', name: '创业板 ETF（易方达）', issuer: '易方达基金',
        verification: {
          checkedAt: '2026-12-17',
          sources: [
            { url: 'https://cdn.efunds.com.cn/owch/data/bulletin/20261210/易方达创业板交易型开放式指数证券投资基金更新的招募说明书.pdf', asOf: '2026-12-10' },
            { url: 'https://cdn.efunds.com.cn/owch/data/bulletin/20261210/易方达基金管理有限公司关于旗下部分基金落实创业板指数编制方案修订相关安排的公告.pdf', asOf: '2026-12-10' },
            { url: 'https://www.efunds.com.cn/fund/159915.shtml' },
          ],
        },
        tracks: '创业板指数（399006）',
        focus: '深市创业板成长宽基（约 100 只）',
        intro: '主要采用完全复制法，跟踪深交所创业板的 100 只代表性证券。根据易方达公告，2026 年 12 月 14 日起，指数单只样本股的权重上限从 20% 逐步调至 15%。上限降低后，仍要关注前几大持仓的集中度。',
        fit: '想用场内工具配置创业板成长风格、并接受龙头集中的人。',
        risk: '成长风格与估值波动大；龙头权重高时个股事件影响显著（权重上限规则正在下调但仍集中）。创业板交易与退市机制差异；折溢价、停牌与跟踪误差；指数编制方案修订期跟踪偏离可能加大。',
      },
      {
        ticker: '513100', name: '纳指 ETF（国泰）', issuer: '国泰基金',
        verification: {
          checkedAt: '2026-12-17',
          sources: [
            { url: 'https://www.sse.com.cn/disclosure/fund/announcement/c/new/2025-12-22/513100_20251222_8WHV.pdf', asOf: '2025-12-22' },
          ],
        },
        tracks: '纳斯达克 100 指数（经汇率调整的总收益）',
        focus: '境内 QDII-ETF：场内配置纳指 100',
        intro: '国泰纳斯达克 100 ETF 通过 QDII 投资境外市场，业绩比较基准为经汇率调整的纳斯达克 100 指数总收益率。即使美股指数不变，汇率和场内溢价的变化也会影响人民币持有收益。',
        fit: '没有海外账户、希望用境内场内账户获得纳指 100 敞口的人。',
        risk: '外汇额度紧张时，基金可能暂停或限制申购，场内价格可能大幅偏离净值。境内外交易时差、汇率波动和科技股集中也会放大风险。即使指数上涨，溢价回落也可能造成亏损。',
      },
      {
        ticker: '518880', name: '黄金 ETF（华安）', issuer: '华安基金',
        verification: {
          checkedAt: '2026-12-17',
          sources: [
            { url: 'https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-03-17/518880_20260317_A773.pdf', asOf: '2026-03-16' },
          ],
        },
        tracks: '国内黄金现货价格（以沪金 Au99.99 为基础）',
        focus: '境内场内黄金现货 ETF',
        intro: '华安黄金 ETF 主要投资上海黄金交易所的黄金现货合约，以 Au99.99 为基础衡量国内黄金现货价格收益率。与跟踪海外金价的产品比较时，需要同时考虑人民币汇率、境内外价差与交易时段。',
        fit: '想在境内账户配置黄金现货敞口、用于分散权益风险的人。',
        risk: '黄金无股息现金流，价格受实际利率、美元与避险情绪影响大；基金净值可能偏离现货；可参与延期交收等工具带来额外风险。二级市场折溢价；交易时段与境内外金市不完全重叠；不等于持有可交割实物金条。',
      },
    ],
  },
  {
    id: 'bond',
    title: '八、债券 / 现金：组合的压舱石',
    idea: '提供票息、降低组合波动，并在股市下跌时承担缓冲作用。但 2022 年股债同跌说明，债券也不是绝对安全。',
    etfs: [
      {
        ticker: 'BND / AGG', name: 'Vanguard Total Bond Market / iShares Core U.S. Aggregate Bond', issuer: 'Vanguard / iShares',
        verification: {
          checkedAt: '2026-12-17',
          sources: [
            { url: 'https://investor.vanguard.com/investment-products/etfs/profile/bnd' },
            { url: 'https://www.ishares.com/us/products/239458/ishares-core-total-us-bond-market-etf' },
          ],
        },
        tracks: 'BND：Bloomberg U.S. Aggregate Float Adjusted；AGG：Bloomberg US Aggregate Bond（美国投资级综合债）',
        focus: '整个美国投资级债券市场底仓',
        intro: '两者都覆盖国债、机构债、投资级公司债与 MBS 等投资级美元债市场，久期中等，是常见债券底仓。BND 追踪 Bloomberg U.S. Aggregate Float Adjusted（流通量调整版），AGG 追踪 Bloomberg US Aggregate Bond Index。两者都通过抽样匹配指数的久期、信用质量和行业分布。指数名称接近但并不完全相同，久期与持仓权重会有细差。',
        fit: '股债平衡配置、需要投资级债市β的人。',
        risk: '利率上升时价格下跌；有效久期决定利率敏感度；信用利差走阔时公司债与 MBS 部分也会回撤；2022 类股债同跌说明债券对冲并非始终有效。',
      },
      {
        ticker: 'TLT', name: 'iShares 20+ Year Treasury Bond ETF', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/239454/ishares-20+-year-treasury-bond-etf' }] },
        tracks: 'ICE US Treasury 20+ Year Bond 指数（剩余期限约 20 年以上的美国国债）',
        focus: '超长期美债，利率敏感度高',
        intro: '追踪 ICE 美国 20 年期以上国债指数，持仓几乎全是美国国债。久期长，价格对利率变化极为敏感。',
        fit: '想配置超长期美债利率敞口、能承受净值大幅波动的人。',
        risk: '利率上行时回撤可以很深；久期长使波动不亚于部分股票资产；对冲股市下跌并非始终有效。',
      },
      {
        ticker: 'SGOV / BIL', name: 'iShares 0-3 Month Treasury Bond / SPDR Bloomberg 1-3 Month T-Bill', issuer: 'iShares / SPDR',
        verification: {
          checkedAt: '2026-12-17',
          sources: [
            { url: 'https://www.ishares.com/us/products/314116/ishares-0-3-month-treasury-bond-etf' },
            { url: 'https://www.ssga.com/us/en/intermediary/etfs/funds/spdr-bloomberg-1-3-month-t-bill-etf-bil' },
          ],
        },
        tracks: 'SGOV：ICE 0-3 Month US Treasury Securities；BIL：Bloomberg 1-3 Month U.S. Treasury Bill',
        focus: '极短久期美债 / T-Bill，近似现金',
        intro: '都是短端美债工具，价格波动远小于中长期债。SGOV 追踪 ICE 0–3 个月美国国债证券指数；BIL 正式名含 Bloomberg，追踪 Bloomberg 1–3 Month U.S. Treasury Bill Index（剩余期限约 1–3 个月的国债票据）。久期都以月计，收益主要跟随短端利率。',
        fit: '作为“弹药仓位”的现金替代、停放等待加仓的资金。',
        risk: '降息周期里分配收益会下降；几乎没有久期上行收益；不是银行存款保险产品，仍有极低利率与溢折价波动。',
      },
    ],
  },
  {
    id: 'commodity',
    title: '九、商品与另类：对冲与分散',
    idea: '与股债相关性较低，用来对冲通胀、货币贬值和系统性风险，但没有现金流，收益完全靠价格。',
    etfs: [
      {
        ticker: 'GLD / IAU', name: 'SPDR Gold Shares / iShares Gold Trust', issuer: 'State Street / iShares',
        verification: {
          checkedAt: '2026-12-17',
          sources: [
            { url: 'https://www.ssga.com/us/en/intermediary/etfs/funds/spdr-gold-shares-gld' },
            { url: 'https://www.ishares.com/us/products/239561/ishares-gold-trust-fund' },
          ],
        },
        tracks: '商品信托持有实物黄金；均参考 LBMA Gold Price PM（伦敦下午金价）',
        focus: '实物黄金信托（非股票指数基金）',
        intro: '两者都是持有金条的商品信托，目标反映金价表现并扣除信托费用，不是开放式股票指数 ETF。GLD 和 IAU 均采用伦敦下午金价作为定价参考。份额流动性与规模不同，但结构同类：无股票分红现金流。',
        fit: '想配置黄金价格敞口、了解信托与金属波动特征的人。',
        risk: '无现金流；金价受实际利率、美元与避险情绪影响；信托份额相对净值可能溢折价；费用会缓慢侵蚀相对现货的表现。',
      },
      {
        ticker: 'SLV', name: 'iShares Silver Trust', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/239855/ishares-silver-trust' }] },
        tracks: '信托持有实物白银；参考基准 LBMA Silver Price',
        focus: '白银信托：贵金属 + 工业属性',
        intro: '结构是持有白银的商品信托（非开放式股票指数基金），目标反映白银价格表现，参考 LBMA 白银定价。白银兼具工业与投机需求，波动通常大于黄金。',
        fit: '想要白银价格敞口、了解信托与金属波动特征的人。',
        risk: '无现金流；波动远大于黄金；受工业需求与投机资金影响；信托份额相对净值可能出现溢折价。',
      },
      {
        ticker: 'IBIT', name: 'iShares Bitcoin Trust ETF', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/333011/ishares-bitcoin-trust-etf' }] },
        tracks: '信托持有比特币；基准 CME CF Bitcoin Reference Rate - New York Variant',
        focus: '现货比特币信托 ETF',
        intro: '结构为持有比特币的信托型交易产品，目标反映比特币价格，基准为 CME CF Bitcoin Reference Rate - New York Variant；2024-01-05 成立，不派息。同类还有 FBTC（Fidelity）等。',
        fit: '想用传统证券账户获得比特币价格敞口、能接受极高波动的人。',
        risk: '价格波动极大；监管与托管安排可能变化；无现金流；份额相对净值可能出现溢折价。',
      },
    ],
  },
  {
    id: 'income',
    title: '十、备兑 / 收益增强：用期权换现金流',
    idea: '在持有股票的同时卖出期权，把部分上涨空间换成当期的“高分红”。上涨市场里涨得慢，下跌里缓冲有限。',
    etfs: [
      {
        ticker: 'JEPI / JEPQ', name: 'JPMorgan Equity Premium Income / Nasdaq Equity Premium Income', issuer: 'J.P. Morgan',
        verification: {
          checkedAt: '2026-12-17',
          sources: [
            { url: 'https://www.sec.gov/Archives/edgar/data/1485894/000119312526425888/d380375d497k.htm', asOf: '2026-11-01' },
            { url: 'https://www.sec.gov/Archives/edgar/data/1485894/000119312526425897/d351504d497k.htm', asOf: '2026-11-01' },
          ],
        },
        tracks: '主动：股票组合 + ELN 内嵌备兑看涨（JEPI→S&P 500；JEPQ→Nasdaq-100）',
        focus: '用期权溢价换月度收入分配，上涨空间部分让渡',
        intro: '两只基金都主动选择股票，最多可将净资产的 20% 投向股票挂钩票据（ELN）。票据内嵌卖出看涨期权的策略，用部分上涨空间换取权利金收入。JEPI 挂钩标普 500，JEPQ 挂钩纳斯达克 100。月度分配金额会变，比较总回报时还要计入净值涨跌。',
        fit: '想要月度现金流、能接受上涨被部分封顶的人。',
        risk: '卖出看涨使上涨空间受限，牛市常显著跑输对应指数；下跌时股票腿仍会亏，缓冲有限；ELN 有交易对手与结构风险；分配水平可变，且总回报可能低于“毛分配率”观感。',
      },
    ],
  },
  {
    id: 'leverage',
    title: '十一、杠杆 / 反向：短线工具，不是长期持有品',
    idea: '每日重置杠杆倍数，路径依赖强。长期持有会因为“波动损耗”偏离指数的倍数收益，应当只作短线工具。项目“宏观温度”页也有“减少杠杆 ETF 比例”的建议。',
    etfs: [
      {
        ticker: 'TQQQ / SQQQ', name: 'ProShares UltraPro QQQ / UltraPro Short QQQ', issuer: 'ProShares',
        verification: {
          checkedAt: '2026-12-17',
          sources: [
            { url: 'https://www.proshares.com/our-etfs/leveraged-and-inverse/tqqq' },
            { url: 'https://www.proshares.com/our-etfs/leveraged-and-inverse/sqqq' },
          ],
        },
        tracks: 'Nasdaq-100 每日 +3x（TQQQ）/ 每日 −3x（SQQQ）；目标按日重置',
        focus: '日内杠杆 / 反向工具，不是长期持有品',
        intro: 'TQQQ 寻求在扣除费用前对应 Nasdaq-100 单日表现的三倍；SQQQ 寻求单日表现的三倍反向（−3x）。都是每日投资目标、每日重置：持有超过一个交易日时，复合路径与波动会使累计收益显著偏离“指数涨跌×3”。同类还有 SOXL/SOXS、UPRO/SPXU 等。',
        fit: '只适合能盯盘、有严格止损纪律的短线交易者。与本书“不盯盘、不预测”的方法相反。',
        risk: '路径依赖与波动损耗：震荡市中即使指数回到原点也可大幅亏损；单日极端行情可使杠杆/反向产品接近归零式回撤；持有越久、波动越大，偏离日目标的幅度通常越大。',
      },
    ],
  },
]

export const ETF_COUNT = ETF_SCHOOLS.reduce((n, s) => n + s.etfs.length, 0)
