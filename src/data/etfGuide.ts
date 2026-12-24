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
    idea: '一次买下几百到几千家公司，赚大盘的平均涨幅。收费最低、最省心，适合当大头。',
    etfs: [
      {
        ticker: 'VOO', name: 'Vanguard S&P 500 ETF', issuer: 'Vanguard',
        verification: { checkedAt: '2026-10-13', sources: [{ url: 'https://www.sec.gov/Archives/edgar/data/36405/000003640526000183/f44783d1.htm', asOf: '2026-04-28' }] },
        tracks: '标普 500 指数（美国大盘 500 家）',
        focus: '美国最大的 500 家公司，一次买齐',
        intro: '追踪标普 500，按市值加权，前十大权重股（苹果、微软、英伟达、亚马逊等）合计占比较高，因此“500 家”实际上明显偏向大型科技。Vanguard 的 2026-04-28 招募说明书列总年度运营费用 0.03%/年（2026-10-13 核验 SEC 原件）。同类产品还有 IVV（iShares）和 SPY（SPDR）。',
        fit: '不想研究公司、想长期拿着的人。可以当大头，每月固定买一点。',
        risk: '大盘跌它就跌，历史上跌掉过一半。钱主要压在几家最大的公司上。',
      },
      {
        ticker: 'VTI', name: 'Vanguard Morningstar Total Stock Market ETF', issuer: 'Vanguard',
        verification: { checkedAt: '2026-10-13', sources: [{ url: 'https://personal1.vanguard.com/pub/Pdf/sp970.pdf', asOf: '2026-07-29' }] },
        tracks: 'Morningstar 美国全市场指数（原 CRSP US Total Market Index；大中小微盘）',
        focus: '美国上市的公司，大小几乎全买',
        intro: '比 VOO 多覆盖了中小微盘，成分数以几千只计，但因为市值加权，实际走势与标普 500 高度接近。2026-04-28 招募说明书列总年度运营费用 0.03%/年；发行人 2026-07-29 补充文件将基金与指数更名为 Morningstar 系列，投资目标与策略保持不变（2026-10-13 核验 Vanguard 原件）。',
        fit: '想一只买下整个美国的人。和 VOO 选一只就行，不用都买。',
        risk: '和 VOO 差不多：大公司占大头，大盘跌它也跌。',
      },
      {
        ticker: 'QQQ', name: 'Invesco QQQ ETF', issuer: 'Invesco',
        verification: { checkedAt: '2026-10-13', sources: [{ url: 'https://www.invesco.com/qqq-etf/en/market-outlook/whats-new-about-qqq.html', asOf: '2025-12-22' }, { url: 'https://www.invesco.com/qqq-etf/en/home.html' }] },
        tracks: '纳斯达克 100 指数（纳斯达克上市的最大 100 家非金融公司）',
        focus: '美国大型科技和成长公司',
        intro: '集中在科技、通信与可选消费，不含金融股。成分少、集中度高，因此长期波动和弹性都大于标普 500。Invesco 于 2025-12-22 公告已转为开放式 ETF，费用率从 0.20% 降至 0.18%/年（2026-10-13 核验发行人官网）。同类还有 QQQM（Invesco，同指数）。',
        fit: '看好科技、受得了大起大落的人。放在大盘基金之外，少买一些。',
        risk: '科技股太集中。2022 年跌得比大盘狠得多。',
      },
      {
        ticker: 'IWM', name: 'iShares Russell 2000 ETF', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/239710/ishares-russell-2000-etf' }] },
        tracks: 'Russell 2000 指数（美国小盘股）',
        focus: '美国的小公司',
        intro: '追踪 Russell 2000，覆盖美国市值靠后的小盘股一篮子。小公司对利率与国内经济更敏感，与大盘科技走势经常错位。',
        fit: '手里都是大公司，想再加点小公司的人。',
        risk: '涨跌通常比大盘大；小公司赚钱不稳，长期不一定比大盘好。',
      },
      {
        ticker: 'DIA', name: 'SPDR Dow Jones Industrial Average ETF Trust', issuer: 'State Street (SPDR)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ssga.com/us/en/intermediary/etfs/funds/spdr-dow-jones-industrial-average-etf-trust-dia' }] },
        tracks: 'Dow Jones Industrial Average（道琼斯工业平均指数，30 只蓝筹，价格加权）',
        focus: '30 家美国老牌大公司',
        intro: '正式产品名是 State Street SPDR Dow Jones Industrial Average ETF Trust，追踪道指价格与收益表现。道指按股价而非市值加权，股价高的公司权重更大；成分仅 30 只，行业结构与市值加权大盘（如标普 500）差别明显。',
        fit: '喜欢老牌大公司、不想太靠科技股的人。',
        risk: '只有 30 家。按股价高低算比重，几只高价股就能带着它走。',
      },
    ],
  },
  {
    id: 'factor',
    title: '二、按规则选股（因子）：多买某一类公司',
    idea: '还是买一大篮子，但按规则多买某一类，比如最近涨得好的、赚钱稳的。有些年份比大盘好，有些年份会明显落后。',
    etfs: [
      {
        ticker: 'SPMO', name: 'Invesco S&P 500 Momentum ETF', issuer: 'Invesco',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.invesco.com/us/en/financial-products/etfs/invesco-sp-500-momentum-etf.html' }] },
        tracks: 'S&P 500 Momentum 指数',
        focus: '追强势：买最近涨得最好的那批大公司',
        intro: '追踪 S&P 500 Momentum：在标普 500 中按动量得分选股，成分按市值与动量得分加权。基金与指数通常在每年 3 月、9 月第三个周五重组再平衡，持仓会随领涨板块轮动换血。同类有 MTUM（iShares，全市场动量）。',
        fit: '相信“涨得好的还会涨”，想比大盘更冲的人。',
        risk: '风向一变，容易买在最高点，跌得比大盘多；半年才换一次股，反应慢。',
      },
      {
        ticker: 'QUAL', name: 'iShares MSCI USA Quality Factor ETF', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/256101/ishares-msci-usa-quality-factor-etf' }] },
        tracks: 'MSCI USA Sector Neutral Quality 指数',
        focus: '挑赚钱多、赚得稳、欠债少的公司',
        intro: '按高净资产收益率、稳定盈利与低负债筛选，并做行业中性约束，避免质量因子变成单一行业押注。',
        fit: '想买“好公司”，又不想自己挑的人。',
        risk: '好公司也可能已经很贵；有些年份会落后大盘。',
      },
      {
        ticker: 'RSP', name: 'Invesco S&P 500 Equal Weight ETF', issuer: 'Invesco',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.invesco.com/us/en/financial-products/etfs/invesco-sp-500-equal-weight-etf.html' }] },
        tracks: 'S&P 500 Equal Weight 指数',
        focus: '还是那 500 家，但每家买一样多',
        intro: '追踪 S&P 500 Equal Weight：成分与市值加权标普 500 相同，但每只权重相等；基金与指数通常季度再平衡、年度重组。结果会抬高标普 500 内相对较小公司的权重，降低少数巨头主导。',
        fit: '担心大盘基金太靠几家巨头的人。',
        risk: '巨头领涨时会落后大盘；中等公司多，遇到坏消息跌得更多。',
      },
    ],
  },
  {
    id: 'dividend',
    title: '三、红利：专挑分红多的公司',
    idea: '专挑分红多或者分红稳的公司。名字里都有“红利”，挑法却不一样，涨跌也差很多。国内和香港的看下一节。',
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
        focus: '分红多、家底也扎实的公司',
        intro: '追踪 Dow Jones U.S. Dividend 100：约 100 只美国高股息股，排除 REIT 等；入选需至少连续 10 年分红，并在股息率靠前的候选里按现金流/负债、ROE、股息率与五年股息增速等财务比率打分。权重为修正市值加权，有个股与行业上限；指数年审、季度再平衡。同类有 VIG（股息增长）、VYM（高股息）、DGRO。',
        fit: '想定期收分红、喜欢稳一点的人。',
        risk: '科技股大涨的年份会长期落后；公司可能减少或停掉分红；大盘跌它也跌。',
      },
      {
        ticker: 'VIG', name: 'Vanguard Dividend Appreciation ETF', issuer: 'Vanguard',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://investor.vanguard.com/investment-products/etfs/profile/vig' }] },
        tracks: 'S&P U.S. Dividend Growers 指数',
        focus: '分红年年增加的公司',
        intro: '追踪 S&P U.S. Dividend Growers：成分是有持续提高分红记录的美国股票；基金采用全复制。强调“分红能增长”而非最高当期股息率，因此当期股息率通常低于纯高股息产品。同类有 DGRO（iShares）。',
        fit: '看重分红会不会变多，不追求现在分得最多的人。',
        risk: '现在分的钱不多，不适合靠它过日子；股市大跌时一样会跌。',
      },
      {
        ticker: 'VYM', name: 'Vanguard High Dividend Yield ETF', issuer: 'Vanguard',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://investor.vanguard.com/investment-products/etfs/profile/vym' }] },
        tracks: 'FTSE High Dividend Yield 指数',
        focus: '美国分红较多的公司',
        intro: '追踪 FTSE High Dividend Yield：筛选预期股息率高于平均的美国普通股，排除 REIT；基金全复制指数权重。相对标普 500 更偏价值与高派息行业，科技权重通常更低。同类有 HDV、DVY。',
        fit: '想多收点分红、喜欢稳一点的人。',
        risk: '分红高有时是因为股价跌惨了；银行、石油公司占得多；科技股大涨时会落后大盘。',
      },
      {
        ticker: 'VYMI', name: 'Vanguard International High Dividend Yield ETF', issuer: 'Vanguard',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://investor.vanguard.com/investment-products/etfs/profile/vymi' }] },
        tracks: 'FTSE All-World ex US High Dividend Yield 指数',
        focus: '美国以外、分红较多的公司',
        intro: '追踪 FTSE All-World ex US High Dividend Yield：覆盖美国之外发达与新兴市场中预期股息率高于平均的公司；基金用抽样近似指数特征。海外分红常被来源国预扣税，到手股息可能低于标称。同类有 IDV、FGD。',
        fit: '已经有美国基金，想再加点别国分红的人。',
        risk: '汇率会影响赚亏；有些国家政策变得快；分红常被当地先扣一道税。',
      },
      {
        ticker: 'SDIV', name: 'Global X SuperDividend ETF', issuer: 'Global X',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.globalxetfs.com/funds/sdiv/' }] },
        tracks: 'Solactive Global SuperDividend 指数（全球最高股息约 100 只，等权）',
        focus: '全世界分红最高的约 100 只，每月发钱',
        intro: '被动追踪 Solactive Global SuperDividend：在全球范围内筛股息率最高、且股息预期至少稳定的约 100 只股票并等权配置，覆盖发达与新兴市场；目标按月分配。发行人明确提示分配中可能含资本返还（return of capital），高分配率不等于高总回报。',
        fit: '只适合懂它风险的人，拿一点点钱试试。',
        risk: '分红特别高，常常是公司出了问题；发的钱里可能有你自己的本金；价格可能一直往下走。',
      },
    ],
  },
  {
    id: 'divlowvol',
    title: '四、红利低波：分红多、又不太晃',
    idea: '挑分红多、股价又不太晃的公司。想法是跌得少一点，代价是涨得也慢。各家规则不同，别混着看。',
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
        focus: '国内分红多、股价又不太晃的公司',
        intro: '指数从中证全指中筛选连续现金分红、股息率较高且波动较低的 50 只证券，按股息率加权。2026 年 12 月 14 日起，股利支付率筛选和个股权重上限规则有调整。563020 也跟踪这条指数，可以比较两只基金的流动性和跟踪误差。',
        fit: '想在国内账户里拿一份稳一点的股票基金的人。',
        risk: '银行、电力、煤炭、交通占得多，成长股大涨时会落后；挑股规则会改；成交价可能比真正值的钱高或低。',
      },
      {
        ticker: '563020', name: '红利低波动 ETF（易方达）', issuer: '易方达基金',
        verification: { checkedAt: '2026-10-13', sources: [{ url: 'https://cdn.efunds.com.cn/owch/data/bulletin/20260626/易方达中证红利低波动交易型开放式指数证券投资基金更新的招募说明书.pdf', asOf: '2026-06-26' }] },
        tracks: '中证红利低波动指数（H30269）',
        focus: '和 512890 买的是同一批股票',
        intro: '跟踪同一指数。发行人 2026-06-26 更新招募说明书第 68 页列年管理费 0.15%、托管费 0.05%，两项合计 0.20%/年，另有交易等实际费用，不能等同全部持有成本（2026-10-13 核验易方达原件）。同指数产品之间的差别主要在费用、规模、流动性与溢折价。',
        fit: '想比一比哪只收费低、好买卖的人。',
        risk: '和 512890 一样。',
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
        focus: '换一套规则挑的国内大公司，也是分红多、较稳',
        intro: '标普从中国 A 股大盘股中选出 50 只高股息、低波动的股票。与 512890 跟踪的中证红利低波动指数相比，候选范围与选股步骤不同，即使名称相似，持仓和收益也会有差异。',
        fit: '想和 512890 比较着选的人。',
        risk: '也集中在银行、煤炭这类老行业；挑股规则和 512890 不同，涨跌会不一样；成交价可能比真正值的钱高或低。',
      },
      {
        ticker: '159545', name: '恒生红利低波 ETF（易方达）', issuer: '易方达基金',
        verification: { checkedAt: '2026-10-13', sources: [{ url: 'https://cdn.efunds.com.cn/owch/data/bulletin/20260910/易方达恒生港股通红利低波动交易型开放式指数证券投资基金更新的招募说明书.pdf', asOf: '2026-09-10' }] },
        tracks: '恒生港股通红利低波动指数（2026-09-14 起使用新名称）',
        focus: '香港上市、分红多、股价较稳的公司',
        intro: '从港股通标的中选出 50 只股息率较高、股价波动相对较低的公司。发行人 2026-09-10 更新招募说明书确认基金与指数自 09-14 更名，按净股息率加权、单股上限 5%；第 67 页列年管理费 0.15%、托管费 0.05%，两项合计 0.20%，另有交易及跨境实际费用（2026-10-13 核验易方达原件）。港股通渠道的红利税口径与 A 股不同。',
        fit: '已有国内红利基金，想再加点港股的人。',
        risk: '港币汇率会影响赚亏；金融和能源公司占得多；分红要交税；港股涨跌比 A 股大。',
      },
      {
        ticker: 'SPHD', name: 'Invesco S&P 500 High Dividend Low Volatility ETF', issuer: 'Invesco',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.invesco.com/us/en/financial-products/etfs/invesco-sp-500-high-dividend-low-volatility-etf.html' }] },
        tracks: 'S&P 500 Low Volatility High Dividend 指数',
        focus: '美国大公司里，分红多又较稳的约 50 只',
        intro: '追踪 S&P 500 Low Volatility High Dividend：约 50 只历史上高股息且低波动的标普 500 成分；基金与指数通常在 1 月、7 月半年度再平衡重组。产品名是 High Dividend Low Volatility，指数正式名把 Low Volatility 放前。通常月度分红。',
        fit: '想要分红、又想少晃一点的人。',
        risk: '地产、水电公司占得多，利息一涨就吃亏；大盘跌时不保证跌得少；大涨时跟不上。',
      },
      {
        ticker: 'SPLV', name: 'Invesco S&P 500 Low Volatility ETF', issuer: 'Invesco',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.invesco.com/us/en/financial-products/etfs/invesco-sp-500-low-volatility-etf.html' }] },
        tracks: 'S&P 500 Low Volatility 指数',
        focus: '美国大公司里，过去一年股价最稳的约 100 只',
        intro: '追踪 S&P 500 Low Volatility：从标普 500 中选出过去 12 个月已实现波动率最低的约 100 只；基金与指数通常在 2/5/8/11 月季度再平衡重组，不按股息筛选。与 USMV 不同：SPLV 是直接按波动排名选股，无额外行业约束。',
        fit: '想让美国股票少晃一点的人。',
        risk: '可能集中在水电、金融、地产；大涨时会落后；过去稳，不代表以后稳。',
      },
      {
        ticker: 'USMV', name: 'iShares MSCI USA Min Vol Factor ETF', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/239695/ishares-msci-usa-minimum-volatility-etf' }] },
        tracks: 'MSCI USA Minimum Volatility 指数',
        focus: '一篮子整体较稳的美国股票',
        intro: '追踪以降低整体波动为目标构建的美国股票指数，并非固定押某一防御行业。行业权重随优化结果变化，勿按某一时点板块占比外推。',
        fit: '怕大跌、想少晃一点的人。',
        risk: '大涨时常落后大盘；过去稳，不代表以后稳。',
      },
      {
        ticker: 'ACWV', name: 'iShares MSCI Global Min Vol Factor ETF', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/239605/ishares-msci-global-min-vol-factor-etf' }] },
        tracks: 'MSCI All Country World Minimum Volatility 指数（净回报）',
        focus: '一篮子整体较稳的全球股票',
        intro: '正式名称为 Global Min Vol Factor；基准仍是 MSCI ACWI 最小波动率（净回报）。在全球股票中构建整体波动更低的组合，美国通常占较大比重，并分散到日本及新兴市场等。',
        fit: '想用一只基金买全世界、又想少晃一点的人。',
        risk: '美国还是占大头；汇率会影响赚亏；大涨时跟不上。',
      },
      {
        ticker: 'EFAV', name: 'iShares MSCI EAFE Min Vol Factor ETF', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/239626/ishares-msci-eafe-min-vol-factor-etf' }] },
        tracks: 'MSCI EAFE Minimum Volatility 指数（净回报）',
        focus: '欧洲、日本等地较稳的股票，不含美国和加拿大',
        intro: '覆盖欧洲、日本、澳洲等 EAFE 市场的低波动组合，不含美国与加拿大。与高股息国际产品选股逻辑不同。',
        fit: '想在美国之外加点稳一些的股票的人。',
        risk: '汇率会影响赚亏；欧洲、日本经济不好它也跌；不保证跌得少。',
      },
    ],
  },
  {
    id: 'theme',
    title: '五、主题行业：只买一条产业链',
    idea: '只买一条产业链，比如芯片、存储。涨得猛，跌得也猛，只适合少买一点。',
    etfs: [
      {
        ticker: 'MAGS', name: 'Roundhill Magnificent Seven ETF', issuer: 'Roundhill Investments',
        verification: { checkedAt: '2026-10-13', sources: [{ url: 'https://www.roundhillinvestments.com/assets/pdfs/MAGS_Summary_Prospectus.pdf', asOf: '2026-04-30' }, { url: 'https://www.roundhillinvestments.com/etf/mags/' }] },
        tracks: 'Magnificent Seven（七巨头）等权',
        focus: '美国七家科技巨头，一次买齐',
        intro: '提供 Alphabet、亚马逊、苹果、Meta、微软、英伟达、特斯拉七家公司的等权敞口，按季度再平衡，主要通过掉期、远期合约及股票持仓实现，并非仅直接持有七只股票。2026-04-30 招募说明书列管理费 0.29%、总年度运营费用 0.30%（含间接基金费用 0.01%）；2026-10-13 核验。2023-04-11 上市。相比 QQQ 更集中；等权使较小公司的权重高于市值加权组合。',
        fit: '就想买这七家、又懒得自己调比例的人。',
        risk: '只有七家，一家出事影响就很大；和 VOO、QQQ 里的公司重复，一起买会压得更重。',
      },
      {
        ticker: 'SOXX', name: 'iShares Semiconductor ETF', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/239705/ishares-semiconductor-etf' }] },
        tracks: 'NYSE Semiconductor 指数',
        focus: '芯片公司：设计、制造、造设备的',
        intro: '追踪 NYSE Semiconductor 指数，覆盖半导体与半导体设备公司。成分与权重会变；与同主题产品（如 SMH）的集中度差异要以最新持仓为准，不宜固定成“一定更分散”。',
        fit: '看好芯片的人，只拿一小部分钱买。',
        risk: '只有一个行业。芯片好几年、差几年，差的时候跌得很深；AI 花钱一减少，它先跌。',
      },
      {
        ticker: 'SMH', name: 'VanEck Semiconductor ETF', issuer: 'VanEck',
        verification: { checkedAt: '2026-10-13', sources: [{ url: 'https://www.vaneck.com/us/en/investments/semiconductor-etf-smh/' }] },
        tracks: 'MVIS US Listed Semiconductor 25 指数',
        focus: '最大的几家芯片公司，更集中',
        intro: '跟踪 25 只美国上市半导体龙头的指数，发行人 2026-10-09 持仓包含股票与现金等共 26 项，英伟达占 19.60%、台积电 ADR 占 9.26%。VanEck 当前产品页列总费用率 0.35%/年，未单列费率生效日（2026-10-13 核验发行人官网）。',
        fit: '只想买芯片龙头、受得了大跌的人。',
        risk: '英伟达、台积电占得很多，它们一跌整只就跌，比 SOXX 更集中。',
      },
      {
        ticker: 'DRAM', name: 'Roundhill Memory ETF', issuer: 'Roundhill Investments',
        verification: { checkedAt: '2026-10-13', sources: [{ url: 'https://www.roundhillinvestments.com/etf/dram/' }] },
        tracks: '全球存储芯片与存储设备公司',
        focus: '做存储芯片和硬盘的公司',
        intro: '主动管理的全球存储主题 ETF，覆盖 HBM、DRAM、NAND 与存储设备。发行人页面 2026-09-30 主要敞口包括美光、三星、SK 海力士、CXMT 与希捷；费用率 0.65%/年、上市日 2026-04-02（2026-10-13 核验）。当日可访问页面未返回完整持仓数量及权重，旧“约 9 只、前三各四分之一”不再作为当前持仓快照。',
        fit: '明确看好存储的人，只拿很少的钱买。',
        risk: '2026 年 4 月才上市，历史太短；存储芯片涨价跌价很猛，东西多了，价格和股价一起跌；还有汇率影响。',
      },
      {
        ticker: 'XLK', name: 'State Street Technology Select Sector SPDR ETF', issuer: 'State Street (SPDR)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ssga.com/us/en/intermediary/etfs/funds/the-technology-select-sector-spdr-fund-xlk' }] },
        tracks: 'Technology Select Sector Index（标普 500 信息技术板块）',
        focus: '美国大型科技公司',
        intro: '追踪 Technology Select Sector Index，成分取自标普 500 中归入信息技术的公司（硬件与外围、软件、通信设备、半导体、IT 服务、电子元件等）。Select Sector SPDR 系列对应标普 500 全部十一只板块指数，同系列还有 XLC、XLE、XLF、XLV、XLI、XLY、XLP、XLU、XLB、XLRE 等。',
        fit: '想单独多买一点科技的人。',
        risk: '只有一个行业，几家最大的公司占大头；看错了跌得比大盘多。',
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
        focus: '由基金经理挑的高风险创新公司',
        intro: '不跟踪指数。按 2026-11-30 Summary Prospectus：正常情况下至少 80% 资产投向与“颠覆式创新”相关的国内外股票；主题覆盖基因组、自动化/制造、能源转型、人工智能、下一代互联网、区块链与金融科技等。持仓集中、换手与波动通常很高。',
        fit: '只拿很少的钱，赌新技术的人。',
        risk: '全靠基金经理的眼光；股票少又猛，曾经跌得非常深。',
      },
    ],
  },
  {
    id: 'global',
    title: '六、全球和其他国家：不只买美国',
    idea: '不把钱全放在美国。可以买全世界，也可以只买美国以外的市场，它们和美国不会每次都一起涨跌。',
    etfs: [
      {
        ticker: 'VT', name: 'Vanguard Total World Stock ETF', issuer: 'Vanguard',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://investor.vanguard.com/investment-products/etfs/profile/vt' }] },
        tracks: 'FTSE Global All Cap 指数',
        focus: '一只买下全世界，包括美国',
        intro: '追踪 FTSE Global All Cap：市值加权覆盖全球大中小盘，含发达与新兴市场；基金用抽样近似指数。北美通常占六成上下，其余为欧洲、亚太与新兴市场，权重随市值变化，勿按某一时点外推。',
        fit: '只想买一只、什么都不想管的人。',
        risk: '美国还是占六成左右；汇率会影响赚亏；全世界一起跌时它也大跌。',
      },
      {
        ticker: 'VXUS', name: 'Vanguard Total International Stock ETF', issuer: 'Vanguard',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://investor.vanguard.com/investment-products/etfs/profile/vxus' }] },
        tracks: 'FTSE Global All Cap ex US 指数',
        focus: '美国以外的全世界',
        intro: '追踪 FTSE Global All Cap ex US：覆盖美国之外发达与新兴市场的大中小盘；被动指数方法。常与 VOO / VTI 搭配补足海外敞口。欧洲与亚太通常权重大，新兴市场也占可观比重，具体以最新持仓为准。',
        fit: '已经有美国基金，想再加点别国的人。',
        risk: '汇率会影响赚亏；有些国家政策变得快；过去长期不一定比美国好，加了也不保证多赚。',
      },
      {
        ticker: 'VWO', name: 'Vanguard FTSE Emerging Markets ETF', issuer: 'Vanguard',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://investor.vanguard.com/investment-products/etfs/profile/vwo' }] },
        tracks: 'FTSE Emerging Markets All Cap China A Inclusion 指数',
        focus: '发展中国家的股票，包括中国、巴西',
        intro: '正式基准是 FTSE Emerging Markets All Cap China A Inclusion（市值加权大中小盘，含中国 A 股纳入规则），不是简称里的笼统 “Emerging Markets”。发行人示例国家含中国、巴西、台湾、南非等。同类 EEM/IEMG 用 MSCI，对韩国、台湾、A 股权重定义不同，持仓会差一截。',
        fit: '看好发展中国家、受得了大起大落的人。',
        risk: '政策、汇率变化大；少数几个国家就能带着它走。',
      },
      {
        ticker: 'KWEB', name: 'KraneShares CSI China Internet ETF', issuer: 'KraneShares',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://kraneshares.com/kweb/' }] },
        tracks: 'CSI Overseas China Internet Index（中证海外中国互联网指数，自由流通市值加权）',
        focus: '在海外上市的中国互联网公司',
        intro: '追踪中证海外中国互联网指数：成分是主营互联网及相关技术的中国公司，在港交所、纳斯达克或纽交所交易，按自由流通市值加权。持仓以港股与美股 ADR 为主，龙头权重会随市值变化，勿把某一时点名单当永久结构。同类有 MCHI（全中国）、FXI（中国大盘）等，口径不同。',
        fit: '看好中国互联网公司的人。',
        risk: '政策和国际关系一变就大涨大跌；很多公司的股权结构比较特殊，法律上有不确定。',
      },
    ],
  },
  {
    id: 'cn',
    title: '七、国内账户能买的常见基金',
    idea: '用国内股票账户就能直接买的基金。买之前先在行情软件里看“溢价”：价格比它真正值的钱贵了多少，贵得多就先别买。',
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
        focus: '国内 300 家大公司',
        intro: '用完全复制法跟踪沪深 300。指数按流动性和总市值等条件选取 300 只代表性证券，权重随调整市值变化。159919 和 510310 等产品也跟踪沪深 300，比较时可关注成交价差与跟踪误差。',
        fit: '想在国内买一只大盘基金当大头的人。',
        risk: '国内股市跌它就跌；大公司占大头；成交价可能比真正值的钱高或低一点。',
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
        focus: '国内中等大小的 500 家公司',
        intro: '中证 500 先剔除沪深 300 样本和过去一年日均总市值排名前 300 的证券，再按流动性和市值等条件选出 500 只。它能补充大盘股以外的市场表现，仍有明确的规模与流动性门槛。',
        fit: '已经有沪深 300，想再加点中等公司的人。',
        risk: '涨跌通常比沪深 300 大；成交价可能比真正值的钱高或低一点。',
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
        focus: '创业板里有代表性的 100 家公司',
        intro: '主要采用完全复制法，跟踪深交所创业板的 100 只代表性证券。根据易方达公告，2026 年 12 月 14 日起，指数单只样本股的权重上限从 20% 逐步调至 15%。上限降低后，仍要关注前几大持仓的集中度。',
        fit: '看好国内成长公司、受得了大起大落的人。',
        risk: '涨跌很大；前几家公司占得多，一家出事就受影响。',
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
        focus: '在国内账户里买美国科技股',
        intro: '国泰纳斯达克 100 ETF 通过 QDII 投资境外市场，业绩比较基准为经汇率调整的纳斯达克 100 指数总收益率。即使美股指数不变，汇率和场内溢价的变化也会影响人民币持有收益。',
        fit: '没有海外账户、想买美国科技股的人。',
        risk: '买的人多时，价格会比它真正值的钱贵一截；这一截一缩回去，就算美股涨了你也可能亏。',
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
        focus: '在国内账户里买黄金',
        intro: '华安黄金 ETF 主要投资上海黄金交易所的黄金现货合约，以 Au99.99 为基础衡量国内黄金现货价格收益率。与跟踪海外金价的产品比较时，需要同时考虑人民币汇率、境内外价差与交易时段。',
        fit: '想放一点黄金、分散股票风险的人。',
        risk: '黄金不生利息，只能靠涨价；美元和利率一变就会波动。',
      },
    ],
  },
  {
    id: 'bond',
    title: '八、债券和现金：平时更稳的那一份',
    idea: '把钱借给政府或公司，收利息。平时比股票稳，股市大跌时常能垫一垫。但 2022 年股票和债券一起跌过。',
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
        focus: '美国信用好的各种债券，一次买齐',
        intro: '两者都覆盖国债、机构债、投资级公司债与 MBS 等投资级美元债市场，久期中等，是常见债券底仓。BND 追踪 Bloomberg U.S. Aggregate Float Adjusted（流通量调整版），AGG 追踪 Bloomberg US Aggregate Bond Index。两者都通过抽样匹配指数的久期、信用质量和行业分布。指数名称接近但并不完全相同，久期与持仓权重会有细差。',
        fit: '想股票、债券各放一些的人。',
        risk: '利率上升时会跌；2022 年股票和债券一起跌过，不是每次都能垫底。',
      },
      {
        ticker: 'TLT', name: 'iShares 20+ Year Treasury Bond ETF', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/239454/ishares-20+-year-treasury-bond-etf' }] },
        tracks: 'ICE US Treasury 20+ Year Bond 指数（剩余期限约 20 年以上的美国国债）',
        focus: '美国政府借 20 年以上的债',
        intro: '追踪 ICE 美国 20 年期以上国债指数，持仓几乎全是美国国债。久期长，价格对利率变化极为敏感。',
        fit: '认为利率会降、受得了大跌的人。',
        risk: '利率上升时跌得很深，有时不比股票少；股市跌时也不保证能涨。',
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
        focus: '美国政府几个月就还的短债，和现金差不多',
        intro: '都是短端美债工具，价格波动远小于中长期债。SGOV 追踪 ICE 0–3 个月美国国债证券指数；BIL 正式名含 Bloomberg，追踪 Bloomberg 1–3 Month U.S. Treasury Bill Index（剩余期限约 1–3 个月的国债票据）。久期都以月计，收益主要跟随短端利率。',
        fit: '暂时不用、等着以后买股票的钱。',
        risk: '降息以后利息会变少；它不是银行存款，没有存款保险。',
      },
    ],
  },
  {
    id: 'commodity',
    title: '九、黄金、白银、比特币：放一点用来分散',
    idea: '黄金、白银、比特币。它们不生利息，只能靠涨价赚钱；和股票不太一起涨跌，放一点用来分散。',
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
        focus: '背后存着真金条的黄金基金',
        intro: '两者都是持有金条的商品信托，目标反映金价表现并扣除信托费用，不是开放式股票指数 ETF。GLD 和 IAU 均采用伦敦下午金价作为定价参考。份额流动性与规模不同，但结构同类：无股票分红现金流。',
        fit: '想放一点黄金的人。',
        risk: '黄金不生利息，只能靠涨价；美元和利率一变就会波动；每年还要扣一点费用。',
      },
      {
        ticker: 'SLV', name: 'iShares Silver Trust', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/239855/ishares-silver-trust' }] },
        tracks: '信托持有实物白银；参考基准 LBMA Silver Price',
        focus: '背后存着白银的基金',
        intro: '结构是持有白银的商品信托（非开放式股票指数基金），目标反映白银价格表现，参考 LBMA 白银定价。白银兼具工业与投机需求，波动通常大于黄金。',
        fit: '看好白银、受得了大起大落的人。',
        risk: '不生利息，涨跌比黄金大得多；工厂用得少了也会跌。',
      },
      {
        ticker: 'IBIT', name: 'iShares Bitcoin Trust ETF', issuer: 'iShares (BlackRock)',
        verification: { checkedAt: '2026-12-17', sources: [{ url: 'https://www.ishares.com/us/products/333011/ishares-bitcoin-trust-etf' }] },
        tracks: '信托持有比特币；基准 CME CF Bitcoin Reference Rate - New York Variant',
        focus: '用股票账户买比特币',
        intro: '结构为持有比特币的信托型交易产品，目标反映比特币价格，基准为 CME CF Bitcoin Reference Rate - New York Variant；2024-01-05 成立，不派息。同类还有 FBTC（Fidelity）等。',
        fit: '想买比特币、受得了腰斩的人，只拿很少的钱。',
        risk: '涨跌极大，不生利息；各国管的规矩可能会变。',
      },
    ],
  },
  {
    id: 'income',
    title: '十、每月发钱的（备兑）：大涨时赚得少',
    idea: '一边拿着股票，一边把“以后大涨的那部分”提前卖掉，换成每月的现金。大涨时赚得少，大跌时照样亏。',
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
        focus: '每月发钱，但股票大涨时赚不到全部',
        intro: '两只基金都主动选择股票，最多可将净资产的 20% 投向股票挂钩票据（ELN）。票据内嵌卖出看涨期权的策略，用部分上涨空间换取权利金收入。JEPI 挂钩标普 500，JEPQ 挂钩纳斯达克 100。月度分配金额会变，比较总回报时还要计入净值涨跌。',
        fit: '想每月收现金、不在乎少赚一点的人。',
        risk: '大涨时明显落后大盘；大跌时照样亏；每月发多少不固定，发得多不等于赚得多。',
      },
    ],
  },
  {
    id: 'leverage',
    title: '十一、加倍和反向（杠杆）：不要长期拿',
    idea: '每天把涨跌放大两三倍，或者反着涨跌。市场来回晃，拿久了自己就会亏掉一截，不要长期拿。',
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
        focus: '每天放大涨跌、或者反着涨跌的工具',
        intro: 'TQQQ 寻求在扣除费用前对应 Nasdaq-100 单日表现的三倍；SQQQ 寻求单日表现的三倍反向（−3x）。都是每日投资目标、每日重置：持有超过一个交易日时，复合路径与波动会使累计收益显著偏离“指数涨跌×3”。同类还有 SOXL/SOXS、UPRO/SPXU 等。',
        fit: '只适合整天盯盘、亏了马上走的人。和本站“不盯盘、不预测”的做法相反。',
        risk: '市场来回晃几次，就算回到原位你也会亏；一天大跌可能亏掉大半；拿得越久偏得越多。',
      },
    ],
  },
]

export const ETF_COUNT = ETF_SCHOOLS.reduce((n, s) => n + s.etfs.length, 0)
