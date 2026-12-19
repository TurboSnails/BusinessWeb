# stock-screener

## ADDED Requirements

### Requirement: 数据来源须过许可门槛
选股器的每个数据来源 SHALL 在对应采集任务开工前，于 `docs/research/data-licensing-<日期>.md` 记录端点 × 字段在公开 Git、页面、导出、链接四种用途上的结论与条款引文；结论为「未确认」或「不允许」的用途 MUST 默认关闭，不得写入仓库、展示或导出。

#### Scenario: 行情来源许可未确认
- **WHEN** 美股报价来源的许可记录里「页面」一栏为未确认
- **THEN** 市值、市盈率、市销率、市净率、EV/EBIT、FCF 收益率、股息率、52 周与均线列不出现在列选择器、筛选条件和导出里，页面显示「市值与估值倍数待行情数据许可确认后开放」

#### Scenario: 网址引用未开放的列
- **WHEN** 用户打开 `/invest/screener?m=us&f=pe.lt.20~revenueYoY.gt.0.1`
- **THEN** `pe.lt.20` 被忽略并提示「该指标暂未开放」，`revenueYoY.gt.0.1` 照常生效

### Requirement: 美股财报库按发行人建模
系统 SHALL 按 SEC 交易所代码表与申报封面生成 `public/data/screener/us-fundamentals.json`，一行一个发行人（CIK），列出其全部纳入的上市代码；财报只取 SEC companyfacts。每个指标的字段优先级、公式、分母、报告日、汇率日、修订规则与缺项行为 MUST 符合 design 第 4.1 节口径冻结表；TTM 由年度与累计值推导，MUST NOT 用按季 frames 直接相加，EPS MUST NOT 用累计值相减推导。

#### Scenario: 非日历财年公司
- **WHEN** 公司财年在九月结束，最近一份申报是第一财季 10-Q
- **THEN** TTM 营收等于最近 10-K 年度值加本年累计减上年同期累计，`ttmEnd` 为该 10-Q 的期末日

#### Scenario: 多类股发行人
- **WHEN** 一个 CIK 下有 GOOGL、GOOG 两个上市普通股代码
- **THEN** 文件里只有一行，`tickers` 含两个代码，股本为各类别之和，行带多类股标记

#### Scenario: 修正申报
- **WHEN** 同一科目、同一期间先后有 10-Q 与 10-Q/A 两条事实
- **THEN** 取申报日较新的 10-Q/A 的值

#### Scenario: 财年变更
- **WHEN** 发行人提交了 10-KT 过渡期报告
- **THEN** 行带财年变更标记，TTM 与同比在凑齐四个标准季度前为 null

#### Scenario: 年报 EPS 缺失
- **WHEN** 发行人只有季度 EPS 事实，没有年度 EPS
- **THEN** `epsDilutedFy` 与 `epsYoY` 为 null

### Requirement: EDGAR 增量有持久水位且可重跑
美股财报任务 SHALL 在 SEC 每日索引生成后单独运行，以已取到的最近每日索引日作为 `edgarCutoff`，并把处理进度写入随数据提交的 `public/data/screener/us-edgar-state.json`；每次运行 MUST 重扫水位之前 5 个营业日的索引并按 accession 去重，同一截止日重复运行 MUST 产出逐字节相同的文件。

#### Scenario: 当天没有新申报
- **WHEN** 重叠窗口内的每日索引里没有某发行人的新财报申报
- **THEN** 该发行人的行保持上一版内容，不重新请求 companyfacts

#### Scenario: companyfacts 尚未更新
- **WHEN** 每日索引里有一份 10-Q，但 companyfacts 里还找不到该 accession 的事实
- **THEN** 该申报进入 `pending`，下次运行重试，水位照常推进

#### Scenario: SEC 返回 429
- **WHEN** 请求返回 429
- **THEN** 按 `Retry-After` 或 2、4、8 秒退避，单 URL 最多重试 3 次；仍失败则不写文件、不推进水位，作业以非 0 退出

#### Scenario: SEC 返回 403
- **WHEN** 任一请求返回 403
- **THEN** 立即停止后续请求，不写文件，退出码非 0，页面继续显示上一份并标出数据截止日

### Requirement: 价格派生指标在前端计算且缺项为空
估值列开放后，市值、市盈率、市销率、市净率、EV/EBIT、自由现金流收益率、股息率 MUST 在浏览器里由行情文件与财报文件计算；任一输入缺失、ADS 比例未知、或股本口径日与报价日之间拆股情况未知时结果为 null，不得显示为 0。

#### Scenario: 亏损公司
- **WHEN** 归母净利润 TTM ≤ 0
- **THEN** 市盈率为 null，行带亏损标记，按市盈率筛选时该行不进结果

#### Scenario: ADS 比例未知
- **WHEN** 一只 ADS 在 `share-classes.json` 里没有每份 ADS 代表的普通股数
- **THEN** 市值及所有价格派生指标为 null，行带比例缺失标记

#### Scenario: 报告币种与报价币种不同
- **WHEN** 报告币种为新台币、报价币种为美元
- **THEN** 财报金额按报价日的 `fx.json` 汇率折成美元后再算倍数，行上标出报告币种

#### Scenario: 行情过期
- **WHEN** 某行收盘日落后最近交易日超过 3 个交易日
- **THEN** 该行价格派生指标置灰，默认不参与筛选，勾选「包含过期行情」后才参与

### Requirement: 筛选、比较与导出状态可分享
页面 SHALL 把市场、条件、行业、排序、显示列、搜索词、比较名单、视图与页码写入网址参数；在同一数据快照下打开同一网址 MUST 恢复同一结果。导出的 CSV MUST 包含当前筛选结果的全部行（跨页）与当前显示列，前两行写来源与数据截止日，并对以 `=`、`+`、`-`、`@`、制表符、回车开头的文本单元格加单引号。

#### Scenario: 打开分享网址
- **WHEN** 用户打开 `/invest/screener?m=us&f=revenue.gt.1e10~netMargin.gt.0.15&sort=-revenue&cmp=US.NVDA,US.AMD`
- **THEN** 页面显示同样的条件芯片、按营收降序的结果，比较栏里有两家公司，顶部显示数据截止日

#### Scenario: 比较名单超限
- **WHEN** 网址里的 `cmp` 有 7 个主键
- **THEN** 只取前 5 个，页面提示其余已忽略

#### Scenario: 跨页导出
- **WHEN** 用户在筛出 137 行、当前在第 1 页（每页 50 行）时点导出
- **THEN** 下载的 CSV 带 BOM，前两行为来源与数据截止日，数据行 137 行，列为当前显示列

#### Scenario: 港股或 A 股导出超限
- **WHEN** 许可允许导出的港股市场筛出 800 行时点导出
- **THEN** CSV 只含前 500 行，文件末行与页面都提示「已截取前 500 行」

### Requirement: 窄屏可用
在 390 px 宽度下，页面 MUST NOT 出现页面级横向溢出；结果表只在容器内横向滚动且首列固定；可点击元素的点击区域不小于 44 px；底部弹层关闭后焦点 MUST 回到打开它的按钮。

#### Scenario: 手机上加条件
- **WHEN** 390 px 宽下点「更多条件」，选好条件后关闭弹层
- **THEN** 结果按新条件刷新，页面宽度不变，焦点回到「更多条件」按钮
