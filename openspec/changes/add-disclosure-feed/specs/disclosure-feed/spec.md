# disclosure-feed

## ADDED Requirements

### Requirement: 只聚合官方公告的元数据
`public/data/disclosures/week.json` SHALL 只收录巨潮资讯、港交所披露易、SEC EDGAR 三个官方来源的公告标题、时间、分类、公司与原文链接；MUST NOT 存公告正文、PDF 或研报内容。

#### Scenario: 原文链接
- **WHEN** 生成任一条目
- **THEN** `url` 指向官方域名下的原文或申报索引页，且以 `https://` 开头

#### Scenario: 单个来源失败
- **WHEN** 披露易请求返回 403，巨潮与 SEC 正常
- **THEN** 港股条目沿用上一版仍在 7 天窗口内的部分，`sources` 里港交所为 `carried`，文件照常写出

#### Scenario: 全部来源失败
- **WHEN** 三个来源都失败
- **THEN** 不写文件，该步骤退出码非 0，财经热点的新闻照常提交

### Requirement: 分类以来源自带分类为准
每条公告 SHALL 先按来源自带分类（巨潮栏目、港交所标题分类、SEC 表格类型与 8-K 条目号）映射到本站类别，标题关键词只作补充；拿不准的 MUST 归为 `filing-other`，不得猜测为其他类别。

#### Scenario: 8-K 业绩发布
- **WHEN** 一份 8-K 的条目号为 2.02 与 9.01
- **THEN** 类别为 `earnings`，`sourceType` 为 `8-K 2.02,9.01`

#### Scenario: 无法识别的港股公告
- **WHEN** 港交所标题分类不在映射表内且标题无匹配词
- **THEN** 类别为 `filing-other`

### Requirement: 公司公告实时查询
`/api/grid-market?kind=lookup-filings` SHALL 按证券返回最近 180 天的官方公告，响应带共享缓存；上游限流时 MUST 在冷却期内直接返回 `upstream` 错误而不重试。

#### Scenario: 公司详情页加载公告
- **WHEN** 用户打开一家港股公司的详情页
- **THEN** 「最新公告」区块显示最近 10 条，点「查看全部」展开到 180 天

#### Scenario: 上游不可用
- **WHEN** 实时查询返回 `upstream` 错误
- **THEN** 区块显示该公司在官方网站的检索链接，页面其他部分不受影响

### Requirement: 研报只做元数据
研报清单 SHALL 只展示日期、机构、标题、评级、评级变动、目标价与原页链接；MUST NOT 下载、镜像、摘要或改写研报内容。

#### Scenario: 打开研报
- **WHEN** 用户点研报标题
- **THEN** 在新标签打开东方财富的研报原页，本站不提供 PDF
