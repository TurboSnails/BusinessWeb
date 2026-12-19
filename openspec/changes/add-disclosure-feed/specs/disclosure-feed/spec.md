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

### Requirement: 采集分区、去重与完整性如实记录
采集 SHALL 按来源编号去重并可重跑：SEC 每次重扫最近 3 个营业日的每日索引并按 accession 去重；巨潮启用后 MUST 按 `plate`（沪、深、北）显式分区查询，以 `ceil(总数 ÷ 每页条数)` 为最后一页并实际取到。没取全的来源 MUST 记 `complete: false` 与 `expected / fetched`，与因 700 KiB 上限产生的展示截取（`truncated`）分开记录。

#### Scenario: 重跑
- **WHEN** 同一输入连续运行两次
- **THEN** 两次 `week.json` 除 `lastAttemptAt`、`lastSuccessAt` 外逐字节相同

#### Scenario: 全市场 8-K 条目号取不到
- **WHEN** 一份非研究池公司的 8-K 的头文件请求失败
- **THEN** 该条 `itemsKnown` 为 false、类别为 `filing-other`，不进全市场范围，SEC 来源记 `complete: false`

#### Scenario: 巨潮最后一页
- **WHEN** 某分区返回总数 61、`totalpages` 为 2
- **THEN** 采集取到第 3 页的 1 条后才算取全

### Requirement: 来源状态区分零新增与失败
每个来源 SHALL 记录 `enabled`、`status`、`lastAttemptAt`、`lastSuccessAt`、`watermark`、`complete` 与本次 `newItems`；外壳频率 MUST 为 `intraday`。成功跑完但没有新条目时 MUST 更新 `lastSuccessAt` 并显示「已检查，没有新申报」，失败时 MUST NOT 更新 `lastSuccessAt`。

#### Scenario: 周末零新增
- **WHEN** 周六的运行成功跑完，SEC 没有新申报
- **THEN** SEC 来源 `status` 为 `ok`、`newItems` 为 0，页面显示检查时间与「没有新申报」，巡检不告警

#### Scenario: 单个来源失败
- **WHEN** 巨潮已启用且请求返回 403，SEC 正常
- **THEN** A 股条目沿用上一版仍在 7 天窗口内的部分，巨潮为 `carried`，`lastSuccessAt` 不变，文件照常写出

#### Scenario: 全部来源失败
- **WHEN** 全部已启用来源都失败
- **THEN** 不写公告文件，财经热点的新闻照常提交，之后本次工作流运行标红

### Requirement: 分类以来源自带分类为准
每条公告 SHALL 先按来源自带分类（SEC 表格类型与 8-K 条目号；巨潮栏目）映射到本站类别，标题关键词只作补充；拿不准的 MUST 归为 `filing-other`，不得猜测为其他类别。

#### Scenario: 8-K 业绩发布
- **WHEN** 一份 8-K 的条目号为 2.02 与 9.01
- **THEN** 类别为 `earnings`，`sourceType` 为 `8-K 2.02,9.01`

#### Scenario: 无法识别的公告
- **WHEN** 来源分类不在映射表内且标题无匹配词
- **THEN** 类别为 `filing-other`

### Requirement: 公司公告实时查询
`/api/grid-market?kind=lookup-filings` SHALL 只接受一个 `symbol` 参数和可选的不透明 `cursor`，每页固定 50 条、窗口 180 天；非规范网址 MUST 308 跳到规范网址后再缓存；输出条目的链接 MUST 通过官方域名白名单校验。上游限流时 MUST 在冷却期内返回 429 而不重试上游。

#### Scenario: 公司详情页加载公告
- **WHEN** 用户打开一家美股公司的详情页
- **THEN** 「最新公告」区块显示最近 10 条，「查看更多」按游标再取 50 条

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
