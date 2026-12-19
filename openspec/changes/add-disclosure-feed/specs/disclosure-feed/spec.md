# disclosure-feed

## ADDED Requirements

### Requirement: 只聚合许可已确认的官方公告元数据
`public/data/disclosures/week.json` SHALL 只收录许可记录（`docs/research/data-licensing-<日期>.md`）中「公开 Git」「页面」「链接」三项均为允许的官方来源的公告标题、时间、分类、公司与原文链接；MVP 只有 SEC EDGAR。许可未确认的来源（巨潮及沪深北交易所官网）MUST 默认关闭；港交所披露易在取得书面许可前 MUST NOT 收录标题，也 MUST NOT 出现任何指向港交所网站的链接。文件 MUST NOT 存公告正文、PDF 或研报内容。

#### Scenario: 原文链接
- **WHEN** 生成任一条目
- **THEN** `url` 以 `https://` 开头，且主机在已开放来源的官方域名白名单内（MVP 为 `www.sec.gov`）

#### Scenario: 港股
- **WHEN** 用户在 `/invest/filings` 选择港股，或打开一家港股公司的详情页
- **THEN** 页面只显示纯文本「港股公告请在港交所披露易网站检索」，没有港股条目，也没有指向港交所网站的链接

#### Scenario: A 股许可未确认
- **WHEN** `LIC-CN` 门槛尚未通过
- **THEN** `sources` 里巨潮为 `enabled: false`、`status: 'disabled'`，没有 A 股条目，页面显示「A 股公告待来源许可确认后开放」

### Requirement: 采集补齐窗口、分区去重与完整性如实记录
采集 SHALL 把每个来源的进度写入随数据提交的 `data-raw/disclosures/state.json`（≤ 512 KB）：观测日、窗口内每个营业日的状态、窗口内全部登记申报的分类结果与重试状态（含被过滤、被截取的）。首跑或停跑后 MUST 从观测日（或窗口起点）补齐到最近已落地的营业日，观测日 MUST 只按连续完成的日子推进。全市场 8-K 的条目号每次运行最多取 800 份，待取队列 MUST 按「研究池优先、其余从旧到新」的固定顺序推进，已分类的不再请求。巨潮启用后 MUST 按 `plate`（沪、深、北）显式分区查询，以 `ceil(总数 ÷ 每页条数)` 为最后一页并实际取到。没取全的来源 MUST 记 `complete: false` 与 `expected / fetched`，与因 700 KiB 上限产生的展示截取（`truncated`）分开记录。

#### Scenario: 停跑后恢复
- **WHEN** 状态文件的观测日停在 10 天前
- **THEN** 一次运行补齐整个 7 天窗口，窗口外的记录被删除

#### Scenario: 超过单次上限
- **WHEN** 窗口内有 1,200 份 8-K 待取条目号
- **THEN** 第一次运行取 800 份，第二次取完其余 400 份，之后 SEC 来源 `complete` 为 true

#### Scenario: 截取后重跑
- **WHEN** 一批 8-K 已分类但被收录规则过滤或被 700 KiB 截取
- **THEN** 下次运行不再请求这些 8-K 的头文件

#### Scenario: 重跑
- **WHEN** 同一上游输入与时钟下连续运行两次
- **THEN** `week.json` 与状态文件除 `checkedAt`、`fetchedAt` 外逐字节相同

#### Scenario: 全市场 8-K 条目号持续取不到
- **WHEN** 一份非研究池公司的 8-K 的头文件跨 3 个运行日都取不到
- **THEN** 该条转 `failed`，`itemsKnown` 为 false、类别为 `filing-other`，不进全市场范围，之后不再请求

#### Scenario: 巨潮最后一页
- **WHEN** 某分区返回总数 61、`totalpages` 为 2
- **THEN** 采集取到第 3 页的 1 条后才算取全

### Requirement: 来源状态区分观测日与检查时间
每个来源 SHALL 记录 `enabled`、`status`、观测日 `observedThrough`、检查时间 `checkedAt` 与尝试时间 `fetchedAt`、`complete`；外壳频率 MUST 为 `intraday`，外壳 `asOf` MUST 取已启用来源中最早的 `observedThrough`，不随检查时间变化。成功跑完时 MUST 更新 `checkedAt`（零新增也更新），失败时 MUST NOT 更新 `checkedAt`。只有检查时间变化时 MUST 按现有提交闸门不提交，心跳到期（20 小时）时提交一次。

#### Scenario: 跨午夜零新增
- **WHEN** 周六北京时间 23:50 与周日 00:10 各成功运行一次，SEC 没有新落地的索引日
- **THEN** 观测日与 `asOf` 不变，第二次运行不提交，页面显示检查时间与「没有新申报」，巡检不告警

#### Scenario: 心跳到期
- **WHEN** 已提交版本的 `checkedAt` 早于 21 小时前，本次运行只有检查时间变化
- **THEN** 闸门提交一次心跳版本

#### Scenario: 单个来源失败
- **WHEN** 巨潮已启用且请求返回 403，SEC 正常
- **THEN** A 股条目沿用上一版仍在 7 天窗口内的部分，巨潮为 `carried`，其 `checkedAt` 不变，文件照常写出

### Requirement: 工作流按步骤原始结果判定
`finance-news.yml` SHALL 用 `steps.news.outcome` 与 `steps.disclosures.outcome`（而不是 `conclusion`）判定成败：两步各自 `continue-on-error`，提交步骤在 `!cancelled()`、检出成功且未被兜底跳过时运行，只提交成功步骤写出的文件；提交之后的标记步骤在任一步 outcome 为 failure 时以非 0 退出。

#### Scenario: 新闻失败、公告成功
- **WHEN** 手动运行并注入新闻失败
- **THEN** 公告文件照常提交，运行标红

#### Scenario: 公告全部来源失败、新闻成功
- **WHEN** 全部已启用的公告来源都失败
- **THEN** 不写公告文件，财经热点的新闻先提交，之后本次运行标红

#### Scenario: 运行被取消
- **WHEN** 运行在采集中途被取消
- **THEN** 不提交、不标记，正式文件保持上一版

### Requirement: 分类以来源自带分类为准
每条公告 SHALL 先按来源自带分类（SEC 表格类型与 8-K 条目号；巨潮栏目）映射到本站类别，标题关键词只作补充；拿不准的 MUST 归为 `filing-other`，不得猜测为其他类别。

#### Scenario: 8-K 业绩发布
- **WHEN** 一份 8-K 的条目号为 2.02 与 9.01
- **THEN** 类别为 `earnings`，`sourceType` 为 `8-K 2.02,9.01`

#### Scenario: 无法识别的公告
- **WHEN** 来源分类不在映射表内且标题无匹配词
- **THEN** 类别为 `filing-other`

### Requirement: 公司公告实时查询
`/api/grid-market?kind=lookup-filings` SHALL 只接受一个 `symbol` 参数和可选游标，每页固定 50 条、窗口 180 天；每次调用上游请求 MUST 不超过 3 次（冷实例的代码映射另加 1 次）、串行、总时长不超过 8 秒，预算用完时返回已得结果、`truncated: true` 与可续游标。游标 MUST 绑定规范后的证券主键与第一页固定的窗口，与本次标的或窗口不符时返回 400。非规范网址 MUST 308 跳到规范网址后再缓存；输出条目的链接 MUST 通过官方域名白名单校验；上游限流时 MUST 在冷却期内返回 429 而不重试上游。

#### Scenario: 公司详情页加载公告
- **WHEN** 用户打开一家美股公司的详情页
- **THEN** 「最新公告」区块显示最近 10 条，「查看更多」按游标再取 50 条

#### Scenario: 游标跨标的
- **WHEN** 用 A 公司第一页返回的游标去请求 B 公司
- **THEN** 返回 400，不请求上游

#### Scenario: 预算用完
- **WHEN** 上游第二个分页文件在总时长 8 秒内没有返回
- **THEN** 返回已取到的条目、`truncated: true`、`complete: false` 与指向续取位置的游标

#### Scenario: 多个代码
- **WHEN** 请求带两个 `symbol` 参数
- **THEN** 返回 400，不请求上游

#### Scenario: 未开放的市场
- **WHEN** 请求一家港股的公告
- **THEN** 返回 422 `unsupported`，区块显示港股检索的纯文本说明

#### Scenario: 冷却期
- **WHEN** 上游刚返回过 429，60 秒内再次请求
- **THEN** 返回 429 并带 `Retry-After`，区块提示多少秒后可重试，页面其他部分不受影响

### Requirement: 研报只做元数据且须过许可门槛
研报清单 SHALL 只在 `LIC-RPT` 门槛通过后提供，且只展示日期、机构、标题、评级、评级变动、目标价与原页链接；MUST NOT 下载、镜像、摘要或改写研报内容。

#### Scenario: 门槛未过
- **WHEN** `LIC-RPT` 的结论为未确认
- **THEN** 不提供 `kind=lookup-reports`，公司详情不显示研报区块
