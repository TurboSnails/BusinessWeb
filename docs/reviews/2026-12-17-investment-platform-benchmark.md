# 投资产品对标与改进决策｜2026-12-17

对照 31 个产品，另查「指数全景」原仓库。本站基线为 `d86e6d2d0`。数量来自当日仓库快照，结论针对产品与数据流程，不评价证券的投资价值。

**建议保留已有的研究方法，把下一轮投入集中在两个问题上。每个数字在此处能不能用？新证据出现后，我上次写的判断还成立吗？**

本站已有 5 个市场分组、1,577 份公司档案、三情景、自动现金流折现估值（DCF）、候选决策记录、组合模拟和[研究登记台账](../research/LEDGER.md)。[投资导航](../../src/data/siteMap.ts)的 6 个分区共有 74 个链接位，含同页不同页签。继续加栏目解决不了以下三个实际问题。

1. **同一估值在不同页面拥有不同效力。** 公司页已经暂停的情景，进入精简列表时丢掉暂停标记。读者在另一页却能看到由它算出的门槛价。另有期限不同的数值参与同一计算。此类错误优先于新功能。
2. **同一家公司的信息被拆在多个地方。** 以 NVDA 为例，数据中心已有 9 条机构变动，公司页却没接入。8 条是维持评级并下调目标价，另 1 条是首次覆盖。把它们写成 9 次下调评级就会改变读者理解。研究、外部意见、个人决定应分开显示，但能从同一个证券进入。
3. **已知与未知的边界不够清楚。** 17 份科技 ETF 持仓只有 QQQ 和 SPY 带完整持仓列表字段。其余 15 份仅含前 15 大，权重覆盖从 QQEW 的 34.45% 到 SMH 的 86.12%。若组合有 20% 是 QQEW，约 13.11% 的组合权重尚未展开。直接用已知重合度判断分散程度会过度乐观。

## 首轮决定与复核

| 优先级 | 原问题和处理 | 复核依据与保留边界 |
|---|---|---|
| P0 | [暂停估值](../../src/data/scenarioPrice.ts)统一在计算前排除，历史详情留存。列表升级到 v4，旧缓存回退全量。 | 全库 261 家至少一档暂停但仍留有历史价格。与大师持仓匹配的 21 家中，产生门槛价的从 21 降到 0，全量和精简结果一致。UBER 退出「可研究买入」档。持仓函数测试的 233 家美股样本可用悲观与基准价对从 233 降到 0，样本数不代表用户持仓数。 |
| P0 | [估值对账](../../src/features/valuation-reconcile/reconcile.ts)单列未来情景，移出当前权重、方向和离散度，取消[新增提醒的未来价预填](../../src/features/candidates/priceAlert.ts)。 | 46 条明确标未来，沪深 25、港股 17、美股 3、美股非标普 1。实测 OKTA 的 2027-12-31 情景只列示。原研究三情景缺少独立现值依据时也不计权，独立专题笔记保留。已设置的用户提醒未改。 |
| P1 | [公司页评级](../../src/components/research/CompanyRatings.tsx)按需展开，分列评级与目标价，标出事件日、采集时间和来源。 | 390 像素宽度下核过 NVDA 从 5 条展开到 9 条。评级不参与模型。快照中的 376 个有记录代码不能代表全体 587 个请求。采集脚本下一次运行才写入请求清单，旧快照无记录时显示覆盖未知，已知失败另列。 |
| P1 | [指数搜索](../../scripts/lib/index-panorama-catalog.mjs)从发布包生成 103 个详情入口，保留同名指数的代码。 | 实际点击搜索结果 `000300.SH` 进入沪深 300 独立页面。搜索索引压缩后约 138 KB，预算 150 KB。没有因此增加行情或估值样本。 |
| P1 | [个人复盘](../../src/features/research-review/MyDecisionReview.tsx)按每家公司最近一次决定分逾期、今日、以后、未记录，显示理由、证伪条件与复查日。 | 本地只读，和 12 月 8 日作者存档、12 月 16 日模拟组合成本读数分开。一次卖出可能是减仓，不能自动取消复查或认定清仓。没有成交记录时不计算个人收益率或胜率。 |
| P1 | [组合穿透](../../src/features/investment-plan/diversification.ts)列出实际展开只数、日期、基金覆盖权重和未展开占组合比例。 | 同一基金多笔合并，未知部分不填零。重合度按共同发行人的两边权重取较小值再求和。部分穿透的下限仅适用于所用快照和同指数代理假设，跨期并非同日持仓。 |

### 最大剩余风险在估值期限

五份 `public/data/company-valuations/*.json` 的 `records` 按 `value.kind` 分组。这里检查的是结构化标记，不能由此断定每一份报告实际用了什么折现方法。

| 分组 | 明确未来 | 期限未定义 | 无估值数值 | 明确现值 |
|---|---:|---:|---:|---:|
| 沪深 | 25 | 442 | 366 | 0 |
| 港股 | 17 | 98 | 42 | 0 |
| 标普组 | 3 | 344 | 164 | 0 |
| 纳指补充 | 0 | 5 | 4 | 0 |
| 美股非标普 | 1 | 48 | 18 | 0 |
| **合计** | **46** | **937** | **594** | **0** |

初次巡检时，983 份有数值的研究估值中有 937 份未写清期限，749 份可用作新增研究提醒的参考价。后续已完成[逐份复核及使用规则修订](2026-12-17-valuation-horizons.md)。上表保留巡检前的统计，复核后 372 份还原为未折现未来情景，285 份保留未定期限敏感性，280 份撤下旧综合估值。上述记录均不再为新提醒预填研究价格。

## 指数全景原项目核查

根据[本站维护说明](../index-panorama.md)和[同步记录](../../tools/index-panorama/.friend-commit)，上一次同步基线为 `90117d3d4f`。对照[上游源码与报告](https://github.com/danielmoorelumestory/BusinessWeb/tree/5a021e08af44fc9e6a77d5f6238ac4eb632fc7f3/tools/index-panorama)，使用本站 `validateBundle` 分别校验发布包、按完整代码求差集、统计 PE 有限值。两份数据截至 2026-12-16，校验均无结构错误。这里只统计序列长度，不保证 PE 算法一致、历史连续或每个值都正确。

**本站 103，上游 125，共有 100，上游独有 25，本站独有 3。** 直接替换会丢掉上证 A 指、上证 B 指和纳斯达克综指。净差 22 不能当作待补清单。

| 分批 | 上游独有项目和有效 PE 观测数 | 决策 |
|---|---|---|
| 优先核验 6 只 | 中证 200（3,693）、科创创业 50（1,358）、科创 100（836）、中证 A50（718）、中证 A500（553）、科创综指（502） | 先核[宽基扩容记录](https://github.com/danielmoorelumestory/BusinessWeb/blob/5a021e08af44fc9e6a77d5f6238ac4eb632fc7f3/tools/index-panorama/reports/broad-index-expansion-1214.md)，抽查首末值、异常日、指数公司口径及 ETF 跟踪关系。分位只标实际可比期。 |
| 单独核验 2 只 | 恒生港股通新经济（417）、恒生港股通红利低波（33） | 按[港股接入记录](https://github.com/danielmoorelumestory/BusinessWeb/blob/5a021e08af44fc9e6a77d5f6238ac4eb632fc7f3/tools/index-panorama/reports/cross-border-hk-1215.md)核币种、历史起点和数据授权。短样本只展示观察期。 |
| 先展示点位或暂缓 17 只 | 另 14 只港股指数无有效 PE，创业板 50、深证 50 各 3 个，纳斯达克 100 有 5 个 | 不参与长期估值冷热榜。[NDX 与 IXIC](https://github.com/danielmoorelumestory/BusinessWeb/blob/5a021e08af44fc9e6a77d5f6238ac4eb632fc7f3/tools/index-panorama/reports/us-ndx-swap-1215.md)各自保留代码和历史，禁止拼接两条序列。 |

本轮只打通已有 103 只的入口。之后引入数据要按源码三方合并，跑刷新和回退测试，确认旧书签、ETF 关联和历史序列都保留。

## 后续实施清单

以下是按风险和依赖排出的开发顺序。第一项先做，其余为待办。验收以用户能否复核一个具体判断为准。

| 顺序 | 现有基础与问题 | 交付与验收标准 | 对照产品 |
|---|---|---|---|
| 1 · P0 | 未标期限的数据仍能预填候选价 | 按是否影响提醒、门槛或合成排序。逐条记录估值基准日、目标日、币种、是否折现及原文。新规则先离线比较，列出每个变化的原因。无依据不补日期，不静默改用户已有提醒。 | TIKR、Simply Wall St |
| 2 · P0 | 同一家公司可跨市场分组，研究情景和估值稿还可能引用同一底稿 | 为发行人、证券和研究版本分别建标识。回归样本含同名证券、A/H、ADR 换股、转板和类别股。两个引用同一模型的估值只计一次，不凭价格相等猜测。 | BamSEC、Quartr |
| 3 · P1 | 公司页能查多路估值，读者仍要自行拼出上次以来的变化 | 公司页首屏先列数据日、有效性、冲突原因与待核证据。展开后比较上次和本次的盈利假设、倍数、汇率与股本变化。NVDA 作为多来源分歧样本，OKTA 作为只有未来值的样本。 | StockWe、Simply Wall St |
| 4 · P1 | 财报日历能区分已公布和预计，但复盘需要当时可见的预期 | 先做营收、稀释 EPS 两个字段。保留披露前最后一次快照、正式披露及重述版本，按报告期、单位、币种和会计口径比较。缺少历史预期时留空，禁止用事后数据替代。 | Koyfin、Seeking Alpha、富途 |
| 5 · P1 | 个股档案有出处，逐指标跨期核实仍要跳转 | 先选银行、软件、制造各一家公司做八季样本。每个单元能定位到公告与表行，累计值拆单季要显示算式。研发资本化、股份支付、重述和负分母有单独说明。 | Stock Analysis、Quartr、BamSEC |
| 6 · P1 | 个人复盘已能看到原理由，记录与真实持仓之间还需人工确认 | 加入「仍成立、已证伪、证据不足」的复核结果与下次检查日。保留初稿，按证券反查关联持仓。部分卖出、全部退出、清仓后继续观察三种行为分开验证。 | Simply Wall St、Sharesight |
| 7 · P1 | [组合跟踪](../../src/features/investment-plan/tracking.ts)按建仓后固定份额、复权价和美元计算，未计税费 | 保留模拟曲线，另建可对账的交易与现金流水。分别展示时间加权和资金加权收益，拆分分红、汇率、费用。测试中途入金不增加投资利润，复权价与现金股息不重复计。 | Portfolio Performance、Sharesight、雪球组合 |
| 8 · P1 | 现有重合主要相对 QQQ、SPY，部分基金可见份额很少 | 先补用户实际持有、且未展开权重最高的基金。支持任意两只对照，按发行人列出直接与间接持有，披露覆盖率和共同持股数。GOOG 与 GOOGL 合并计算、保留原证券明细。 | Morningstar、ETF Research Center、YCharts |
| 9 · P1 | 指数详情和基金目录已存在，新增指数与跟踪产品需要一同核验 | 按上文六只先试。每只标指数公司、价格或全收益、PE 算法、亏损股处理、分位实际样本期。不能确认口径时不做横向估值排名。 | 理杏仁、乐咕乐股、蛋卷基金 |
| 10 · P2 | 宽基页能看规模、费率和成交，持有成本还要靠读者心算 | 同指数基金并排看共同区间的净值跟踪差、跟踪误差、买卖价差和折溢价。净值中已扣的管理费不重复加，QDII 标境内外收盘时差。 | justETF、天天基金 |
| 11 · P2 | 策略登记已有预注册和前推记录，结果页与当时的规则可进一步连通 | 一键回到冻结版规则、参数试验次数、样本外起点、成本和代理期。并列最差滚动窗口、最长跑输时间和未恢复回撤。回测修订不得覆盖原前推记录。 | QuantConnect、Portfolio Visualizer、Testfolio |
| 12 · P2 | 导航入口多，筛选结果与需要复查的公司分散 | 复用现有候选池，集中列到期决策、新财报、估值失效与数据中断。每行显示触发原因、原文和上次判断。同一事件去重，数据缺失与条件未满足分开。 | Finviz、问财、TradingView |

**暂缓** 无法核对公式的总分或转折价、把第三方目标价计进自有估值、用一条卖出记录推算收益、没有历史时点数据的预期差回测。每一项都会掩盖本次查到的证据缺口。

## 31 个产品逐项对照

按用户任务选样。功能由公开资料支持，最后一列是本站的产品判断。未登录付费区，未比较付费数据的准确率、覆盖率或速度。

| 序号 | 产品与一手资料 | 公开可见的做法 | 我们应如何取舍 |
|---|---|---|---|
| 1 | [StockWe](https://stockwe.com/StockData?stock=NVDA) | 单页串联行情、分主题新闻与机构评级，评级和目标价分列 | 把分散的机构记录接回公司。保留本地日期和来源，不复制未披露算法的转折价。 |
| 2 | [Stock Analysis](https://stockanalysis.com/stocks/nvda/financials/) | 年度、季度报表可切换 | 先让读者对照历史财报期、币种与单位，再看未来假设。 |
| 3 | [Macrotrends](https://www.macrotrends.net/stocks/charts/NVDA/nvidia/gross-profit) ¹ | 按单一指标展开多年序列 | 让毛利额、毛利率各有独立定义及断点说明。 |
| 4 | [Quartr](https://quartr.com/features/global-search) | 跨财报、电话会和演示文稿搜关键词 | 证伪条件应可追到某次披露的原段落，先做原件定位。 |
| 5 | [BamSEC](https://help.bamsec.com/hc/en-us/articles/45646360065299-Merge-Tables) | 跨文档合并财务表 | 先对账同名行和重述，不能直接把同名项目接成历史序列。 |
| 6 | [Koyfin](https://www.koyfin.com/help/release-notes/v3-81-historical-estimates-actuals-surprises/) | 在自选与筛选表并排查看历史预期、实际和意外幅度 | 在财报公布前留存当时预期，公布后只与当时的版本比较。 |
| 7 | [TIKR](https://support.tikr.com/hc/en-us/articles/39071375390235-How-do-I-use-TIKR-s-Estimates-feature) | 分指标看分析师未来预期 | 把一致预期、公司指引、作者情景分栏标注。 |
| 8 | [Seeking Alpha](https://help.seekingalpha.com/basic/what-is-the-earnings-tab-and-how-do-i-use-it) | 财报修订记录与预期差分开 | 区分盈利预期上修、目标价上调和评级上调。 |
| 9 | [Simply Wall St](https://support.simplywall.st/hc/en-us/articles/13416018054415-Getting-Started-with-Narratives) | 把个人投资理由与估值假设放在一起更新 | 将一条新披露与上次决策对应，保留改判记录。 |
| 10 | [富途牛牛](https://www.futunn.com/stock/NVDA-US/earnings) ¹ | NVDA 财报日、营收预期、结果与业绩会同页 | 以具体公司和报告期组织事件，不让读者重新输入代码。 |
| 11 | [东方财富](https://data.eastmoney.com/report/stock/) | 个股研报、评级变动与盈利预测入口相邻 | 机构观点应能追溯到发布日和研究机构，不能等同公司披露。 |
| 12 | [Finviz](https://finviz.com/help/screener) | 按描述、财务、技术条件筛选 | 为筛出名单显示触发条件和未覆盖项，优先复用现有筛选器。 |
| 13 | [同花顺问财](https://www.iwencai.com/yike/hdetail/id/cbbafb47e7685c1d_6198041_3349333) | 将自然语言需求拆成多个条件 | 先显示可修改、可复算的条件，不做不可审计的一句话荐股。 |
| 14 | [TradingView](https://www.tradingview.com/support/solutions/43000543053-compare-see-how-symbols-perform-side-by-side/) | 将多只证券置于同一相对表现尺度 | 本站已有指数叠加，可加一键复用对比组合和对比起点。 |
| 15 | [理杏仁](https://www.lixinger.com/equity/index/detail/sh/000300/300/fundamental/valuation/pe-ttm) ¹ | 沪深 300 区分总市值加权与[等权](https://www.lixinger.com/equity/index/detail/sh/000300/300/fundamental/valuation/pe-ttm?metrics-type=ew) | 估值分位旁应带聚合方法，明确亏损成分股处理。 |
| 16 | [乐咕乐股](https://legulegu.com/stockdata/a-ttm-lyr) | 全 A 等权与中位数并列 | 解释大盘权重股与典型股票估值背离的原因。 |
| 17 | [蛋卷基金](https://danjuanfunds.com/djmodule/value-center) | 同表呈现 PE、PB 百分位 | 保留本站样本数与日期，显示实际覆盖年限，短历史不排冷热。 |
| 18 | [集思录](https://www.jisilu.cn/web/data/cb/redeem) | 转债强赎条件和满足天数同表 | 保留公告、推算、待核三种证据状态，不能把进度视为正式强赎。 |
| 19 | [天天基金](https://fund.eastmoney.com/gonggao/510300%2CAN202611231831962823.html) | 在产品档案中提供基金产品资料概要原文 | 展示跟踪对象、费用、风险时链接到对应文件与版本。 |
| 20 | [justETF](https://www.justetf.com/en-at/academy/make-the-right-etf-selection.html) | 从查询结果勾选基金后集中比较 | 同指数基金按费率、跟踪差、成交与规模同日对比。 |
| 21 | [ETF Research Center](https://etfdb.etfrc.com/funds/overlap.php) ¹ | 同时看共同持股与权重重叠 | 区分共同持股数与按权重的重合度，显示穿透缺口。 |
| 22 | [Morningstar](https://www.morningstar.com/help-center/portfolio/stock-intersection) ¹ | Stock Intersection 识别多资产间的重复持仓 | 把单票直持和多只 ETF 的间接持有拆开列出。 |
| 23 | [YCharts](https://go.ycharts.com/knowledge-base/holdings-overview) | 按不同层级查看持仓明细 | 分开标示账户原始持仓、已识别底层持仓与未知部分。 |
| 24 | [Sharesight](https://help.sharesight.com/performance_report/) | 拆分资本利得、收入和汇率影响 | 先做好现金流对账，避免把入金当作收益。 |
| 25 | [Portfolio Performance](https://help.portfolio-performance.info/en/reference/view/reports/performance/) | 区分时间加权和资金加权收益 | 模拟组合的表现与投资者自己的资金体验应分开报告。 |
| 26 | [雪球组合](https://xueqiu.com/p/faq) ¹ | 公开说明组合净值与调仓计价规则 | 模型净值应明确成交假设，不用个人记录推测真实成交。 |
| 27 | [Portfolio Visualizer](https://www.portfoliovisualizer.com/backtest-portfolio) | 基准对比、滚动收益 | 让用户看到最差滚动窗口和落后基准的持续时间。 |
| 28 | [PortfoliosLab](https://portfolioslab.com/tools/portfolio-analysis) | 回测收益、风险和回撤 | 增加从峰值恢复所需时间，保留尚未修复的回撤。 |
| 29 | [Curvo Backtest](https://curvo.eu/backtest/en/compare/) | 并列比较不同 ETF 组合 | 固定区间、币种与再平衡条件后再比较方案。 |
| 30 | [Testfolio](https://testfol.io/extended-history-backtesting) ¹ | 明示基金成立前延长历史所用的代理序列 | 区分真实存续期与代理期，默认把两段结果分开。 |
| 31 | [QuantConnect](https://www.quantconnect.com/docs/v2/writing-algorithms/key-concepts/research-guide) | 研究指南讨论前视偏差与滚动样本外验证 | 让策略页链接冻结版本、候选试验数和下一次验证日。 |

¹ 这些产品采用官方页面被检索收录的正文片段。直开受限，未据此推断完整功能、订阅权限或数据时效。其余条目使用公开页面或官方帮助，部分动态页只能核实栏目及字段。StockWe 单独做了未登录浏览器走查。样本按产品计算，蛋卷基金与雪球组合、天天基金与东方财富分别代表不同产品，不代表独立集团数量。
