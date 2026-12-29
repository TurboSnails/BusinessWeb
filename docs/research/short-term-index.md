# 短线策略分类总览

短线研究最新编号 L-414 · 125 组策略 · 247 个研究编号 · 246 份主文档 · 10 份复核明细 · 199 张交互图。L-178 与 L-179 共用一份报告。

[策略组表](short-term-groups.csv) · [逐项研究明细](short-term-studies.csv) · [研究登记簿](LEDGER.md)

先看回测结论，再查相同持有期的收益。每组首篇报告提供展示指标，随后列出变体和复核。观察中仅供跟踪，仍需验证。组别结论不能代替每条规则的检验结果。

|市场|观察中|有收益但未过线|亏损或落后|合计|
|---|---:|---:|---:|---:|
|[A 股选股](#market-0)|2|20|24|46|
|[可转债](#market-1)|3|9|8|20|
|[基金与指数](#market-2)|2|7|5|14|
|[期货期权](#market-3)|3|2|7|12|
|[现金管理](#market-4)|1|0|3|4|
|[海外市场](#market-5)|0|10|19|29|
|全部|11|48|66|125|

## 观察中的策略

- [春节六日做多中证 500、做空沪深 300](short-term-cny-spread-2026-12-26/RESULTS.md) · 期货期权 · 每次净均 · 各一手 +28,511 元
- [闲置现金午后做一天期逆回购](short-term-repo-clock-2026-12-26/RESULTS.md) · 现金管理 · 每 10 万元每年多得 约 150 元
- [正股封板后暂卖低溢价转债](short-term-cb-exit-2026-12-27/RESULTS.md) · 可转债 · 原持仓年均增益 +2.08 个百分点
- [BTC 高资金费时买现货、卖等量永续合约](short-term-funding-2026-12-27/RESULTS.md) · 期货期权 · 10 日净均 +0.265%
- [BTC 高资金费时用现货抵押、卖出币本位永续](short-term-inverse-carry-2026-12-28/RESULTS.md) · 期货期权 · 10 日净均 +0.216%
- [信用申购可转债，中签后首日开盘卖](short-term-cb-lottery-2026-12-28/RESULTS.md) · 可转债 · 每次申购期望净额 +6.69 元
- [已有持仓申购科创板新股，上市首日开盘卖](short-term-ipo-2026-12-28/RESULTS.md) · A 股选股 · 每次申购期望净额 +78.49 元
- [跨境 ETF 提示溢价后，跳过五日交易](short-term-qdii-gap-2026-12-28/RESULTS.md) · 基金与指数 · 513520 每次平均避损 +0.903 个百分点
- [已有正股时优先配债，上市首日开盘卖](short-term-cb-entitlement-2026-12-28/RESULTS.md) · 可转债 · 每次遇到发行的净增量 +172.24 元
- [跨境 ETF 三天前溢价达到 3% 时跳过五日交易](short-term-qdii-stale-2026-12-29/RESULTS.md) · 基金与指数 · 513520 每次平均避损 +0.626 个百分点
- [分红持仓满月后再卖一个交易日](short-term-dividend-clock-2026-12-29/RESULTS.md) · A 股选股 · 高派息组晚卖平均增量 +52.21 基点

## 同期限收益排名

只比较各组展示规则的扣费后平均收益。不同市场、样本和成本假设仍有差异。金额、年化和相对基准的差额另见各组。

### 持有 5 日

|名次|平均净收益|策略组|回测结论|
|---:|---:|---|---|
|1|+1.957%|[月末五天买当月新转债](short-term-cb-index-2026-12-25/RESULTS.md)|有收益但未过线|
|2|+1.758%|[转股开始前买折价转债](short-term-cb-convert-2026-12-25/RESULTS.md)|有收益但未过线|
|3|+1.656%|[买入调入中证 500 的股票](short-term-rebalance-2026-12-26/RESULTS.md)|有收益但未过线|
|4|+1.51%|[全市场急跌后买创业板 ETF](short-term-shock-etf-2026-12-25/RESULTS.md)|有收益但未过线|
|5|+1.289%|[公告不提前赎回后买转债](short-term-cb-decisions-2026-12-25/RESULTS.md)|有收益但未过线|
|6|+1.148%|[台股阴缩阳放后买入](short-term-tw-flow-2026-12-26/RESULTS.md)|有收益但未过线|
|7|+0.75%|[美股行业分化时买弱势行业](short-term-dispersion-2026-12-25/RESULTS.md)|有收益但未过线|
|8|+0.281%|[美联储两次议息之间，偶数周买宽基 ETF](short-term-etf-2026-12-29/RESULTS.md)|有收益但未过线|
|9|+0.137%|[公募 REITs 战略配售份额解禁后买入五日](short-term-reit-supply-2026-12-29/RESULTS.md)|有收益但未过线|
|10|+0.12%|[美债一级交易商获配偏高，交割后买国债 ETF](short-term-auction-us-2026-12-29/RESULTS.md)|亏损或落后|
|11|+0.03%|[VIX 上升、VVIX 下降后买标普 500 ETF](short-term-vvix-2026-12-27/RESULTS.md)|亏损或落后|
|12|-0.05%|[VIX 期货升水时买反向波动率 ETF](short-term-vx-curve-2026-12-27/RESULTS.md)|亏损或落后|
|13|-0.06%|[分红期间暂停转股首日买入深市可转债](short-term-cb-pause-2026-12-27/RESULTS.md)|亏损或落后|
|14|-0.188%|[跟随大宗交易和北向资金](short-term-absorption-2026-12-26/RESULTS.md)|亏损或落后|
|15|-0.264%|[回售申报首日买可转债](short-term-cb-put-2026-12-27/RESULTS.md)|亏损或落后|
|16|-0.278%|[现金分红除息后次日买入](short-term-ex-cash-2026-12-27/RESULTS.md)|亏损或落后|
|17|-0.288%|[转债减持、评级与付息事件](short-term-cb-holder-2026-12-26/RESULTS.md)|亏损或落后|
|18|-0.604%|[阴线缩量、阳线放量后买入](short-term-volume-2026-12-25/RESULTS.md)|亏损或落后|
|19|-0.811%|[缩量二次探底与放量后回踩](short-term-troughs-2026-12-25/RESULTS.md)|亏损或落后|
|20|-1.233%|[台股投信净买入金额前五名](short-term-taiwan-flow-2026-12-28/RESULTS.md)|亏损或落后|

### 持有 10 日

|名次|平均净收益|策略组|回测结论|
|---:|---:|---|---|
|1|+3.03%|[港股利润改善且公告后高开](short-term-gap-hk-2026-12-25/RESULTS.md)|有收益但未过线|
|2|+2.39%|[第二次延期回复年报问询函后买入](short-term-annual-letter-2026-12-27/RESULTS.md)|有收益但未过线|
|3|+1.81%|[A 股净利改善、财报公布后高开走强](short-term-events-2026-12-25/RESULTS.md)|有收益但未过线|
|4|+1.69%|[业绩预告上调、下调与阴缩阳放](short-term-revision-2026-12-28/RESULTS.md)|有收益但未过线|
|5|+1.147%|[调查公告后买相对抗跌股](short-term-inquiry-2026-12-25/RESULTS.md)|有收益但未过线|
|6|+0.97%|[新转债上市第二天收盘买入](short-term-newcb-2026-12-25/RESULTS.md)|有收益但未过线|
|7|+0.9%|[首发原股东解禁后买入](short-term-unlock-2026-12-25/RESULTS.md)|有收益但未过线|
|8|+0.647%|[送转预披露、现金分红与阴缩阳放](short-term-stock-distribution-2026-12-28/RESULTS.md)|有收益但未过线|
|9|+0.616%|[行政处罚决定、事先告知与阴缩阳放](short-term-penalty-2026-12-29/RESULTS.md)|有收益但未过线|
|10|+0.523%|[诉讼和解、撤诉、判决与阴缩阳放](short-term-litigation-2026-12-28/RESULTS.md)|有收益但未过线|
|11|+0.327%|[基金公司短期回访与阴缩阳放](short-term-fund-return-2026-12-29/RESULTS.md)|有收益但未过线|
|12|+0.265%|[BTC 高资金费时买现货、卖等量永续合约](short-term-funding-2026-12-27/RESULTS.md)|观察中|
|13|+0.252%|[药品通过一致性评价后次日买入](short-term-drug-2026-12-27/RESULTS.md)|有收益但未过线|
|14|+0.216%|[BTC 高资金费时用现货抵押、卖出币本位永续](short-term-inverse-carry-2026-12-28/RESULTS.md)|观察中|
|15|+0.202%|[股东承诺不减持、自愿锁定与阴缩阳放](short-term-lockup-promise-2026-12-28/RESULTS.md)|有收益但未过线|
|16|+0.159%|[员工持股计划进展与阴缩阳放](short-term-esop-progress-2026-12-28/RESULTS.md)|有收益但未过线|
|17|+0.084%|[股权激励授予公告后买入](short-term-grants-2026-12-27/RESULTS.md)|有收益但未过线|
|18|+0.076%|[H 股领涨、A 股补涨与阴缩阳放](short-term-ah-lead-2026-12-28/RESULTS.md)|有收益但未过线|
|19|+0.072%|[BTC 季度合约溢价超 36 基点时买现货、卖期货](short-term-quarterly-2026-12-27/RESULTS.md)|有收益但未过线|
|20|+0.057%|[高管辞职、接任安排与阴缩阳放](short-term-executives-2026-12-28/RESULTS.md)|有收益但未过线|
|21|+0.031%|[股东补充质押公告后买入](short-term-pledge-2026-12-27/RESULTS.md)|有收益但未过线|
|22|-0.006%|[收到政府补助后买入](short-term-subsidy-2026-12-27/RESULTS.md)|亏损或落后|
|23|-0.051%|[BTC 跨平台做空高费率永续、做多低费率永续](short-term-perp-gap-2026-12-27/RESULTS.md)|亏损或落后|
|24|-0.058%|[BTC、ETH 季度与永续合约的十日价差](short-term-perp-quarter-2026-12-28/RESULTS.md)|亏损或落后|
|25|-0.102%|[一月业绩预增公告后跟买](short-term-preview-2026-12-27/RESULTS.md)|亏损或落后|
|26|-0.214%|[投产、试生产、复产与阴缩阳放](short-term-production-2026-12-28/RESULTS.md)|亏损或落后|
|27|-0.254%|[中标候选公示后次日开盘买入](short-term-award-2026-12-27/RESULTS.md)|亏损或落后|
|28|-0.414%|[减持结束或卖压缓解后买入](short-term-sale-stop-2026-12-26/RESULTS.md)|亏损或落后|
|29|-0.419%|[跟随公司回购和股东增持](short-term-first-buy-2026-12-25/RESULTS.md)|亏损或落后|
|30|-0.433%|[业绩说明会记录披露与阴缩阳放](short-term-visits-2026-12-28/RESULTS.md)|亏损或落后|
|31|-0.715%|[龙虎榜总榜与机构同时净买后跟单](short-term-seats-2026-12-27/RESULTS.md)|亏损或落后|
|32|-0.75%|[停牌期间同行上涨，买入复牌两日仍落后的股票](short-term-resume-2026-12-27/RESULTS.md)|亏损或落后|
|33|-1.254%|[定增终止、获批与阴缩阳放](short-term-seo-stop-2026-12-28/RESULTS.md)|亏损或落后|
|34|-2.097%|[ST 摘帽后次日买入](short-term-uncap-2026-12-27/RESULTS.md)|亏损或落后|
|35|-2.274%|[股票异动公告、急跌反弹与急涨延续](short-term-abnormal-2026-12-28/RESULTS.md)|亏损或落后|
|36|-2.351%|[港股盈喜和盈利预警后买入](short-term-hk-disclosure-2026-12-27/RESULTS.md)|亏损或落后|
|37|-2.569%|[并购重组过会与未获通过后的复牌交易](short-term-merger-vote-2026-12-28/RESULTS.md)|亏损或落后|
|38|-3.746%|[控股股东协议转让价高于市价后跟买](short-term-transfer-2026-12-27/RESULTS.md)|亏损或落后|

<a id="market-0"></a>

## A 股选股（46 组）

### 已有持仓申购科创板新股，上市首日开盘卖

**观察中** · 每次申购期望净额 +78.49 元

注册制打新，假定已有权限和沪市日均合格持仓 10 万元。2019 年至 2023 年 10 月共 562 次，期望中 3.39 签，备 1 万元仍有 85.49% 的概率要补款。2022 年起每次期望 31.18 元，每次计 1 元时间成本后，模拟单户合计净亏 45.52%。只中一只新股的账户中，28.26% 净亏。全部账户中 22.13% 曾在同一只股票上缴款超万元且首开破发。假定随时能补款，不含底仓盈亏。创业板全申购和两板单签限额均未过线。

- [L-362 注册制打新与单户缴款](short-term-ipo-2026-12-28/RESULTS.md) · [方案](short-term-ipo-2026-12-28/PLAN.md) · [交互图](short-term-ipo-2026-12-28/viewer.html)
- [L-404 打新只中一只会亏吗，大额缴款与破发会同时出现吗？](short-term-ipo-risk-2026-12-29/RESULTS.md) · [方案](short-term-ipo-risk-2026-12-29/PLAN.md) · [交互图](short-term-ipo-risk-2026-12-29/viewer.html)

### 分红持仓满月后再卖一个交易日

**观察中** · 高派息组晚卖平均增量 +52.21 基点

仅单次派息率至少 3% 的已有持仓过线。711 个原定卖出日平均少缴红利税 50.89 基点，7.56% 的单笔情景少拿超过市值的 2%。20 万元十仓按固定日程建仓，四种安排年均增量为 6.36 至 64.82 元，每年中位数均为零。分批持仓模拟中，卖单只有一半能节税时增量为 26.88 基点，旧仓先卖时仅 1.48 基点。

- [L-385 分红持仓满月后再卖](short-term-dividend-clock-2026-12-29/RESULTS.md) · [方案](short-term-dividend-clock-2026-12-29/PLAN.md) · [交互图](short-term-dividend-clock-2026-12-29/viewer.html)
- [L-386 固定日程持仓遇到满月节税的频率](short-term-dividend-frequency-2026-12-29/RESULTS.md) · [方案](short-term-dividend-frequency-2026-12-29/PLAN.md) · [交互图](short-term-dividend-frequency-2026-12-29/viewer.html)
- [L-393 高派息股满月延卖，分批持仓实际能省多少税](short-term-dividend-fifo-2026-12-29/RESULTS.md) · [方案](short-term-dividend-fifo-2026-12-29/PLAN.md)

### 基金公司短期回访与阴缩阳放

**有收益但未过线** · 10 日净均 +0.327%

同名基金公司在 7 至 90 天内再次调研，披露后开盘买入。1,416 个信号日，剔除 2015 年净均降至 −0.074%。同日回访股内，阴缩阳放组落后 0.417 个百分点。六项均未过线。

- [L-387 基金公司短期回访与阴缩阳放](short-term-fund-return-2026-12-29/RESULTS.md) · [方案](short-term-fund-return-2026-12-29/PLAN.md) · [交互图](short-term-fund-return-2026-12-29/viewer.html)

### 行政处罚决定、事先告知与阴缩阳放

**有收益但未过线** · 10 日净均 +0.616%

正式决定组 177 个信号日中 73 天盈利，净均 +0.616%，去最佳五天 −0.488%。最大一笔贡献约 83% 账户利润，持有期间另有扭亏预告。事先告知组净均 −0.199%。叠加阴缩阳放后两组均亏损。

- [L-382 行政处罚事先告知与正式决定后的十日收益](short-term-penalty-2026-12-29/RESULTS.md) · [方案](short-term-penalty-2026-12-29/PLAN.md) · [交互图](short-term-penalty-2026-12-29/viewer.html)

### 员工持股计划进展与阴缩阳放

**有收益但未过线** · 10 日净均 +0.159%

披露已买入后，343 个信号日净均落后同行 0.537 个百分点。叠加阴缩阳放后净均 −1.190%，后续增购率与无形态组相差 −0.47 个百分点。尚未买入且出现形态时净均 +5.381%，仅 38 天，去最佳十天转负。

- [L-376 员工持股计划进展与阴缩阳放](short-term-esop-progress-2026-12-28/RESULTS.md) · [方案](short-term-esop-progress-2026-12-28/PLAN.md) · [交互图](short-term-esop-progress-2026-12-28/viewer.html)

### 诉讼和解、撤诉、判决与阴缩阳放

**有收益但未过线** · 10 日净均 +0.523%

和解或调解组 138 个信号日，十日净均 +0.523%，落后同行毛均 0.793 个百分点。百万元模拟账户赚 4,986 元，扣去最大单后亏 609 元，晚一天亏 8,999 元。叠加阴缩阳放后仅 12 天，净均 −3.033%。

- [L-358 诉讼和解、撤诉和判决披露后的十日收益](short-term-litigation-2026-12-28/RESULTS.md) · [方案](short-term-litigation-2026-12-28/PLAN.md) · [交互图](short-term-litigation-2026-12-28/viewer.html)

### 业绩预告上调、下调与阴缩阳放

**有收益但未过线** · 10 日净均 +1.69%

上调组 212 个信号日，十日净均 +1.690%。百万元模拟账户赚 93,107 元，扣除贡献最大的五个信号日后剩 9,865 元。下调叠加事前阴缩阳放净均 +3.612%，仅 27 天，落后同行 0.728 个百分点。入池均为深市。

- [L-348 业绩预告上调、下调与阴缩阳放](short-term-revision-2026-12-28/RESULTS.md) · [方案](short-term-revision-2026-12-28/PLAN.md) · [交互图](short-term-revision-2026-12-28/viewer.html) · [利润区间取证清单](short-term-revision-2026-12-28/CHECK.md)

### 年初持仓遇重组过会暂卖十天

**有收益但未过线** · 现金方案占总预算增量 +6.43 基点

404 条持仓信号中卖出 403 次。现金方案合计多 247,416 元，折合 11 户总预算的 6.43 基点，65.7% 来自 2015 年。换沪深 300 ETF 多 213,176 元。2021 年起两者都落后于持有，两笔到期未买回，按估值计算。

- [L-346 年初持仓遇重组过会暂卖十天](short-term-merger-exit-2026-12-28/RESULTS.md) · [方案](short-term-merger-exit-2026-12-28/PLAN.md) · [交互图](short-term-merger-exit-2026-12-28/viewer.html)

### 持仓遇异动公告提前卖出

**有收益但未过线** · 财报高开户累计增量 +22,260 元

财报高开户遇急涨公告后提前卖出，共 39 天。只认买入日后披露，增量降至 8,951 元。龙虎榜总榜和机构都净卖出的原持仓，提前卖少亏 124,052 元，百万元仍只剩 408,245 元。七户两方向均未过线。

- [L-343 持仓遇异动公告提前卖出](short-term-notice-exit-2026-12-28/RESULTS.md) · [方案](short-term-notice-exit-2026-12-28/PLAN.md) · [交互图](short-term-notice-exit-2026-12-28/viewer.html)

### H 股领涨、A 股补涨与阴缩阳放

**有收益但未过线** · 10 日净均 +0.076%

同一公司 H 股涨幅领先至少 3 个百分点，次日开盘买入 A 股。1,029 个交易日的十日净均落后同行毛均 0.127 个百分点。叠加阴缩阳放后净均 −0.390%。百万元模拟账户赚 34,201 元，晚一天亏 3,280 元。

- [L-341 H 股领涨、A 股补涨与阴缩阳放](short-term-ah-lead-2026-12-28/RESULTS.md) · [方案](short-term-ah-lead-2026-12-28/PLAN.md) · [交互图](short-term-ah-lead-2026-12-28/viewer.html)

### 送转预披露、现金分红与阴缩阳放

**有收益但未过线** · 10 日净均 +0.647%

送转组按 184 天等权，按 241 笔平均则为 −0.101%，百万元模拟账户亏 26,823 元。高送转组按每十股送转至少十股划分，净均 +0.868%。送转叠加阴缩阳放后 +5.005%，仅 22 天，账户盈利集中在 2015 年。

- [L-336 送转预披露、派现与阴缩阳放](short-term-stock-distribution-2026-12-28/RESULTS.md) · [方案](short-term-stock-distribution-2026-12-28/PLAN.md) · [交互图](short-term-stock-distribution-2026-12-28/viewer.html)

### 股东承诺不减持、自愿锁定与阴缩阳放

**有收益但未过线** · 10 日净均 +0.202%

不减持组 262 个信号日，去掉最佳两天后十日净均 −0.123%。百万元模拟账户赚 7,819 元，晚一天交易亏 20,215 元。叠加阴缩阳放后仅 34 天，净均 −3.403%。主动锁定组净均 −0.722%。

- [L-334 不减持承诺、自愿锁定与阴缩阳放](short-term-lockup-promise-2026-12-28/RESULTS.md) · [方案](short-term-lockup-promise-2026-12-28/PLAN.md) · [交互图](short-term-lockup-promise-2026-12-28/viewer.html)

### 高管辞职、接任安排与阴缩阳放

**有收益但未过线** · 10 日净均 +0.057%

财务负责人辞职且标题提及接任，166 个信号日落后行业 0.606 个百分点。财务岗叠加阴缩阳放只有 58 天，净均 +3.125%，去掉联创股份和乾照光电两天后降至 −0.305%。董事长、董秘叠加该形态均亏损。

- [L-329 高管辞职、接任安排与阴缩阳放](short-term-executives-2026-12-28/RESULTS.md) · [方案](short-term-executives-2026-12-28/PLAN.md) · [交互图](short-term-executives-2026-12-28/viewer.html)

### 第二次延期回复年报问询函后买入

**有收益但未过线** · 10 日净均 +2.39%

仅 73 个信号日，比同行业毛均低 0.41 个百分点。多次延期后正式回复的十日净均为 +2.21%，两组有 59 对模拟持仓重叠。全部首次回复的十日净均为 −0.63%。

- [L-299 年报问询函回复与延期，公告后还能赚到反弹吗？](short-term-annual-letter-2026-12-27/RESULTS.md) · [方案](short-term-annual-letter-2026-12-27/PLAN.md) · [交互图](short-term-annual-letter-2026-12-27/viewer.html)

### A 股净利改善、财报公布后高开走强

**有收益但未过线** · 10 日净均 +1.81%

473 个信号日，公告对应交易日的下一次开盘买，晚一天只剩 +0.84%。模拟账户年化 1.92%。控制成交额后，利润门槛组比同日随机少赚 2,775 元。

- [L-162 短线第三批，财报质量、注意力与行业外溢](short-term-events-2026-12-25/RESULTS.md) · [方案](short-term-events-2026-12-25/PLAN.md)
- [L-183 财报跳空可得性与增量](short-term-gap-audit-2026-12-25/RESULTS.md) · [方案](short-term-gap-audit-2026-12-25/PLAN.md)
- [L-191 财报高开与归母利润筛选的贡献](short-term-gap-components-2026-12-25/RESULTS.md) · [方案](short-term-gap-components-2026-12-25/PLAN.md)
- [L-192 公告全文时间与财报高开账户](short-term-gap-calendar-2026-12-25/RESULTS.md) · [方案](short-term-gap-calendar-2026-12-25/PLAN.md)
- [L-242 季度户数扩散与盈利账户避险](short-term-shareholder-filter-2026-12-26/RESULTS.md) · [方案](short-term-shareholder-filter-2026-12-26/PLAN.md) · [交互图](short-term-shareholder-filter-2026-12-26/viewer.html)
- [L-243 财报与解禁订单的开盘后五分钟](short-term-entry-clock-2026-12-26/RESULTS.md) · [方案](short-term-entry-clock-2026-12-26/PLAN.md) · [交互图](short-term-entry-clock-2026-12-26/viewer.html)
- [L-244 首五分钟等额随机对照](short-term-entry-control-2026-12-26/RESULTS.md) · [方案](short-term-entry-control-2026-12-26/PLAN.md)
- [L-245 半小时内成交量与五分钟方向](short-term-volume-clock-2026-12-26/RESULTS.md) · [方案](short-term-volume-clock-2026-12-26/PLAN.md) · [交互图](short-term-volume-clock-2026-12-26/viewer.html)
- [L-275 财报高开利润门槛的选股与日期归因](short-term-gap-twins-2026-12-27/RESULTS.md) · [方案](short-term-gap-twins-2026-12-27/PLAN.md) · [交互图](short-term-gap-twins-2026-12-27/viewer.html)

### 首发原股东解禁后买入

**有收益但未过线** · 10 日净均 +0.9%

比风格对照多 0.31 个百分点。去掉最好的十天后优势消失，百万账户平均只投入 8.48%。

- [L-171 实际解禁后承接与价格压力](short-term-unlock-2026-12-25/RESULTS.md) · [方案](short-term-unlock-2026-12-25/PLAN.md)

### 买入调入中证 500 的股票

**有收益但未过线** · 5 日净均 +1.656%

相对相似股票毛收益多 0.225 个百分点。换成调样公告后买宽基 ETF，最近六批两组净均都为负。

- [L-221 指数调入与调出后的五日交易](short-term-rebalance-2026-12-26/RESULTS.md) · [方案](short-term-rebalance-2026-12-26/PLAN.md) · [交互图](short-term-rebalance-2026-12-26/viewer.html)
- [L-222 调样公告日历与宽基 ETF](short-term-csi-calendar-2026-12-26/RESULTS.md) · [方案](short-term-csi-calendar-2026-12-26/PLAN.md) · [交互图](short-term-csi-calendar-2026-12-26/viewer.html)

### 折价买入后申报要约收购

**有收益但未过线** · 按实际收购比例净均 +0.996%

25 次机会成交 24 笔。假设全部按报价收购会误算为 +9.282%，按实际比例并去最佳三日后为 −0.017%。

- [L-236 要约收购报价、比例与余股](short-term-tender-2026-12-26/RESULTS.md) · [方案](short-term-tender-2026-12-26/PLAN.md) · [交互图](short-term-tender-2026-12-26/viewer.html)
- [L-237 到期前预受拥挤度与兑现](short-term-tender-book-2026-12-26/RESULTS.md) · [方案](short-term-tender-book-2026-12-26/PLAN.md) · [交互图](short-term-tender-book-2026-12-26/viewer.html)

### 调查公告后买相对抗跌股

**有收益但未过线** · 10 日净均 +1.147%

243 次信号中 45 次符合条件。事后去掉第三方转述和午间、盘后标注的公告，十日净均变为 −1.556%。

- [L-218 调查公告后抗跌与低开收复](short-term-inquiry-2026-12-25/RESULTS.md) · [方案](short-term-inquiry-2026-12-25/PLAN.md) · [交互图](short-term-inquiry-2026-12-25/viewer.html)

### 药品通过一致性评价后次日买入

**有收益但未过线** · 10 日净均 +0.252%

518 个信号日，落后行业 0.172 个百分点。叠加阴缩阳放后仅 53 天，净均 +3.065%，去最佳五天后为 −0.650%。注册和临床获批全组都亏。

- [L-317 药企注册、一致性评价与临床试验批准后买入](short-term-drug-2026-12-27/RESULTS.md) · [方案](short-term-drug-2026-12-27/PLAN.md) · [交互图](short-term-drug-2026-12-27/viewer.html)

### 股权激励授予公告后买入

**有收益但未过线** · 10 日净均 +0.084%

表列限制性股票组 985 个信号日的净均，低于行业 0.256 个百分点。百万元账户亏 45,587 元。股票期权、预留授予净均 +0.416%、+0.410%。含阴缩阳放在内九组都未过线。

- [L-320 股权激励授予公告后买入](short-term-grants-2026-12-27/RESULTS.md) · [方案](short-term-grants-2026-12-27/PLAN.md) · [交互图](short-term-grants-2026-12-27/viewer.html)

### 股东补充质押公告后买入

**有收益但未过线** · 10 日净均 +0.031%

1,012 个匹配日，落后于三类对照。叠加阴缩阳放后净均 −0.962%。此前二十日跌幅至少 10% 的补充质押、再质押两组分别赚 0.565% 和 0.783%，与同样超跌的股票相比，优势仍不稳定。

- [L-310 补充质押、再质押与阴缩阳放](short-term-pledge-2026-12-27/RESULTS.md) · [方案](short-term-pledge-2026-12-27/PLAN.md) · [交互图](short-term-pledge-2026-12-27/viewer.html)

### 配债资格确定后，买入被卖出的正股有反弹吗？

**亏损或落后** · 申购日买入正股持一晚净均 −0.438%

转债申购日开盘买入正股 747 笔，已无配债权。等放量收跌后次开买入持五日，405 笔净均 −0.294%。后者跑赢匹配股 0.439 个百分点，去相对最佳十日后落后 0.061 个百分点。

- [L-408 配债资格确定后，买入被卖出的正股有反弹吗？](short-term-domestic-event-2026-12-29/RESULTS.md) · [方案](short-term-domestic-event-2026-12-29/PLAN.md) · [交互图](short-term-domestic-event-2026-12-29/viewer.html)

### 短持沪股换科创板申购额度

**亏损或落后** · 持 1 晚全期户均相对现金 −22,286 元

从零沪股开始，每 20 个交易日用 35 万元持 1 晚，打新收入只覆盖底仓成本的 17.98%。改用 7 万元持 5 晚，全期平均多 2,768 元，但 2022 年起落后 5,151 元，两项均未通过。

- [L-377 短持沪股换科创板申购额度](short-term-ipo-position-2026-12-29/RESULTS.md) · [方案](short-term-ipo-position-2026-12-29/PLAN.md) · [交互图](short-term-ipo-position-2026-12-29/viewer.html)

### 科创板打新只备 1 万元，申购前预留全部本金

**亏损或落后** · 全期相对现金均值 −332.39 元

有资格和 10 万元合格底仓，不补款。2019 年至 2023 年 10 月，562 只中平均参加约 122 次，89.14% 全程未中。现金平均增加 648 元，扣时间并与年化 2% 单利相比，90.61% 落后。备 5 万和 10 万元全段均值略领先，但中位数都落后。2022 年起三档均值都落后。

- [L-363 科创板打新全额预留与现金收益](short-term-ipo-cash-2026-12-28/RESULTS.md) · [方案](short-term-ipo-cash-2026-12-28/PLAN.md) · [交互图](short-term-ipo-cash-2026-12-28/viewer.html)

### 业绩说明会记录披露与阴缩阳放

**亏损或落后** · 10 日净均 -0.433%

7,823 次信号，924 个信号日，十日毛均 +0.094%，净均 −0.433%。此前阴缩阳放组净均 −0.998%。在两组都有信号的 269 天，满足形态组比其余股票少赚 0.691 个百分点。六组扣费后均亏损，无法据此识别建仓。

- [L-352 业绩说明会记录披露与阴缩阳放](short-term-visits-2026-12-28/RESULTS.md) · [方案](short-term-visits-2026-12-28/PLAN.md) · [交互图](short-term-visits-2026-12-28/viewer.html)

### 年初持仓遇业绩预告下调暂卖十天

**亏损或落后** · 持现金占总预算增量 −4.89 基点

257 条深市持仓信号，22 次开盘跌停、2 次停牌未卖出。233 次卖出后，持现金比继续持有少 188,433 元，换沪深 300 ETF 少 143,465 元。剔除最密集的一天仍落后，两笔未按期恢复仓位，等满二十个交易日按估值计。

- [L-350 年初持仓遇业绩预告下调暂卖十天](short-term-revision-exit-2026-12-28/RESULTS.md) · [方案](short-term-revision-exit-2026-12-28/PLAN.md) · [交互图](short-term-revision-exit-2026-12-28/viewer.html)

### 并购重组过会与未获通过后的复牌交易

**亏损或落后** · 10 日净均 -2.569%

过会后首个交易日平均高开 2.28%，次日开盘买入，575 个可比日的十日净均落后行业 2.83 个百分点。过会叠加阴缩阳放净均 −3.31%。未过会但首日收阳只有 20 天，去掉最佳两天后转负。旧制样本止于 2023 年初。

- [L-345 并购重组过会与未获通过后的复牌交易](short-term-merger-vote-2026-12-28/RESULTS.md) · [方案](short-term-merger-vote-2026-12-28/PLAN.md) · [交互图](short-term-merger-vote-2026-12-28/viewer.html)

### 股票异动公告、急跌反弹与急涨延续

**亏损或落后** · 10 日净均 -2.274%

公告前三日跌至少 10%，公告次日开盘买入。反过来追急涨股，十日净均 −1.980%。急跌叠加阴缩阳放的 93 个可比日净均 +0.480%，去掉最好两天后 −0.487%。同日可比时，有形态的股票比没有形态的少赚 1.100 个百分点。

- [L-342 股票异动公告、急跌反弹与急涨延续](short-term-abnormal-2026-12-28/RESULTS.md) · [方案](short-term-abnormal-2026-12-28/PLAN.md) · [交互图](short-term-abnormal-2026-12-28/viewer.html)

### 定增终止、获批与阴缩阳放

**亏损或落后** · 10 日净均 -1.254%

终止定增组 303 个信号日，落后行业 1.300 个百分点。叠加阴缩阳放仅 36 天，净均 −5.006%。获批组按日净均 +0.256%，按笔为 −0.223%，百万元账户亏 23,872 元。

- [L-332 定增终止、获批与阴缩阳放](short-term-seo-stop-2026-12-28/RESULTS.md) · [方案](short-term-seo-stop-2026-12-28/PLAN.md) · [交互图](short-term-seo-stop-2026-12-28/viewer.html)

### ST 摘帽后次日买入

**亏损或落后** · 10 日净均 -2.097%

352 个匹配日，摘帽当天平均高开 3.215%，收盘涨幅收窄至 1.390%。次日开盘买入，十日净均比量价相近的股票毛均低 1.715 个百分点。首日上涨和未涨两组都亏损。

- [L-309 摘帽复牌后的十日收益](short-term-uncap-2026-12-27/RESULTS.md) · [方案](short-term-uncap-2026-12-27/PLAN.md) · [交互图](short-term-uncap-2026-12-27/viewer.html)

### 中标候选公示后次日开盘买入

**亏损或落后** · 10 日净均 -0.254%

候选组 1,453 个事件，通知书组十日净均 −1.066%。同日多家披露电网订单的净均为 +1.464%，按账户跳过重复持仓和超限价委托后为 −0.912%。大额组账户盈利集中在风范股份。

- [L-305 中标之后还有收益吗？候选公示、通知书和电网订单](short-term-award-2026-12-27/RESULTS.md) · [方案](short-term-award-2026-12-27/PLAN.md) · [交互图](short-term-award-2026-12-27/viewer.html)

### 投产、试生产、复产与阴缩阳放

**亏损或落后** · 10 日净均 -0.214%

投产公告后次日开盘买入，569 个可比日平均落后同行毛收益 0.619 个百分点。试生产和复产净均分别为 −0.664%、−1.191%。试生产叠加阴缩阳放为 +0.377%，仅 22 天，去掉最好两天后为 −1.194%。

- [L-339 投产、试生产、复产与阴缩阳放](short-term-production-2026-12-28/RESULTS.md) · [方案](short-term-production-2026-12-28/PLAN.md) · [交互图](short-term-production-2026-12-28/viewer.html)

### 停牌期间同行上涨，买入复牌两日仍落后的股票

**亏损或落后** · 10 日净均 -0.75%

859 个匹配事件，第三日开盘买入后落后同行毛均 0.888 个百分点。2019 年起补涨组净均 −0.946%。八组仅标题含终止等词的一组为正，剔除 2015 年后也转亏。

- [L-303 A 股复牌两日后，停牌期间的行业涨幅还能补吗？](short-term-resume-2026-12-27/RESULTS.md) · [方案](short-term-resume-2026-12-27/PLAN.md) · [交互图](short-term-resume-2026-12-27/viewer.html)

### 龙虎榜总榜与机构同时净买后跟单

**亏损或落后** · 10 日净均 -0.715%

8,153 次信号，按信号日等权，四组跟买都亏损。另看十日阴缩阳放，匹配相近走势后机构净买率低 0.06 个百分点。跟单回测没有用形态筛选。

- [L-289 阴缩阳放和龙虎榜机构分歧](short-term-seats-2026-12-27/RESULTS.md) · [方案](short-term-seats-2026-12-27/PLAN.md) · [交互图](short-term-seats-2026-12-27/viewer.html) · [龙虎榜匹配与对账](short-term-seats-2026-12-27/TABLES.md)

### 控股股东协议转让价高于市价后跟买

**亏损或落后** · 10 日净均 -3.746%

协议价比披露日收盘高至少 10%，42 个信号日落后行业 4.963 个百分点。剔除一笔旧交易价错读后净均 −3.619%，39 笔可比退出中只有 1 笔达到协议价。转让提示叠加阴缩阳放净均 +0.005%。

- [L-325 控股股东协议转让价高于市价后跟买](short-term-transfer-2026-12-27/RESULTS.md) · [方案](short-term-transfer-2026-12-27/PLAN.md) · [交互图](short-term-transfer-2026-12-27/viewer.html)

### 收到政府补助后买入

**亏损或落后** · 10 日净均 -0.006%

标题写收到且过去一年少见，431 个信号日落后行业 0.458 个百分点。百万元账户亏 22,074 元，其中仁东控股连续跌停一笔亏 10,246 元。叠加阴缩阳放仅 34 天，净均 −2.113%。抽查 30 份写获得的公告，29 份正文也明确收款。

- [L-323 收到政府补助后买入](short-term-subsidy-2026-12-27/RESULTS.md) · [方案](short-term-subsidy-2026-12-27/PLAN.md) · [交互图](short-term-subsidy-2026-12-27/viewer.html)

### 阴线缩量、阳线放量后买入

**亏损或落后** · 5 日净均 -0.604%

十日形态共 557,087 次信号。两日形态净均 −0.692%。北向持股抽样中，十日增持率为 50.05%，对照为 50.95%。另查 13 份公告研究，阴缩阳放匹配到 2,352 笔，按笔加权的十日行业调整后差额仅 +0.069 个百分点。25 个半年末，基金持股占比上升的频率比对照高 0.83 个百分点，控制行业、涨幅等后低 2.44 个百分点。不能据此认定建仓。

- [L-173 阴线缩量阳线放量与实际增减持](short-term-volume-2026-12-25/RESULTS.md) · [方案](short-term-volume-2026-12-25/PLAN.md) · [董监高实际买卖核查](short-term-volume-2026-12-25/holders/RESULTS.md)
- [L-239 阴缩阳放的四种先后顺序](short-term-price-absorption-2026-12-26/RESULTS.md) · [方案](short-term-price-absorption-2026-12-26/PLAN.md) · [交互图](short-term-price-absorption-2026-12-26/viewer.html)
- [L-241 阴缩阳放与相近走势下的股东户数意外](short-term-shareholders-2026-12-26/RESULTS.md) · [方案](short-term-shareholders-2026-12-26/PLAN.md) · [交互图](short-term-shareholders-2026-12-26/viewer.html)
- [L-232 月末融资、融券与阴缩阳放](short-term-margin-2026-12-26/RESULTS.md) · [方案](short-term-margin-2026-12-26/PLAN.md) · [交互图](short-term-margin-2026-12-26/viewer.html)
- [L-238 北向成交前十与阴缩阳放](short-term-north-stock-2026-12-26/RESULTS.md) · [方案](short-term-north-stock-2026-12-26/PLAN.md) · [交互图](short-term-north-stock-2026-12-26/viewer.html)
- [L-263 阴缩阳放与北向十日持股](short-term-north-holdings-2026-12-26/RESULTS.md) · [方案](short-term-north-holdings-2026-12-26/PLAN.md) · [交互图](short-term-north-holdings-2026-12-26/viewer.html)
- [L-331 同类公告中阴缩阳放的增量](short-term-volume-events-2026-12-28/RESULTS.md) · [方案](short-term-volume-events-2026-12-28/PLAN.md) · [交互图](short-term-volume-events-2026-12-28/viewer.html)
- [L-359 阴缩阳放与基金持仓变化](short-term-fund-footprint-2026-12-28/RESULTS.md) · [方案](short-term-fund-footprint-2026-12-28/PLAN.md) · [交互图](short-term-fund-footprint-2026-12-28/viewer.html)

### 缩量二次探底与放量后回踩

**亏损或落后** · 5 日净均 -0.811%

二次探底缩量的五日净收益为负。三次探底逐次缩量净均 −0.878%，放量后守住均价且缩量为 −0.589%。

- [L-217 下跌后反复探底与量变](short-term-troughs-2026-12-25/RESULTS.md) · [方案](short-term-troughs-2026-12-25/PLAN.md) · [交互图](short-term-troughs-2026-12-25/viewer.html)
- [L-174 价格冲击与成交量](short-term-pressure-2026-12-25/RESULTS.md) · [方案](short-term-pressure-2026-12-25/PLAN.md)
- [L-190 放量上涨后回踩成交均价](short-term-retest-2026-12-25/RESULTS.md) · [方案](short-term-retest-2026-12-25/PLAN.md)

### 冰点龙头、首板、做 T 与缠论

**亏损或落后** · 首两批完整通过 0 / 10

验证段冰点买上上个龙头 17 笔净均 −0.71%，冰点新题材首板落后对照 1.50 个百分点。情绪分只描述市场热度。

- [L-159 短线题材、预埋与中线做 T](short-term-theme-2026-12-23/RESULTS.md) · [方案](short-term-theme-2026-12-23/PLAN.md)
- [L-160 短线情绪综合分](mood-composite-2026-12-23/RESULTS.md) · [方案](mood-composite-2026-12-23/PLAN.md)
- [L-161 短线策略第二批](short-term-scan-2026-12-23/RESULTS.md) · [方案](short-term-scan-2026-12-23/PLAN.md)

### 跟随大宗交易和北向资金

**亏损或落后** · 5 日净均 -0.188%

北向大幅减持但强于同行的股票，扣费后仍亏。跟随大宗机构净买十日净均仅 +0.018%，十个账户均亏。

- [L-264 北向大幅持股变动与同行强弱](short-term-absorption-2026-12-26/RESULTS.md) · [方案](short-term-absorption-2026-12-26/PLAN.md) · [交互图](short-term-absorption-2026-12-26/viewer.html)
- [L-182 大宗交易与机构席位方向](short-term-block-2026-12-25/RESULTS.md) · [方案](short-term-block-2026-12-25/PLAN.md) · [大宗交易与席位明细](short-term-block-2026-12-25/TABLES.md)
- [L-216 深市大宗交易买方和同日卖方](short-term-stake-block-2026-12-25/RESULTS.md) · [方案](short-term-stake-block-2026-12-25/PLAN.md) · [交互图](short-term-stake-block-2026-12-25/viewer.html)

### 跟随公司回购和股东增持

**亏损或落后** · 10 日净均 -0.419%

首次实际回购公告后买入，十日净收益为负。股东大额增持公告后 550 次机会净均 −0.175%，叠加量价形态后结果依赖少数大涨日。

- [L-185 首次实际回购公告与量价](short-term-first-buy-2026-12-25/RESULTS.md) · [方案](short-term-first-buy-2026-12-25/PLAN.md)
- [L-215 股东大额增持公告与短线跟随](short-term-stake-2026-12-25/RESULTS.md) · [方案](short-term-stake-2026-12-25/PLAN.md) · [交互图](short-term-stake-2026-12-25/viewer.html)
- [L-234 董监高同人分批买入](short-term-repeat-insider-2026-12-26/RESULTS.md) · [方案](short-term-repeat-insider-2026-12-26/PLAN.md) · [交互图](short-term-repeat-insider-2026-12-26/viewer.html)
- [L-240 场内买到举牌线与实际跨线日](short-term-five-percent-2026-12-26/RESULTS.md) · [方案](short-term-five-percent-2026-12-26/PLAN.md) · [交互图](short-term-five-percent-2026-12-26/viewer.html)

### 减持结束或卖压缓解后买入

**亏损或落后** · 10 日净均 -0.414%

提前终止减持共 763 次。员工持股计划卖完后净均 −0.058%，被动减持的三个阶段也都亏损。

- [L-228 股东提前终止减持与卖压](short-term-sale-stop-2026-12-26/RESULTS.md) · [方案](short-term-sale-stop-2026-12-26/PLAN.md) · [交互图](short-term-sale-stop-2026-12-26/viewer.html)
- [L-233 股东被动减持预告、进展与结束](short-term-forced-2026-12-26/RESULTS.md) · [方案](short-term-forced-2026-12-26/PLAN.md) · [交互图](short-term-forced-2026-12-26/viewer.html) · [公告独立复核](short-term-forced-2026-12-26/NEWS.md) · [三组对照复算](short-term-forced-2026-12-26/REPLAY.md)
- [L-235 员工持股计划解锁、展期与退出](short-term-esop-exit-2026-12-26/RESULTS.md) · [方案](short-term-esop-exit-2026-12-26/PLAN.md) · [交互图](short-term-esop-exit-2026-12-26/viewer.html)

### 龙头放量后买落后的同行

**亏损或落后** · 四组五日净均 全部为负

14,166 个同行信号，五日净均在 −0.323% 至 −0.065% 之间。改用财报高开作触发条件，四个账户也都亏损。

- [L-219 行业龙头与同行滞后反应](short-term-leader-2026-12-26/RESULTS.md) · [方案](short-term-leader-2026-12-26/PLAN.md) · [交互图](short-term-leader-2026-12-26/viewer.html)
- [L-193 先发财报与同行补涨](short-term-peer-2026-12-25/RESULTS.md) · [方案](short-term-peer-2026-12-25/PLAN.md)

### 现金分红除息后次日买入

**亏损或落后** · 5 日净均 -0.278%

12,606 笔可比信号，完全填息后追买净均 −0.325%。单次派息率至少 3% 且完全填息的子组净均 +2.260%，仅 27 个信号日，去掉最佳三天后落后三类对照。

- [L-294 现金分红除息后的填息与五日交易](short-term-ex-cash-2026-12-27/RESULTS.md) · [方案](short-term-ex-cash-2026-12-27/PLAN.md) · [交互图](short-term-ex-cash-2026-12-27/viewer.html)

### 一月业绩预增公告后跟买

**亏损或落后** · 10 日净均 -0.102%

一月有 2,153 笔可比信号。按年等权，下半月比上半月多赚 2.31 个百分点。在有相似股的样本中，减去同日相似股净收益后只差 0.01 个百分点。

- [L-295 业绩预增公告，月初和月底有区别吗？](short-term-preview-2026-12-27/RESULTS.md) · [方案](short-term-preview-2026-12-27/PLAN.md) · [交互图](short-term-preview-2026-12-27/viewer.html)

<a id="market-1"></a>

## 可转债（20 组）

### 正股封板后暂卖低溢价转债

**观察中** · 原持仓年均增益 +2.08 个百分点

已有底仓次日开盘卖、收盘买回，原测 280 笔，新规后仅 24 笔。补核公告后，百万账户比持有多赚 11.98 万元，两端各再损失 0.5% 只剩 1.43 万元。71 笔分时复核推迟卖出、提早买回各一小时后转亏。44 段回撤中 25 段少亏、16 段持平、3 段多亏，压力下只有 22 段少亏。新规后没有从新高开始的回撤段。

- [L-283 封板后暂卖已有转债](short-term-cb-exit-2026-12-27/RESULTS.md) · [方案](short-term-cb-exit-2026-12-27/PLAN.md) · [交互图](short-term-cb-exit-2026-12-27/viewer.html)
- [L-284 低溢价持仓开盘卖出压力](short-term-cb-open-2026-12-27/RESULTS.md) · [方案](short-term-cb-open-2026-12-27/PLAN.md) · [交互图](short-term-cb-open-2026-12-27/viewer.html)
- [L-297 低溢价转债暂卖，算上底仓与换仓资金后剩多少？](short-term-cb-capital-2026-12-27/RESULTS.md) · [方案](short-term-cb-capital-2026-12-27/PLAN.md) · [交互图](short-term-cb-capital-2026-12-27/viewer.html)
- [L-412 转债暂卖能减轻原持仓每次从高点跌到谷底的损失吗](short-term-execution-2026-12-29/RESULTS.md) · [方案](short-term-execution-2026-12-29/PLAN.md) · [交互图](short-term-execution-2026-12-29/viewer.html)

### 信用申购可转债，中签后首日开盘卖

**观察中** · 每次申购期望净额 +6.69 元

一户每期获准申购 1,000 个单位，名义金额 100 万元。2022 年 8 月起的 359 次含未中签，预计中 11.67 签，扣费和占款后合计期望 2,401 元。2024 年模拟约 13% 全年未中，另有 6.9% 净亏。早期 482 只每次期望 21.33 元，去掉 2019 年后 12.76 元。后期每次获配手数低约 81%。后期预留 3,000 元，独立起号模型下全期仍有 4.18% 概率要补款。若卖款全部留存，50 万条模拟路径中有 3.78% 全程至少补一次款。逐券按首日和次日最低价中较差的净额计算，每次期望 6.13 元，2024 年模型净亏概率 9.94%。补查 2018 年全申购期望亏 2,284.85 元，破发券平均中签更多。资格、开盘成交和到账未验证。

- [L-354 信用申购可转债，中签后首日开盘卖](short-term-cb-lottery-2026-12-28/RESULTS.md) · [方案](short-term-cb-lottery-2026-12-28/PLAN.md) · [交互图](short-term-cb-lottery-2026-12-28/viewer.html)
- [L-356 信用申购转债，早期单账户样本复核](short-term-cb-history-2026-12-28/RESULTS.md) · [方案](short-term-cb-history-2026-12-28/PLAN.md) · [交互图](short-term-cb-history-2026-12-28/viewer.html)
- [L-357 转债信用申购的缴款峰值与补款风险](short-term-cb-reserve-2026-12-28/RESULTS.md) · [方案](short-term-cb-reserve-2026-12-28/PLAN.md) · [交互图](short-term-cb-reserve-2026-12-28/viewer.html)
- [L-361 中签转债卖出受阻与个人亏损概率](short-term-cb-open-2026-12-28/RESULTS.md) · [方案](short-term-cb-open-2026-12-28/PLAN.md) · [交互图](short-term-cb-open-2026-12-28/viewer.html)
- [L-401 转债信用申购，卖款留在同一账户还会缺钱吗？](short-term-cb-reserve-2026-12-29/RESULTS.md) · [方案](short-term-cb-reserve-2026-12-29/PLAN.md) · [交互图](short-term-cb-reserve-2026-12-29/viewer.html)

### 已有正股时优先配债，上市首日开盘卖

**观察中** · 每次遇到发行的净增量 +172.24 元

假设原本持有发行人 1,000 股，股票不动。841 次发行中 693 次额度足够，按面值认购 1,000 元，行权平均多得 209.02 元，23 次亏损。含跳过的 148 次，开盘价九折卖出仍平均多得 72.08 元。未验证实际配售与成交，不能据此买股抢权。十仓账户全年常备千元未过线。

- [L-374 已有正股时优先认购一千元转债](short-term-cb-entitlement-2026-12-28/RESULTS.md) · [方案](short-term-cb-entitlement-2026-12-28/PLAN.md) · [交互图](short-term-cb-entitlement-2026-12-28/viewer.html)

### 最近十只新债亏损时暂停信用申购

**有收益但未过线** · 比全申购每次多得 +2.21 元

968 次机会。按此前十只的中签率和每签净额决定是否暂停，2018 年改善 2,599.98 元，2019 年少赚 458.51 元，2020 年起未再触发。去掉贡献最高五只，全期反而少赚 795.55 元。

- [L-383 最近十只新债亏损时暂停信用申购](short-term-cb-pause-issues-2026-12-29/RESULTS.md) · [方案](short-term-cb-pause-issues-2026-12-29/PLAN.md) · [交互图](short-term-cb-pause-issues-2026-12-29/viewer.html)

### 每只申购 10 万元，只选大额转债

**有收益但未过线** · 全期期望净额 +33.07 元

只选发行至少 10 亿元的 117 只，按每次操作 1 元计，比全申购 359 只少花 242 元时间成本。十万次模拟中位数 −41.88 元，54.09% 亏损。每次按 2 元计，合计期望降至 −83.93 元。与顶格申购共用历史样本。

- [L-355 每只申购 10 万元，只选大额转债](short-term-cb-budget-2026-12-28/RESULTS.md) · [方案](short-term-cb-budget-2026-12-28/PLAN.md) · [交互图](short-term-cb-budget-2026-12-28/viewer.html)

### 中签新转债等到次日开盘卖

**有收益但未过线** · 比首日开盘多收 · 中签率加权每签 +65.09 元

371 只中 243 只晚卖多收。按上市日等权每签多收 136.17 元，按每只申购 1,000 个单位折算，每次申购期望多收 2.08 元。2026 年贡献 61%，统计强度未过线。只适用于已获配的券。

- [L-314 中签可转债，首日开盘卖还是次日卖？](short-term-cb-sale-2026-12-27/RESULTS.md) · [方案](short-term-cb-sale-2026-12-27/PLAN.md) · [交互图](short-term-cb-sale-2026-12-27/viewer.html)

### 月末五天买当月新转债

**有收益但未过线** · 5 日净均 +1.957%

72 个月，模拟账户年化 8.61%，最大回撤 9.64%。限制成交量为市场的 0.1% 并去掉最佳三个月后，比独立老券组合少赚 10,237 元。

- [L-207 新转债月初配置与基金申赎篮子](short-term-cb-index-2026-12-25/RESULTS.md) · [方案](short-term-cb-index-2026-12-25/PLAN.md) · [交互图](short-term-cb-index-2026-12-25/viewer.html)
- [L-208 月末新转债的转股价值与重估](short-term-cb-parity-2026-12-25/RESULTS.md) · [方案](short-term-cb-parity-2026-12-25/PLAN.md) · [交互图](short-term-cb-parity-2026-12-25/viewer.html)
- [L-252 月末新券与老券同步五分钟及开盘前留档](short-term-cb-forward-2026-12-26/RESULTS.md) · [方案](short-term-cb-forward-2026-12-26/PLAN.md) · [交互图](short-term-cb-forward-2026-12-26/viewer.html)
- [L-256 月末新券与 511380 的实际持有人证据](short-term-cb-holders-2026-12-26/RESULTS.md) · [方案](short-term-cb-holders-2026-12-26/PLAN.md) · [交互图](short-term-cb-holders-2026-12-26/viewer.html)
- [L-262 月末新券、同类券与转债 ETF 同段比较](short-term-cb-synchronous-2026-12-26/RESULTS.md) · [方案](short-term-cb-synchronous-2026-12-26/PLAN.md) · [交互图](short-term-cb-synchronous-2026-12-26/viewer.html)
- [L-273 月末新老转债独立资金与分批成交](short-term-cb-peer-book-2026-12-26/RESULTS.md) · [方案](short-term-cb-peer-book-2026-12-26/PLAN.md) · [交互图](short-term-cb-peer-book-2026-12-26/viewer.html)

### 新转债上市第二天收盘买入

**有收益但未过线** · 10 日净均 +0.97%

首段 544 个可比上市日，新规后至 2023 年 9 月净均 −0.126%。后续净均 +1.526%，174 只中只模拟买到 123 只。

- [L-195 新上市可转债卖压与次日买入](short-term-newcb-2026-12-25/RESULTS.md) · [方案](short-term-newcb-2026-12-25/PLAN.md)
- [L-196 新券开盘成交、同期行情与利润集中度](short-term-newcb-audit-2026-12-25/RESULTS.md) · [方案](short-term-newcb-audit-2026-12-25/PLAN.md) · [交互图](short-term-newcb-audit-2026-12-25/chart.html)
- [L-197 同日上市转债的实际配售与优先次序](short-term-cb-supply-2026-12-25/RESULTS.md) · [方案](short-term-cb-supply-2026-12-25/PLAN.md)
- [L-198 新券日内、隔夜收益与开盘延误](short-term-cb-timing-2026-12-25/RESULTS.md) · [方案](short-term-cb-timing-2026-12-25/PLAN.md) · [交互图](short-term-cb-timing-2026-12-25/chart.html)
- [L-199 新券分时成交与开盘价依赖](short-term-cb-fill-2026-12-25/RESULTS.md) · [方案](short-term-cb-fill-2026-12-25/PLAN.md) · [交互图](short-term-cb-fill-2026-12-25/inspect.html)
- [L-230 新转债原规则延长与五分钟成交核查](short-term-newcb-extension-2026-12-26/RESULTS.md) · [方案](short-term-newcb-extension-2026-12-26/PLAN.md) · [交互图](short-term-newcb-extension-2026-12-26/viewer.html)
- [L-247 新券十日限价单与同步老券](short-term-newcb-orders-2026-12-26/RESULTS.md) · [方案](short-term-newcb-orders-2026-12-26/PLAN.md) · [交互图](short-term-newcb-orders-2026-12-26/viewer.html)

### 公告不提前赎回后买转债

**有收益但未过线** · 5 日净均 +1.289%

账户年化 7.57%。去掉盈利最高的 20 个入场日，利润从 91.45 万元降至 5 万元。多重检验后未过线。

- [L-209 转债不提前赎回与下修决定](short-term-cb-decisions-2026-12-25/RESULTS.md) · [方案](short-term-cb-decisions-2026-12-25/PLAN.md) · [交互图](short-term-cb-decisions-2026-12-25/viewer.html)
- [L-220 不赎回之后的转债与正股贡献](short-term-cb-waiver-2026-12-26/RESULTS.md) · [方案](short-term-cb-waiver-2026-12-26/PLAN.md) · [交互图](short-term-cb-waiver-2026-12-26/viewer.html)
- [L-253 转债下修落地与幅度](short-term-cb-reset-2026-12-26/RESULTS.md) · [方案](short-term-cb-reset-2026-12-26/PLAN.md) · [交互图](short-term-cb-reset-2026-12-26/viewer.html)

### 新券、月末与不赎回共用资金

**有收益但未过线** · 三组共用账户年化 +17.83%

全期最大收盘回撤 7.26%。分批成交复核中，把参与率从 1% 降到 0.1%，年化从 10.49% 降至 7.11%。这是已有规则的组合模拟。

- [L-251 新券十日、月末五日与不赎回共用现金](short-term-cb-combined-2026-12-26/RESULTS.md) · [方案](short-term-cb-combined-2026-12-26/PLAN.md) · [交互图](short-term-cb-combined-2026-12-26/viewer.html) · [资金与成交情景](short-term-cb-combined-2026-12-26/TABLES.md)
- [L-210 月末新券与不赎回共用资金](short-term-cb-book-2026-12-25/RESULTS.md) · [方案](short-term-cb-book-2026-12-25/PLAN.md) · [交互图](short-term-cb-book-2026-12-25/viewer.html)
- [L-211 两组转债分时成交与相似券](short-term-cb-auction-2026-12-25/RESULTS.md) · [方案](short-term-cb-auction-2026-12-25/PLAN.md) · [交互图](short-term-cb-auction-2026-12-25/viewer.html)
- [L-223 新券十日与月末五日重叠](short-term-newcb-timing-2026-12-26/RESULTS.md) · [方案](short-term-newcb-timing-2026-12-26/PLAN.md) · [交互图](short-term-newcb-timing-2026-12-26/viewer.html)
- [L-226 开盘前资金预留与换单](short-term-reservations-2026-12-26/RESULTS.md) · [方案](short-term-reservations-2026-12-26/PLAN.md) · [交互图](short-term-reservations-2026-12-26/viewer.html)
- [L-255 转债三类委托分批成交与卖单顺延](short-term-cb-partials-2026-12-26/RESULTS.md) · [方案](short-term-cb-partials-2026-12-26/PLAN.md) · [交互图](short-term-cb-partials-2026-12-26/viewer.html)

### 成交达到原发行量后暂卖低溢价转债

**有收益但未过线** · 原持仓年均增益 +2.82 个百分点

105 个月模拟暂卖 709 笔，统计强度未过线，2020 年占增益 58%。新规后可比的 267 笔，卖晚、买早各半小时多赚 24,459 元，各一小时少赚 6,278 元。

- [L-293 转债日成交达到原发行量后，次日暂卖](short-term-cb-turnover-2026-12-27/RESULTS.md) · [方案](short-term-cb-turnover-2026-12-27/PLAN.md) · [交互图](short-term-cb-turnover-2026-12-27/viewer.html)

### 转股开始前买折价转债

**有收益但未过线** · 5 日净均 +1.758%

75 只中有 72 只在 2022 年以前。折价收窄的 55 笔中仍有 23 笔亏损。

- [L-212 转股起始日前后与折价收敛](short-term-cb-convert-2026-12-25/RESULTS.md) · [方案](short-term-cb-convert-2026-12-25/PLAN.md) · [交互图](short-term-cb-convert-2026-12-25/viewer.html)
- [L-227 折价买债、转股与隔日卖股](short-term-conversion-sale-2026-12-26/RESULTS.md) · [方案](short-term-conversion-sale-2026-12-26/PLAN.md) · [交互图](short-term-conversion-sale-2026-12-26/viewer.html)
- [L-261 到期转债税后兑付与最后交易日](short-term-cb-maturity-2026-12-26/RESULTS.md) · [方案](short-term-cb-maturity-2026-12-26/PLAN.md) · [交互图](short-term-cb-maturity-2026-12-26/viewer.html)

### 十个年初仓位，常备一千元优先配债

**亏损或落后** · 每户年均相对计息 −2.41 元

2019 至 2022 年随机抽十仓，每仓预算 2 万元，按千股规则一年有 13.03% 的组合够配。全年留 1,000 元，88.45% 的组合落后于按 2% 计息。若能随时足额缴款，只扣实际占款利息，则每户年均多 17.61 元。未计正股涨跌。

- [L-375 十个年初仓位常备一千元配债](short-term-cb-incidence-2026-12-28/RESULTS.md) · [方案](short-term-cb-incidence-2026-12-28/PLAN.md) · [交互图](short-term-cb-incidence-2026-12-28/viewer.html)

### 强赎预警后暂卖可转债五天

**亏损或落后** · 五日相对持有 −0.479 个百分点

已有底仓，871 次预警，485 个信号日中暂卖有 261 天占优，但平均比持有少赚 0.479 个百分点。溢价至少 5% 的组扣费前领先 0.154 个百分点，扣费后落后 0.146。三笔延迟买回，单笔百张最高需另补 17,577 元。

- [L-353 强赎预警后暂卖可转债五天](short-term-cb-warning-2026-12-28/RESULTS.md) · [方案](short-term-cb-warning-2026-12-28/PLAN.md) · [交互图](short-term-cb-warning-2026-12-28/viewer.html)

### 信用申购前看转股价值与同日择券

**亏损或落后** · 相对全申购每次期望差 −3.99 元

765 次机会，只申购转股价值至少 100 元的 384 只，破发率从 7.71% 降至 4.95%，累计期望净额 7,688.54 元，比全申购少 3,049.34 元。同日多只时挑最高，178 天比随机一只少赚 536.42 元。

- [L-384 信用申购前看转股价值与同日择券](short-term-cb-strike-2026-12-29/RESULTS.md) · [方案](short-term-cb-strike-2026-12-29/PLAN.md) · [交互图](short-term-cb-strike-2026-12-29/viewer.html)

### 分红期间暂停转股首日买入深市可转债

**亏损或落后** · 5 日净均 -0.06%

暂停首日 487 笔，恢复转股首日 674 笔，后者五日净均 −0.094%。暂停时低溢价组净均 +1.442%，但 69 笔中只有 34 笔赚钱。百万模拟账户去掉最赚钱的五笔后亏 1,419 元。

- [L-306 分红期间暂停与恢复转股，买入深市可转债](short-term-cb-pause-2026-12-27/RESULTS.md) · [方案](short-term-cb-pause-2026-12-27/PLAN.md) · [交互图](short-term-cb-pause-2026-12-27/viewer.html)

### 正股封板后追买溢价扩大的转债

**亏损或落后** · 次日日内净均 −2.798%

595 对匹配中，正股多高开 1.44 个百分点，转债日内却少赚 1.43 个百分点。六种追买方式都未过线。

- [L-282 正股封板后的转债重估和隔夜缺口](short-term-cb-limit-2026-12-27/RESULTS.md) · [方案](short-term-cb-limit-2026-12-27/PLAN.md) · [交互图](short-term-cb-limit-2026-12-27/viewer.html)

### 回售申报首日买可转债

**亏损或落后** · 5 日净均 -0.264%

392 次机会，比同所相似券毛均低 0.626 个百分点。回售结束后买近价券的 47 笔净均 +2.791%，去掉天创转债 2024 年 8 月这一笔后仅 +0.0035%，账户扣占款后亏 1,617 元。

- [L-292 可转债回售窗口和保护到期后的五日交易](short-term-cb-put-2026-12-27/RESULTS.md) · [方案](short-term-cb-put-2026-12-27/PLAN.md) · [交互图](short-term-cb-put-2026-12-27/viewer.html)

### 抢权配售转债

**亏损或落后** · 每笔扣占款后 −476 元

760 笔，平均每笔转债赚 1,397 元，正股亏 1,853 元。只看获配收益会漏掉隔夜风险。

- [L-189 抢权配售与正股隔夜风险](short-term-allot-2026-12-25/RESULTS.md) · [方案](short-term-allot-2026-12-25/PLAN.md)

### 转债减持、评级与付息事件

**亏损或落后** · 5 日净均 -0.288%

股东减持转债公告后共 631 次机会。付息登记日和除息后两组也都亏损。

- [L-231 股东减持转债公告后反弹](short-term-cb-holder-2026-12-26/RESULTS.md) · [方案](short-term-cb-holder-2026-12-26/PLAN.md) · [交互图](short-term-cb-holder-2026-12-26/viewer.html)
- [L-248 转债跟踪评级与卖压](short-term-cb-rating-2026-12-26/RESULTS.md) · [方案](short-term-cb-rating-2026-12-26/PLAN.md) · [交互图](short-term-cb-rating-2026-12-26/viewer.html) · [转债评级与卖压明细](short-term-cb-rating-2026-12-26/TABLES.md)
- [L-254 转债年度付息的登记日与除息后](short-term-cb-coupon-2026-12-26/RESULTS.md) · [方案](short-term-cb-coupon-2026-12-26/PLAN.md) · [交互图](short-term-cb-coupon-2026-12-26/viewer.html)
- [L-246 强赎转股结束后的正股卖压](short-term-cb-redemption-2026-12-26/RESULTS.md) · [方案](short-term-cb-redemption-2026-12-26/PLAN.md) · [交互图](short-term-cb-redemption-2026-12-26/viewer.html)

<a id="market-2"></a>

## 基金与指数（14 组）

### 跨境 ETF 提示溢价后，跳过五日交易

**观察中** · 513520 每次平均避损 +0.903 个百分点

八只 QDII ETF 合计三只达历史观察线。首轮两只日经与博时标普过线，华夏野村日经 225 共 313 个提示日，照买净均 −0.903%，跳过也会错过 119 次盈利。复核两只纳指、德国和法国均未过线。广发纳指六种起点都改善，但严停牌下一笔未结。法国按不重叠交易照买累计赚 15.87%。现金按零息算。

- [L-364 跨境 ETF 溢价风险提示后跳过五日交易](short-term-qdii-gap-2026-12-28/RESULTS.md) · [方案](short-term-qdii-gap-2026-12-28/PLAN.md) · [交互图](short-term-qdii-gap-2026-12-28/viewer.html)
- [L-365 纳指、德国和法国 ETF 溢价公告避损复核](short-term-qdii-transfer-2026-12-28/RESULTS.md) · [方案](short-term-qdii-transfer-2026-12-28/PLAN.md) · [交互图](short-term-qdii-transfer-2026-12-28/viewer.html)

### 跨境 ETF 三天前溢价达到 3% 时跳过五日交易

**观察中** · 513520 每次平均避损 +0.626 个百分点

仅跳过买单进入观察。四只日经 ETF 同日触发 121 次，六个起点各仅一至两次胜持有。10 万元订单在近期 226 笔中均超过尾盘五分钟成交量的 1%，实际成交未核实。华夏申赎清单复原 513520 全部 1,082 个旧净值，缺首次上线时间戳。368 次跳过中，按下单日清单更新后有 42 次已回落，跳过平均少赚 0.885 个百分点。高溢价时暂卖底仓四项均未过线。

- [L-378 跨境 ETF 旧溢价与风险公告](short-term-qdii-stale-2026-12-29/RESULTS.md) · [方案](short-term-qdii-stale-2026-12-29/PLAN.md) · [交互图](short-term-qdii-stale-2026-12-29/viewer.html)
- [L-379 日经 ETF 避损的行情集中度与同指数复测](short-term-qdii-concentration-2026-12-29/RESULTS.md) · [方案](short-term-qdii-concentration-2026-12-29/PLAN.md) · [交互图](short-term-qdii-concentration-2026-12-29/viewer.html)
- [L-381 日经 ETF 的尾盘成交量与高溢价底仓择时](short-term-nikkei-execution-2026-12-29/RESULTS.md) · [方案](short-term-nikkei-execution-2026-12-29/PLAN.md) · [交互图](short-term-nikkei-execution-2026-12-29/viewer.html)
- [L-403 日经 ETF 的旧溢价，能否从华夏基金申赎清单复原](short-term-qdii-audit-2026-12-29/RESULTS.md) · [方案](short-term-qdii-audit-2026-12-29/PLAN.md)

### 东证指数和中韩半导体 ETF，旧溢价能否避损

**有收益但未过线** · 东证每次平均避损 +0.426 个百分点

三天前溢价至少 3% 就跳过五日交易。513800 仅 10 次，8 次集中在同一段，去重后只剩 4 笔。513310 共 239 次，平均少赚 0.097 个百分点。两只基金各六个起点均落后持续持有。

- [L-407 东证指数和中韩半导体 ETF，旧溢价能否避损](short-term-etf-evidence-2026-12-29/RESULTS.md) · [方案](short-term-etf-evidence-2026-12-29/PLAN.md)

### 公募 REITs 战略配售份额解禁后买入五日

**有收益但未过线** · 5 日净均 +0.137%

79 笔、50 个解禁日，次日开盘买入。双倍费用净均 −6.27 基点，去最佳五日后 −84.23 基点。大额组净均 +7.38 基点。两组均落后同一基金提前二十个交易日持有的毛收益。

- [L-397 公募 REITs 战略配售份额解禁后买入五日](short-term-reit-supply-2026-12-29/RESULTS.md) · [方案](short-term-reit-supply-2026-12-29/PLAN.md)

### 原油 LOF 高溢价时跳过买单或暂卖底仓

**有收益但未过线** · 南方每次平均避损 +0.693 个百分点

南方、嘉实、易方达六项均未过线。2023 年起南方与易方达跳过买单反而错过盈利。嘉实暂卖有 16 笔超过全天成交量，信号再迟两天期末落后持有 1.34 万元。可对照三档限量模拟。

- [L-380 高溢价时跳过原油 LOF 买单，或暂卖到信号消失](short-term-oil-premium-2026-12-29/RESULTS.md) · [方案](short-term-oil-premium-2026-12-29/PLAN.md) · [交互图](short-term-oil-premium-2026-12-29/viewer.html)

### 跨境 ETF 溢价提示后暂卖原持仓

**有收益但未过线** · 首批四只中跑赢持有 2 只

每只十万元，溢价提示后暂卖五个交易日。首批日经与标普合计比持有多 106,559 元，其中易方达日经多 88,961 元。纳指与欧洲四只合计少 59,618 元，仅广发纳指跑赢，双倍费用后也落后。八只共三只跑赢，均未过线。对齐 568 个提示日，迟一天平均落后 1.73 个对数基点，区间跨零。

- [L-369 跨境 ETF 溢价提示后暂卖原持仓](short-term-qdii-inventory-2026-12-28/RESULTS.md) · [方案](short-term-qdii-inventory-2026-12-28/PLAN.md) · [交互图](short-term-qdii-inventory-2026-12-28/viewer.html)
- [L-370 跨境 ETF 暂卖的仓位与择时归因](short-term-qdii-timing-2026-12-28/RESULTS.md) · [方案](short-term-qdii-timing-2026-12-28/PLAN.md) · [交互图](short-term-qdii-timing-2026-12-28/viewer.html)
- [L-371 纳指与欧洲 ETF 暂卖及八只基金净值归因](short-term-qdii-resale-2026-12-28/RESULTS.md) · [方案](short-term-qdii-resale-2026-12-28/PLAN.md) · [交互图](short-term-qdii-resale-2026-12-28/viewer.html)
- [L-372 跨境 ETF 暂卖迟一天的同提示日复核](short-term-qdii-lag-2026-12-28/RESULTS.md) · [方案](short-term-qdii-lag-2026-12-28/PLAN.md) · [交互图](short-term-qdii-lag-2026-12-28/viewer.html)

### 春节前后从大盘 ETF 换到中盘

**有收益但未过线** · 六日净差 · 分钟模拟 +0.494 个百分点

内地 13 次收盘换仓，净值差贡献 2.375 个百分点，折溢价贡献 0.074。百万元先卖沪深 300、再买中证 500，12 年中 7 年领先。去掉最佳两年落后 0.327 个百分点，且换仓账户回撤更深。越南 ETF 四次仅一次领先，净均落后 2.888 个百分点，2026 年中盘基金溢价收窄抵消净值涨幅。

- [L-203 春节中盘换仓的分钟成交与容量](short-term-cny-minute-2026-12-25/RESULTS.md) · [方案](short-term-cny-minute-2026-12-25/PLAN.md) · [交互图](short-term-cny-minute-2026-12-25/viewer.html)
- [L-163 春节六日换仓，按已上市 ETF 复核 L-096](short-term-cny-etf-2026-12-25/RESULTS.md) · [方案](short-term-cny-etf-2026-12-25/PLAN.md)
- [L-187 春节六日早年补齐与台湾复核](short-term-cny-cross-2026-12-25/RESULTS.md) · [方案](short-term-cny-cross-2026-12-25/PLAN.md)
- [L-194 春节六日的行业与长假对照](short-term-cny-industry-2026-12-25/RESULTS.md) · [方案](short-term-cny-industry-2026-12-25/PLAN.md)
- [L-202 韩国春节中盘换仓与美股对照](short-term-seollal-2026-12-25/RESULTS.md) · [方案](short-term-seollal-2026-12-25/PLAN.md) · [交互图](short-term-seollal-2026-12-25/matrix.html)
- [L-311 越南春节六日中盘换仓与长假对照](short-term-tet-2026-12-27/RESULTS.md) · [方案](short-term-tet-2026-12-27/PLAN.md) · [交互图](short-term-tet-2026-12-27/viewer.html)
- [L-312 内地春节换仓的净值与折溢价归因](short-term-cny-nav-2026-12-27/RESULTS.md) · [方案](short-term-cny-nav-2026-12-27/PLAN.md) · [交互图](short-term-cny-nav-2026-12-27/viewer.html)

### 全市场急跌后买创业板 ETF

**有收益但未过线** · 5 日净均 +1.51%

账户年化 16.02%，最大回撤 37.72%。更早的指数样本未能复现，重复触发的窗口也不能当成独立机会。

- [L-175 全池急跌后的宽基反弹](short-term-shock-etf-2026-12-25/RESULTS.md) · [方案](short-term-shock-etf-2026-12-25/PLAN.md)
- [L-176 急跌后反弹的跨期、跨市场复算](short-term-replication-2026-12-25/RESULTS.md) · [方案](short-term-replication-2026-12-25/PLAN.md)
- [L-177 创新低股票减少与反弹扩散](short-term-breadth-2026-12-25/RESULTS.md) · [方案](short-term-breadth-2026-12-25/PLAN.md)
- [L-178 重复信号收益归因](short-term-repeat-2026-12-25/RESULTS.md) · [方案](short-term-repeat-2026-12-25/PLAN.md)
- [L-179 日本行业新低背离复核](short-term-repeat-2026-12-25/RESULTS.md) · [方案](short-term-repeat-2026-12-25/PLAN.md)

### 行业 ETF 轮动与同指数选基

**有收益但未过线** · 强势低申赎年化 +7.24%

同期等权年化 3.39%，但主池最大回撤 41.92%。交易费用翻倍后，两个股票基金池均亏损。

- [L-164 行业 ETF 申赎、价格和五日轮动](short-term-flow-2026-12-25/RESULTS.md) · [方案](short-term-flow-2026-12-25/PLAN.md)
- [L-188 同标的 ETF 五日选择](short-term-twins-2026-12-25/RESULTS.md) · [方案](short-term-twins-2026-12-25/PLAN.md)

### 同指数 ETF 只买未提示溢价的一只

**亏损或落后** · 日经账户累计差 −0.991 个百分点

仅一只提示溢价时，和买成交活跃的基金比较。日经组 142 个信号日平均领先 0.451 个百分点，持仓不重叠只能接 39 笔，十万元账户少 990.91 元。标普组少 1,118.05 元。纳指组多 1,231.22 元，34 笔中仅一次改变选择。三组均未过线。

- [L-366 同指数 ETF 溢价公告分歧选基](short-term-qdii-pairs-2026-12-28/RESULTS.md) · [方案](short-term-qdii-pairs-2026-12-28/PLAN.md) · [交互图](short-term-qdii-pairs-2026-12-28/viewer.html)

### 早盘急跌后买宽基 ETF

**亏损或落后** · 早盘急跌净均 −23.52 基点

402 次直接买入，加入量价确认后 176 次净均 −39.25 基点。已有底仓做 T 的盈利主要来自延后卖出。

- [L-205 早盘相对急跌与午后企稳](short-term-selloff-2026-12-25/RESULTS.md) · [方案](short-term-selloff-2026-12-25/PLAN.md) · [交互图](short-term-selloff-2026-12-25/viewer.html)
- [L-200 宽基 ETF 首小时量价及午后交易](short-term-etf-intraday-2026-12-25/RESULTS.md) · [方案](short-term-etf-intraday-2026-12-25/PLAN.md) · [交互图](short-term-etf-intraday-2026-12-25/inspect.html)
- [L-204 宽基分钟成交额与下跌价格冲击](short-term-absorption-2026-12-25/RESULTS.md) · [方案](short-term-absorption-2026-12-25/PLAN.md)
- [L-206 已有底仓与次日盘中反弹](short-term-inventory-2026-12-25/RESULTS.md) · [方案](short-term-inventory-2026-12-25/PLAN.md) · [交互图](short-term-inventory-2026-12-25/viewer.html)
- [L-167 宽基 ETF 隔夜价差与实际下单](short-term-overnight-2026-12-25/RESULTS.md) · [方案](short-term-overnight-2026-12-25/PLAN.md)

### 基金跨息与除息交易

**亏损或落后** · 股票 ETF 跨息净均 −0.035%

447 次机会。改用开盘价的优势到首小时结束已消失，公募 REITs 的跨息交易也依赖卖出时点。

- [L-213 股票 ETF 分红四个交易窗口](short-term-etf-dividend-2026-12-25/RESULTS.md) · [方案](short-term-etf-dividend-2026-12-25/PLAN.md) · [交互图](short-term-etf-dividend-2026-12-25/viewer.html)
- [L-214 跨息开盘价差与成交条件](short-term-etf-opening-2026-12-25/RESULTS.md) · [方案](short-term-etf-opening-2026-12-25/PLAN.md) · [交互图](short-term-etf-opening-2026-12-25/viewer.html)
- [L-276 公募 REITs 周内强弱与量变](short-term-reit-2026-12-27/RESULTS.md) · [方案](short-term-reit-2026-12-27/PLAN.md) · [交互图](short-term-reit-2026-12-27/viewer.html)
- [L-277 公募 REITs 分红前、跨息、除息后](short-term-reit-cash-2026-12-27/RESULTS.md) · [方案](short-term-reit-cash-2026-12-27/PLAN.md) · [交互图](short-term-reit-cash-2026-12-27/viewer.html)

### 周五买黄金或国债 ETF 与续做逆回购

**亏损或落后** · 黄金账户相对回购 · 10 万元起 −1,389 元

172 个周末，黄金平均领先 0.02 基点，滚动后落后回购。国债账户落后 10,557 元。已有底仓周五暂卖、周一买回也落后持有。

- [L-296 周五换黄金或国债 ETF，还是续做逆回购？](short-term-weekend-2026-12-27/RESULTS.md) · [方案](short-term-weekend-2026-12-27/PLAN.md) · [交互图](short-term-weekend-2026-12-27/viewer.html)

### 股票急跌后买黄金或国债避险

**亏损或落后** · 黄金午后一小时净均 −7.03 基点

股票早盘下跌至少 0.5% 的 186 天，十年国债净均 −6.01 基点。金价偏离和豆粕月报后的开盘追买也未过线。

- [L-201 早盘股票下挫与黄金、国债日内避险](short-term-haven-2026-12-25/RESULTS.md) · [方案](short-term-haven-2026-12-25/PLAN.md)
- [L-272 金交所午盘定价与黄金 ETF 次日交易](short-term-gold-clock-2026-12-26/RESULTS.md) · [方案](short-term-gold-clock-2026-12-26/PLAN.md) · [交互图](short-term-gold-clock-2026-12-26/viewer.html)
- [L-274 美国农业部月报与豆粕 ETF](short-term-meal-2026-12-27/RESULTS.md) · [方案](short-term-meal-2026-12-27/PLAN.md) · [交互图](short-term-meal-2026-12-27/viewer.html)

<a id="market-3"></a>

## 期货期权（12 组）

### 春节六日做多中证 500、做空沪深 300

**观察中** · 每次净均 · 各一手 +28,511 元

2016–2026 年用三月期指合约，11 次中 9 次盈利。IF 涨 1% 时，配对估算变动为 −7,395 至 +8,765 元。有分时的十年晚十五分钟净均 27,731 元，两腿错开并按不利价格模拟降至 10,031 元。同步成交未验证，与春节 ETF 风险重合。2016–2023 年同行配对后中盘股春节领先 0.098 个百分点，低于国庆的 0.171。

- [L-267 春节六日跨品种股指期货](short-term-cny-spread-2026-12-26/RESULTS.md) · [方案](short-term-cny-spread-2026-12-26/PLAN.md) · [交互图](short-term-cny-spread-2026-12-26/viewer.html)
- [L-271 春节股指期货分时成交核查](short-term-cny-fills-2026-12-26/RESULTS.md) · [方案](short-term-cny-fills-2026-12-26/PLAN.md) · [交互图](short-term-cny-fills-2026-12-26/viewer.html)
- [L-268 春节六日与公历二月](short-term-cny-calendar-2026-12-26/RESULTS.md) · [方案](short-term-cny-calendar-2026-12-26/PLAN.md) · [交互图](short-term-cny-calendar-2026-12-26/viewer.html)
- [L-287 春节期指、转债和回购分账](short-term-shared-cash-2026-12-27/RESULTS.md) · [方案](short-term-shared-cash-2026-12-27/PLAN.md) · [交互图](short-term-shared-cash-2026-12-27/viewer.html)
- [L-290 春节中盘的前期超跌与市场风险](short-term-cny-rebound-2026-12-27/RESULTS.md) · [方案](short-term-cny-rebound-2026-12-27/PLAN.md) · [交互图](short-term-cny-rebound-2026-12-27/viewer.html)
- [L-326 春节期指五分钟价量核对](short-term-cny-quotes-2026-12-28/RESULTS.md) · [方案](short-term-cny-quotes-2026-12-28/PLAN.md) · [交互图](short-term-cny-quotes-2026-12-28/viewer.html)
- [L-351 春节中盘的同行配对和复市量价](short-term-cny-pairs-2026-12-28/RESULTS.md) · [方案](short-term-cny-pairs-2026-12-28/PLAN.md) · [交互图](short-term-cny-pairs-2026-12-28/viewer.html)

### BTC 高资金费时买现货、卖等量永续合约

**观察中** · 10 日净均 +0.265%

Binance 十日净均，ETH +0.331%、BCH +0.345%、XRP +0.441%。Bybit、OKX 复核均未过线。OKX 两个一万 USDT 账户，BTC 亏 21.87、ETH 赚 46.59，计入年化 4% 占款后均亏。2023 年起四币双倍成本均亏。62 笔按逐笔同秒同向限量，扣占款后 BTC、ETH、XRP 均亏，BCH 一笔两小时未平清。未验证实际成交。

- [L-300 资金费高时买现货、卖永续，能覆盖双边成本吗？](short-term-funding-2026-12-27/RESULTS.md) · [方案](short-term-funding-2026-12-27/PLAN.md) · [交互图](short-term-funding-2026-12-27/viewer.html)
- [L-301 高资金费配对换到 Bybit，十日收益能复现吗？](short-term-bybit-2026-12-27/RESULTS.md) · [方案](short-term-bybit-2026-12-27/PLAN.md) · [交互图](short-term-bybit-2026-12-27/viewer.html)
- [L-319 高资金费配对扩展至 BCH 与 XRP](short-term-funding-risk-2026-12-27/RESULTS.md) · [方案](short-term-funding-risk-2026-12-27/PLAN.md) · [交互图](short-term-funding-risk-2026-12-27/viewer.html)
- [L-322 高资金费配对的逐秒成交审计](short-term-funding-sync-2026-12-27/RESULTS.md) · [方案](short-term-funding-sync-2026-12-27/PLAN.md) · [交互图](short-term-funding-sync-2026-12-27/viewer.html)
- [L-340 OKX 高资金费十日配对与三所重叠](short-term-okx-2026-12-28/RESULTS.md) · [方案](short-term-okx-2026-12-28/PLAN.md) · [交互图](short-term-okx-2026-12-28/viewer.html)

### BTC 高资金费时用现货抵押、卖出币本位永续

**观察中** · 10 日净均 +0.216%

ETH 十日净均 +0.217%。两币与线性合约持仓日高度重合。BTC、ETH 分钟最大回撤为 0.865%、4.306%。每户起始 1 万 USDT，2023 年起限量并扣年化 4% 占款后分别亏 75.11、43.17 USDT。2025 年起各只触发一天。

- [L-333 币本位永续对冲与资金费](short-term-inverse-carry-2026-12-28/RESULTS.md) · [方案](short-term-inverse-carry-2026-12-28/PLAN.md) · [交互图](short-term-inverse-carry-2026-12-28/viewer.html)
- [L-335 币本位对冲的分钟净值与回撤](short-term-inverse-nav-2026-12-28/RESULTS.md) · [方案](short-term-inverse-nav-2026-12-28/PLAN.md) · [交互图](short-term-inverse-nav-2026-12-28/viewer.html)

### 买宽基 ETF 前先用股指期货过夜

**有收益但未过线** · 中证 500 比收盘买平均省 2.71 基点

中证 500 直接等次日开盘也能省 1.85 基点，加期指后 2023 年起比收盘买多付 0.30 基点。中证 1000 加期指省 6.46 基点，两边延到首小时末只省 0.35 基点。四组最差 5% 订单的平均支出偏差均缩小，均有订单触及成交限制。

- [L-344 宽基买单先用股指期货过夜](short-term-index-night-2026-12-28/RESULTS.md) · [方案](short-term-index-night-2026-12-28/PLAN.md) · [交互图](short-term-index-night-2026-12-28/viewer.html)

### BTC 季度合约溢价超 36 基点时买现货、卖期货

**有收益但未过线** · 10 日净均 +0.072%

交割前十个自然日入场。BTC 仅 3 次，ETH 仅 4 次，后者净均 +0.078%。两币共涉及 4 个季度，逐秒配对有 3 笔无法限量退出。双倍交易成本或计入年化 4% 持仓资金成本后，两账户均亏。

- [L-304 季度合约临近交割，买现货卖期货能留下多少溢价？](short-term-quarterly-2026-12-27/RESULTS.md) · [方案](short-term-quarterly-2026-12-27/PLAN.md) · [交互图](short-term-quarterly-2026-12-27/viewer.html)

### 沪深 300 期权合成期货与当月期指做价差

**亏损或落后** · 每月净均 · 五日开盘组 −1,068 元

按昨收价差选方向，82 个月含空月。三种指数、两个窗口共 60 次分腿限价模拟，只有 1 次三腿齐全。29 次即使等到收盘，也有合约从未触及限价。

- [L-308 股指期货与合成期货的三腿价差](short-term-parity-2026-12-27/RESULTS.md) · [方案](short-term-parity-2026-12-27/PLAN.md) · [交互图](short-term-parity-2026-12-27/viewer.html)

### 金银夜盘方向与日盘尾段交易

**亏损或落后** · 沪金尾盘净均 −5.888 基点

沪金跟随自身夜盘方向共 2,094 天。八条规则仅扣手续费就全亏。按黄金夜盘方向交易白银，毛均 +0.905 基点，扣费和滑点后 −9.575 基点。

- [L-328 金银夜盘方向与日盘尾段](short-term-metals-2026-12-28/RESULTS.md) · [方案](short-term-metals-2026-12-28/PLAN.md) · [交互图](short-term-metals-2026-12-28/viewer.html)

### 股指期货早盘定方向，尾盘顺势或反转

**亏损或落后** · 尾盘净均 −5.456 基点

沪深 300 顺势持有二十分钟，1,495 个信号日毛均 +1.313 基点。八条规则扣费后全期均亏。早盘绝对变动至少 1% 的顺势组降费后净均 +4.501 基点，去最佳日降至 −0.869 基点。

- [L-327 股指期货开盘半小时与尾盘方向](short-term-intraday-2026-12-28/RESULTS.md) · [方案](short-term-intraday-2026-12-28/PLAN.md) · [交互图](short-term-intraday-2026-12-28/viewer.html)

### 股指期货贴水、展期与替换 ETF

**亏损或落后** · 固定替换扣费后 4 组均负

中证 1000 期指贴水至少 30 基点仅 31 笔，后半段净差只剩 +0.31 基点。交割和移仓相关规则均未过线。

- [L-278 股指期货临时替换宽基 ETF](short-term-basis-carry-2026-12-27/RESULTS.md) · [方案](short-term-basis-carry-2026-12-27/PLAN.md) · [交互图](short-term-basis-carry-2026-12-27/viewer.html)
- [L-169 股指期货交割前后 ETF](short-term-expiry-2026-12-25/RESULTS.md) · [方案](short-term-expiry-2026-12-25/PLAN.md)
- [L-229 股指期货跨期价差与宽基 ETF](short-term-futures-basis-2026-12-26/RESULTS.md) · [方案](short-term-futures-basis-2026-12-26/PLAN.md) · [交互图](short-term-futures-basis-2026-12-26/viewer.html)
- [L-269 股指期货移仓与价差交易](short-term-roll-2026-12-26/RESULTS.md) · [方案](short-term-roll-2026-12-26/PLAN.md) · [交互图](short-term-roll-2026-12-26/viewer.html)
- [L-270 国债期货大幅涨跌与增减仓](short-term-treasury-2026-12-26/RESULTS.md) · [方案](short-term-treasury-2026-12-26/PLAN.md) · [交互图](short-term-treasury-2026-12-26/viewer.html)

### 期权到期卖看跌与数据公布前买跨式

**亏损或落后** · 中证 1000 五日卖看跌 · 一张累计 −149,095 元

看跌期权卖方各组胜率在 61.5% 至 70.2% 之间，仍可能大亏。CPI 和 PMI 前买跨式的六组净均都为负。

- [L-285 股指期权到期周与到期日卖看跌](short-term-putwrite-2026-12-27/RESULTS.md) · [方案](short-term-putwrite-2026-12-27/PLAN.md) · [交互图](short-term-putwrite-2026-12-27/viewer.html)
- [L-286 统计局公布 CPI 与 PMI 前买跨式](short-term-option-event-2026-12-27/RESULTS.md) · [方案](short-term-option-event-2026-12-27/PLAN.md) · [交互图](short-term-option-event-2026-12-27/viewer.html)
- [L-250 股指期权看跌看涨成交与持仓比](short-term-pcr-2026-12-26/RESULTS.md) · [方案](short-term-pcr-2026-12-26/PLAN.md) · [交互图](short-term-pcr-2026-12-26/viewer.html) · [期权分组与压力测试](short-term-pcr-2026-12-26/TABLES.md)

### BTC、ETH 季度与永续合约的十日价差

**亏损或落后** · 10 日净均 -0.058%

BTC 卖季度买永续 90 天，价差平均赚 10.00 基点，资金费和交易成本合计支出 15.75 基点。两币两个方向净均全负。每分钟最多占两腿较小成交量的 1% 时，129 笔模拟交易仅 11 笔能在五分钟内覆盖开仓和平仓。

- [L-337 季度与永续合约的十日价差](short-term-perp-quarter-2026-12-28/RESULTS.md) · [方案](short-term-perp-quarter-2026-12-28/PLAN.md) · [交互图](short-term-perp-quarter-2026-12-28/viewer.html)

### BTC 跨平台做空高费率永续、做多低费率永续

**亏损或落后** · 10 日净均 -0.051%

Binance 与 Bybit 日费差超过 2.7 基点后配对，BTC 192 个起点，ETH 162 个起点。十天只收到按当日费差外推的约 18%，未覆盖成本。两所各放 5,000 USDT，BTC 账户亏 269.72，ETH 亏 232.65。

- [L-316 跨平台收取永续合约的资金费差](short-term-perp-gap-2026-12-27/RESULTS.md) · [方案](short-term-perp-gap-2026-12-27/PLAN.md) · [交互图](short-term-perp-gap-2026-12-27/viewer.html)

<a id="market-4"></a>

## 现金管理（4 组）

### 闲置现金午后做一天期逆回购

**观察中** · 每 10 万元每年多得 约 150 元

988 个交易日，沪深 13 点后出借比 15 点后年化多约 15 基点。追高换期限的 80 次都少赚。另查 89 天，14:55 比 15:05 沪深方向相反。115 个持股账户中，统一回购时点后，跑赢纯现金的从 65 户降至 51 户。仅限当天确定不用的钱。

- [L-265 一天期逆回购日内时点与跨所选择](short-term-repo-clock-2026-12-26/RESULTS.md) · [方案](short-term-repo-clock-2026-12-26/PLAN.md) · [交互图](short-term-repo-clock-2026-12-26/viewer.html)
- [L-281 逆回购同到期报价与多日时点](short-term-repo-match-2026-12-27/RESULTS.md) · [方案](short-term-repo-match-2026-12-27/PLAN.md) · [交互图](short-term-repo-match-2026-12-27/viewer.html)
- [L-315 股票收盘前后十分钟的一天期逆回购](short-term-repo-fill-2026-12-27/RESULTS.md) · [方案](short-term-repo-fill-2026-12-27/PLAN.md) · [交互图](short-term-repo-fill-2026-12-27/viewer.html)
- [L-330 短线账户的利息与选股盈亏](short-term-repo-balance-2026-12-28/RESULTS.md) · [方案](short-term-repo-balance-2026-12-28/PLAN.md) · [交互图](short-term-repo-balance-2026-12-28/viewer.html)

### 逆回购按午间利率挂单，没成交再补做

**亏损或落后** · 沪市每十万元累计差额 −115.70 元

一天期逆回购 988 天，严格超过挂单利率才计成交，其余等到 15 点后补做。沪深比 13 点后直接出借分别少赚 115.70 和 78.96 元。即使碰价全成，也只多得 2.91 元和少得 0.28 元。

- [L-394 逆回购按午间利率挂单，没成交再补做](short-term-repo-limit-2026-12-29/RESULTS.md) · [方案](short-term-repo-limit-2026-12-29/PLAN.md) · [交互图](short-term-repo-limit-2026-12-29/viewer.html)

### 华宝添益日内买卖、银华日利与逆回购

**亏损或落后** · 11 万元相对午后回购累计 −1,733.08 元

货币 ETF 开盘买入 1,000 份，午后卖出再做 GC001。988 天华宝添益交易亏 1,588 元，回购利息少 145.08 元。即使开盘不让价，卖出只让一厘也少赚 745.08 元。两只基金八组均落后。

- [L-338 货币 ETF 日内买卖后做逆回购](short-term-cash-intraday-2026-12-28/RESULTS.md) · [方案](short-term-cash-intraday-2026-12-28/PLAN.md) · [交互图](short-term-cash-intraday-2026-12-28/viewer.html)

### 买折价货币 ETF 代替逆回购

**亏损或落后** · 11 万元比纯回购少赚 264.93 元

近九年半，周五以 100 元限价买华宝添益最接近纯逆回购，三种做法都落后。回购倒挂后转买国债的账户也落后。

- [L-224 折价货币 ETF 与回购现金](short-term-newcb-cash-2026-12-26/RESULTS.md) · [方案](short-term-newcb-cash-2026-12-26/PLAN.md) · [交互图](short-term-newcb-cash-2026-12-26/viewer.html)
- [L-186 交易所逆回购与短线闲置现金](short-term-repo-2026-12-25/RESULTS.md) · [方案](short-term-repo-2026-12-25/PLAN.md)
- [L-225 两市回购倒挂与国债防守](short-term-funding-2026-12-26/RESULTS.md) · [方案](short-term-funding-2026-12-26/PLAN.md) · [交互图](short-term-funding-2026-12-26/viewer.html)

<a id="market-5"></a>

## 海外市场（29 组）

### 美联储两次议息之间，偶数周买宽基 ETF

**有收益但未过线** · 5 日净均 +0.281%

预定政策声明后第 8 和第 18 个交易日收盘买入 SPY，持有五日。395 笔比紧邻前五日的毛收益平均高 16.15 基点，2022 年起反而低 50.13 基点。同期 QQQ、IWM、OEF 也都落后。

- [L-390 美联储两次议息之间，偶数周买宽基 ETF](short-term-etf-2026-12-29/RESULTS.md) · [方案](short-term-etf-2026-12-29/PLAN.md) · [交互图](short-term-etf-2026-12-29/viewer.html)

### 美股节前最后一天买宽基 ETF

**有收益但未过线** · SPY 相对普通日 +1.10 基点

223 次，SPY 节前净均 +3.64 基点，领先普通日 1.10 基点，单边成本约 5.55 基点即持平。IWM 净均 +8.42 基点，领先仅 0.03 基点。排除 27 次提前收市或单独剔除 2008 年，四只基金都落后。

- [L-349 美股节前最后一天买宽基 ETF](short-term-preholiday-2026-12-28/RESULTS.md) · [方案](short-term-preholiday-2026-12-28/PLAN.md) · [交互图](short-term-preholiday-2026-12-28/viewer.html)

### 欧洲央行公告后欧元利率与欧股同涨，收盘买 SPY

**有收益但未过线** · 收盘至次收净均 +6.31 基点

完整发布窗口后仅 37 笔，入场前 SPY 已平均涨 46.45 基点。去掉收益最高五笔后净均 −15.22 基点，其余 11 条股债规则扣费后都亏损。

- [L-302 欧洲央行公告后，美股与美债还能跟涨吗？](short-term-ecb-2026-12-27/RESULTS.md) · [方案](short-term-ecb-2026-12-27/PLAN.md) · [交互图](short-term-ecb-2026-12-27/viewer.html)

### 港股利润改善且公告后高开

**有收益但未过线** · 10 日净均 +3.03%

112 个可比日相对对照多 1.98 个百分点，去掉最佳十天仅剩 0.011 个百分点。单账户年化 0.86%。178 次中有 33 次在正式业绩前 120 天内查到盈喜，贡献全组净均的 37%。

- [L-184 港股业绩公告及跳空](short-term-gap-hk-2026-12-25/RESULTS.md) · [方案](short-term-gap-hk-2026-12-25/PLAN.md)

### 美股行业分化时买弱势行业

**有收益但未过线** · 5 日净均 +0.75%

市场没涨且分化明显时买入，361 笔。早期美国样本落后等权，A 股样本的主要收益来自整体反弹。

- [L-170 美股行业异常分化](short-term-dispersion-2026-12-25/RESULTS.md) · [方案](short-term-dispersion-2026-12-25/PLAN.md)
- [L-172 异常分化后买弱行业的跨期与跨市场复核](short-term-dispersion-cross-2026-12-25/RESULTS.md) · [方案](short-term-dispersion-cross-2026-12-25/PLAN.md)

### 港股通暂停期间持有港股

**有收益但未过线** · 暂停期间净均 +0.714%

46 段假期。互联互通开通前已有类似现象，重开首日日内净均 −0.606%。

- [L-257 港股通假期中断与重开](short-term-south-holidays-2026-12-26/RESULTS.md) · [方案](short-term-south-holidays-2026-12-26/PLAN.md) · [交互图](short-term-south-holidays-2026-12-26/viewer.html)
- [L-258 互联互通开通前的港股假期对照](short-term-south-placebo-2026-12-26/RESULTS.md) · [方案](short-term-south-placebo-2026-12-26/PLAN.md) · [交互图](short-term-south-placebo-2026-12-26/viewer.html)
- [L-259 港股通重开日与恒指反向产品](short-term-hk-inverse-2026-12-26/RESULTS.md) · [方案](short-term-hk-inverse-2026-12-26/PLAN.md) · [交互图](short-term-hk-inverse-2026-12-26/viewer.html)
- [L-165 沪深南向成交分歧与盈富](short-term-hk-2026-12-25/RESULTS.md) · [方案](short-term-hk-2026-12-25/PLAN.md)

### 月末买美国长期国债 ETF

**有收益但未过线** · 末三日净均 +25.15 基点

TLT 共 291 个月。2019 年起优势减弱，沪市两只国债 ETF 净均均负。

- [L-180 月末国债 ETF 最后三日](short-term-bond-end-2026-12-25/RESULTS.md) · [方案](short-term-bond-end-2026-12-25/PLAN.md)
- [L-181 美债拍卖后三日](short-term-auction-2026-12-25/RESULTS.md) · [方案](short-term-auction-2026-12-25/PLAN.md)
- [L-249 股债权重偏离与月季末再平衡](short-term-mix-rebalance-2026-12-26/RESULTS.md) · [方案](short-term-mix-rebalance-2026-12-26/PLAN.md) · [交互图](short-term-mix-rebalance-2026-12-26/viewer.html) · [股债再平衡逐项核查](short-term-mix-rebalance-2026-12-26/TABLES.md)
- [L-260 公司债 ETF 折价、份额收缩及价格发现](short-term-credit-discount-2026-12-26/RESULTS.md) · [方案](short-term-credit-discount-2026-12-26/PLAN.md) · [交互图](short-term-credit-discount-2026-12-26/viewer.html)

### 台股阴缩阳放后买入

**有收益但未过线** · 5 日净均 +1.148%

2026 年前五个月五日净均 +1.148%，2025 年下半年复核为 −0.211%。两期法人净买比例分别高 6.24 和 3.19 个百分点，无法据此判断持续建仓。

- [L-266 台湾阴缩阳放与分类净买入](short-term-tw-flow-2026-12-26/RESULTS.md) · [方案](short-term-tw-flow-2026-12-26/PLAN.md) · [交互图](short-term-tw-flow-2026-12-26/viewer.html)
- [L-318 台股阴缩阳放与三大法人净买入跨期复核](short-term-tw-replica-2026-12-27/RESULTS.md) · [方案](short-term-tw-replica-2026-12-27/PLAN.md) · [交互图](short-term-tw-replica-2026-12-27/viewer.html)

### 美联储发布经济预测前一晚买入 SPY

**有收益但未过线** · 隔夜净均 +3.18 基点

54 个预测会议夜，SPY 扣费后落后普通议息夜毛均 10.47 基点。同期美债 ETF 中，IEF 净均 −4.20 基点，TLT +2.93 基点。各去掉最赚的五晚，三只都亏损。

- [L-321 发布经济预测的议息夜](short-term-fed-eve-2026-12-27/RESULTS.md) · [方案](short-term-fed-eve-2026-12-27/PLAN.md) · [交互图](short-term-fed-eve-2026-12-27/viewer.html)

### 原油和成品油同时去库后买能源股

**有收益但未过线** · 三日净均 · 双降 +28.62 基点

美国 EIA 周报后次日买 XLE，174 笔中 101 笔盈利。去掉最佳五笔只剩 5.64 基点，2012–2018 年跑输标普 500。四种库存组合均未过线。

- [L-313 美国石油库存周报后买能源股](short-term-oil-2026-12-27/RESULTS.md) · [方案](short-term-oil-2026-12-27/PLAN.md) · [交互图](short-term-oil-2026-12-27/viewer.html)

### 周末比特币跌超 2%，周日买入持有一天

**亏损或落后** · 持有 24 小时净均 −0.784%

Kraken 美元现货，2018 至 2025 年共 54 笔，20 笔途中回到周五价格，23 笔按时卖出后盈利。毛均 +0.113%，扣费后前后四年均亏。固定每笔 1,000 美元有 19 笔超过买卖任一侧五分钟成交量的 1%。

- [L-414 周末比特币跌超 2%，等周日傍晚买入能回补吗？](short-term-weekend-gap-2026-12-29/RESULTS.md) · [方案](short-term-weekend-gap-2026-12-29/PLAN.md) · [交互图](short-term-weekend-gap-2026-12-29/viewer.html)

### 稳定币跌破 0.99 美元，等回到一美元再卖

**亏损或落后** · USDT 每笔净均 −0.125%

Kraken 美元现货，等五分钟进场，最长持有约 72 小时。USDT 10 笔，DAI 6 笔净均 −0.221%。USDC 两笔净均 +0.348%，双倍成本转负。UST 一笔净亏 30.456%。固定每次投入 1,000 美元时，19 笔中 17 笔超过买或卖时段成交量的 1%。

- [L-410 稳定币跌破 0.99 美元，等回到一美元再卖](short-term-stablecoin-2026-12-29/RESULTS.md) · [方案](short-term-stablecoin-2026-12-29/PLAN.md) · [交互图](short-term-stablecoin-2026-12-29/viewer.html)

### 巴西零股相对整手异常贵或便宜，次日买整手

**亏损或落后** · 零股偏贵后整手盘中净均 −21.97 基点

同股零股相对整手的溢价比过去 20 日中位数高或低至少 50 基点，各配成 3,463 和 3,209 对。零股偏贵时次日买整手毛均 +8.00 基点，未覆盖成本。偏便宜时净均 −50.68 基点。均价差收窄不代表能同步成交。

- [L-406 巴西零股相对整手异常贵或便宜，次日买整手](short-term-brazil-odd-2026-12-29/RESULTS.md) · [方案](short-term-brazil-odd-2026-12-29/PLAN.md) · [交互图](short-term-brazil-odd-2026-12-29/viewer.html)

### 巴西同公司两类股票涨幅分化后买落后股

**亏损或落后** · 落后股成交较少时盘中净均 −47.46 基点

普通股与优先股日内涨幅差至少 1 个百分点。落后股成交较少、较多分别有 2,875 和 2,933 个信号。隔夜相对追回约 21 和 22 基点，次日开盘才买，两组费前都亏损。成交较多组净均 −39.07 基点。

- [L-402 巴西同公司两类股票涨幅分化后买落后股](short-term-brazil-pairs-2026-12-29/RESULTS.md) · [方案](short-term-brazil-pairs-2026-12-29/PLAN.md) · [交互图](short-term-brazil-pairs-2026-12-29/viewer.html)

### 三倍 ETF 估算卖压偏高，次日盘中买美股宽基

**亏损或落后** · QQQ 次日盘中净均 −13.31 基点

QQQ 共 353 笔，配对成功 206 笔，落后对照 23.42 基点。SPY 共 294 笔，净均 −5.48 基点，配对后落后 8.96 基点。估算卖压未用基金实际订单核验。

- [L-400 三倍 ETF 估算卖压偏高，次日盘中买美股宽基](short-term-leverage-flow-2026-12-29/RESULTS.md) · [方案](short-term-leverage-flow-2026-12-29/PLAN.md)

### 巴西普通股和优先股的阴缩阳放

**亏损或落后** · 两日形态次日盘中净均 −0.375%

昨阴缩量今阳放量 1,779 个配对日，十日反复出现 1,916 日。次日开盘买、末笔卖，两种形态不扣费也落后相近股票 1.39 和 3.65 基点。日线不能识别庄家建仓。

- [L-398 巴西普通股和优先股的阴缩阳放](short-term-brazil-2026-12-29/RESULTS.md) · [方案](short-term-brazil-2026-12-29/PLAN.md) · [交互图](short-term-brazil-2026-12-29/viewer.html)

### 美国国债 ETF 派息后，次日再投资能否推高价格

**亏损或落后** · TLT 派息次日净均 −16.74 基点

派息日收盘买入、次日收盘卖出，三只 ETF 各 290 笔，毛均都为负。TLT 落后同月同星期对照 22.56 基点。IEF 和 SHY 的净均分别为 −12.39 和 −10.07 基点。

- [L-396 美国国债 ETF 派息后，次日再投资能否推高价格](short-term-etf-pay-2026-12-29/RESULTS.md) · [方案](short-term-etf-pay-2026-12-29/PLAN.md)

### 美债一级交易商获配偏高，交割后买国债 ETF

**亏损或落后** · 5 日净均 +0.12%

TLT 交割日收盘买入，全部 82 笔净均为正。有同年同类对照的 76 笔净均为 −0.58 基点，落后对照 25.08 基点。IEF 全部 83 笔净均为 −9.89 基点。2022 年起两只都亏。

- [L-391 美债一级交易商获配偏高，交割后买国债 ETF](short-term-auction-us-2026-12-29/RESULTS.md) · [方案](short-term-auction-us-2026-12-29/PLAN.md)

### 美股宽基盘中下跌后收盘限价买入

**亏损或落后** · SPY 触发夜净均 −7.33 基点

按开盘价的 99% 挂收盘限价单，次日开盘卖出。SPY、QQQ、IWM、OEF 触发后隔夜毛均为 +2.66 至 +5.83 基点，单边扣 5 基点后净均为 −7.33 至 −4.17 基点。四个现金账户均亏损，日线无法验证竞价成交。

- [L-373 美股宽基盘中下跌后收盘限价买入](short-term-overnight-loc-2026-12-28/RESULTS.md) · [方案](short-term-overnight-loc-2026-12-28/PLAN.md) · [交互图](short-term-overnight-loc-2026-12-28/viewer.html)

### 印度开盘限价与盘中续单

**亏损或落后** · 前 30 名卖单日均增益 −8.85 基点

印度 NSE 共 862 个计划日。成交额前 30 名挂高于昨收 1.5% 的卖单，收盘补回。开盘成交笔均 +31.04 基点，盘中成交笔均 −30.66 基点。两层买卖四项均亏，固定名单卖出也落后于持股不动。未验证撤单和实际成交。

- [L-368 印度开盘限价与盘中续单](short-term-open-pressure-2026-12-28/RESULTS.md) · [方案](short-term-open-pressure-2026-12-28/PLAN.md) · [交互图](short-term-open-pressure-2026-12-28/viewer.html)

### 印度阴缩阳放与高交割占比

**亏损或落后** · 两日形态次日盘中净均 −0.425%

印度 NSE 共 862 个可用信号日。昨阴缩量、今阳放量与十日反复阴缩阳放的交割占比，比同走势对照低 1.027、3.165 个百分点。叠加高交割后相对少亏，四组扣费前均亏。交割量无法识别庄家建仓。只测次日开盘至收盘。

- [L-367 印度阴缩阳放与交割占比](short-term-volume-delivery-2026-12-28/RESULTS.md) · [方案](short-term-volume-delivery-2026-12-28/PLAN.md) · [交互图](short-term-volume-delivery-2026-12-28/viewer.html)

### 美股月度期权到期周买宽基 ETF

**亏损或落后** · OEF 相对相邻周 −13.85 基点

298 个月，标普 100 基金 OEF 到期周扣费后平均赚 4.93 基点，落后相邻两周毛均 13.85 基点。四只基金即使对照也扣费仍落后，整股限价账户恰好避开 2020 年 3 月的大跌。

- [L-347 美股月度期权到期周买宽基 ETF](short-term-option-week-2026-12-28/RESULTS.md) · [方案](short-term-option-week-2026-12-28/PLAN.md) · [交互图](short-term-option-week-2026-12-28/viewer.html)

### 台股投信净买入金额前五名

**亏损或落后** · 5 日净均 -1.233%

2025 年上半年，投信当日净买金额前五名共 485 次入榜，五日净均 −1.233%。配对后净均减对照毛均为 +0.118 个百分点，重估超期退出后变为 −0.291 个百分点。随后五日投信净买率差在三段分别为 +27.89、+26.28、+29.00 个百分点。2026 年 1 至 5 月跟买净均 +2.529%，双方扣费后落后对照 1.030 个百分点。四榜均未过线。

- [L-360 台股投信买入榜和五日收益](short-term-taiwan-flow-2026-12-28/RESULTS.md) · [方案](short-term-taiwan-flow-2026-12-28/PLAN.md) · [交互图](short-term-taiwan-flow-2026-12-28/viewer.html)

### VIX 期货升水时买反向波动率 ETF

**亏损或落后** · 5 日净均 -0.05%

升水买 SVXY 的 1,812 个信号中，56.7% 赚钱，最差一笔亏 34.2%。倒挂买 VIXY 的五日净均为 −1.342%。六组中唯一净均为正的一组，跳过重叠交易后平均亏 1.220%。

- [L-307 波动率期货升水与倒挂，买入正反向 ETF](short-term-vx-curve-2026-12-27/RESULTS.md) · [方案](short-term-vx-curve-2026-12-27/PLAN.md) · [交互图](short-term-vx-curve-2026-12-27/viewer.html)

### 港股盈喜和盈利预警后买入

**亏损或落后** · 10 日净均 -2.351%

预告后等一个完整交易日再买入。盈喜组 466 天，盈利预警组 354 天，后者十日净均 −1.727%。双方扣费后分别落后对照 1.129 和 1.022 个百分点。按首日涨跌拆分后也没有一组过线。

- [L-324 港股盈喜和盈利预警后买入](short-term-hk-disclosure-2026-12-27/RESULTS.md) · [方案](short-term-hk-disclosure-2026-12-27/PLAN.md) · [交互图](short-term-hk-disclosure-2026-12-27/viewer.html)

### 亚太休市时买入美国上市的当地 ETF

**亏损或落后** · 七地偏弱组隔夜净均 −19.02 基点

相对标普偏弱时收盘买、次开卖，416 天平均亏损。偏强组有匹配的 431 天净均 −17.96 基点。香港、澳洲偏强组虽有盈利，前者后期落后对照，后者仅 32 次。

- [L-298 亚太休市时，美股挂牌的当地 ETF 隔夜反弹吗？](short-term-asia-closed-2026-12-27/RESULTS.md) · [方案](short-term-asia-closed-2026-12-27/PLAN.md) · [交互图](short-term-asia-closed-2026-12-27/viewer.html)

### VIX 上升、VVIX 下降后买标普 500 ETF

**亏损或落后** · 5 日净均 +0.03%

336 次信号，次日开盘买 SPY。按相同费用，比两项指标一起上升的相似交易日低 22.03 基点。跳过重叠交易后，账户最大回撤 22.95%。两个方向分别买股票和长债均未过线。

- [L-291 VIX 与 VVIX 反向变化后的股债 ETF](short-term-vvix-2026-12-27/RESULTS.md) · [方案](short-term-vvix-2026-12-27/PLAN.md) · [交互图](short-term-vvix-2026-12-27/viewer.html)

### 美国就业、通胀和议息公告后追涨

**亏损或落后** · 就业与 CPI 日内净均 6 组均负

279 个就业报告日，标普 500 ETF 平均高开 6.70 基点，开盘后至收盘毛均 −2.94 基点。隔夜涨幅无法在开盘后补买。

- [L-288 就业和 CPI 公布后的股债 ETF](short-term-bls-2026-12-27/RESULTS.md) · [方案](short-term-bls-2026-12-27/PLAN.md) · [交互图](short-term-bls-2026-12-27/viewer.html)
- [L-166 议息日之后的延续与反转](short-term-us-2026-12-25/RESULTS.md) · [方案](short-term-us-2026-12-25/PLAN.md)
- [L-168 美股隔夜冲击与港股、A 股开盘](short-term-pacific-2026-12-25/RESULTS.md) · [方案](short-term-pacific-2026-12-25/PLAN.md)

### 跨月轮动与行业卖压反弹

**亏损或落后** · 跨月相对同费对照 −0.07 基点

美国以外十二地的跨月研究均未过线。美股行业反弹组合去掉相对表现最好的十个月后也落后。

- [L-280 美国以外十二地跨月 ETF](short-term-world-turn-2026-12-27/RESULTS.md) · [方案](short-term-world-turn-2026-12-27/PLAN.md) · [交互图](short-term-world-turn-2026-12-27/viewer.html)
- [L-279 月末付款前卖压与行业 ETF 动量](short-term-cash-demand-2026-12-27/RESULTS.md) · [方案](short-term-cash-demand-2026-12-27/PLAN.md) · [交互图](short-term-cash-demand-2026-12-27/viewer.html)
