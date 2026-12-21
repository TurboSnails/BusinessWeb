# 五个研究子代理的任务模板

用 Agent 工具并行派出（`run_in_background: true`，`model: sonnet`，`effort: medium`，先加载 subagent-routing）。把 `{WEEK}`（如 2026-12-14 至 12-18）、`{TODAY}`、`{PREV_REVIEW}`（上一篇周报路径或「无」）替换掉。每个 brief 开头都放这段公共说明：

> 你在为一篇「每周行情讲解」（{WEEK}，今天 {TODAY}）收集数据。仓库：/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb（个人投资网站，数据在 public/data/*.json，统一外壳 asOf/status + 载荷）。只读，不改文件，不提交，不读取任何浏览器本机数据或个人账本。先看 .claude/skills/weekly-market-review/references/data-map.md 里你这一维度的文件清单，再补充你找到的新文件。每条给数值、数据日期、本周变化、文件路径+字段；status=partial 或缺失要明说。输出 Markdown 到 /tmp/weekly/<文件名>.md（先 mkdir -p /tmp/weekly），结构：一、关键结论 5 条（带数字与日期）；二、分维度明细；三、数据缺口与不确定项。只写事实与站内规则读数，不写建议。回复里给 200 字以内摘要与路径。

## us.md 美股与美国宏观
指数周表现（标普、纳指 100、板块 ETF、VIX；本周、距 52 周高点、年初至今）；宏观攻守（档位、股票比例、综合分、置信度、预警、距改判、月底战术门槛 current.tactical.mtd、failedSources）；市场雷达五维；美国宏观（利率、曲线、信用利差、就业、通胀、IORB）；估值（前瞻 PE、CAPE、股债利差两个口径）；宽度与期权情绪；预测市场；下周美国日程与财报。

## cn-hk.md A 股与港股
指数周表现（上证、沪深 300、中证 500/1000、创业板、科创 50、恒指、恒生科技；行业强弱）；牛熊周期（阶段、融资占比、成交额比，注明深交所旧值）；情绪（成交额、涨跌停、封板率）；资金（ETF 申赎、南向、两融、国家队）；估值分位；规则读数（A 股 ETF 择时 hs300Bull 与持仓、L-087、L-110、L-117 A 股票数、L-098）；下周中国与港股日程。

## cross.md 跨资产与主题
金银铜、美元与人民币、美债、原油；白银实物市场（上海溢价、租赁利率）与 L-069；比特币与 L-039；可转债 L-093 前推；AI 产业链（GPU 租价、存储价格、Token 用量）；题材监测；预测市场；各前推本周有无新读数或触发。

## news.md 本周新闻与下周日程
站内 finance-news/week.json 本周 10–15 个最重要事件（按宏观与央行 / 美股与科技 / 中国与港股 / 商品与汇率 / 其他分类，日期、标题、市场、一句话影响）与热榜；WebSearch（standard）核实 3–5 个宏观事件并附 URL，不搜索任何关于站长本人的信息；站内与外部说法冲突列出；下周与随后一周日程（含各市场休市）；博主观点有无新内容。

## rules.md 现行规则状态
综合策略现在怎么做、下次定档日与门槛；首页四条月度规则读数（③④ 验证中）；作者模拟组合（只写比例）月底是否有动作；策略排名 A/B/C 档各前推的信号与月底动作；策略失效监测；下个月的日历规则。若有上一篇周报 {PREV_REVIEW}，逐条回看它「下周要盯什么」的兑现情况。

## ai-data.md 站内 AI 产业链数据
src/features/ai-token-economics/（openrouter-weekly.json Token 用量、revenue.json、industry.json、investView.ts 各层评级与证伪）；public/data/gpu-rent/latest.json、memory-prices.json；AI 个股本周涨跌与距高点（portfolio-prices/*.json、us-market-slices.json、cn-market-slices.json、quotes-*.json）：NVDA、AVGO、TSM、MU、AMD、MRVL、ANET、MSFT、GOOG、META、AMZN、ORCL、SOXX/SMH 及 A/H 股 AI 标的；中线主题与 theme-monitor 的 AI 名单与线索；AI 主题、中国半导体、智能驾驶、机器人页面判断；作者模拟组合 AI 席位（只写比例与涨跌）；站内估值读数。

## ai-news.md 本周 AI 新闻与核实
finance-news/week.json 与 us-market-news.json 中 AI、芯片、算力、模型、应用、监管、出口管制相关事件；WebSearch 核实 6–8 个关键事件的数字与日期并附 URL；归纳 3–4 条 AI 叙事（支持/反对事实）；下周到月中的 AI 日程（财报、指数调整、CES、发布会、政策）。
