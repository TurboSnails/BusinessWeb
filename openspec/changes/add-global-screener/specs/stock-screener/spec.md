# stock-screener

## ADDED Requirements

### Requirement: 美股全市场财报库
系统 SHALL 每个美股交易日生成 `public/data/screener/us-fundamentals.json`，覆盖 SEC 交易所代码表中 NYSE、Nasdaq、Cboe 上市的全部普通股与存托凭证申报人；财报只取 SEC companyfacts，TTM MUST 由季度与年度累计值推导，不得用按季 frames 直接相加。

#### Scenario: 非日历财年公司
- **WHEN** 公司财年在九月结束，最近一份申报是第一财季 10-Q
- **THEN** TTM 营收等于最近 10-K 年度值加本年累计减上年同期累计，`ttmEnd` 为该 10-Q 的期末日

#### Scenario: 当天没有新申报
- **WHEN** EDGAR 每日索引里没有某公司的新申报
- **THEN** 该公司的行保持上一版内容，不重新请求 companyfacts

#### Scenario: SEC 返回 403
- **WHEN** 任一请求返回 403
- **THEN** 脚本停止后续请求，不写文件，退出码非 0，页面继续显示上一份并标出数据日期

### Requirement: 价格派生指标在前端计算
市值、市盈率、市销率、市净率、自由现金流收益率、股息率 MUST 在浏览器里由行情文件的收盘价与财报文件的原值计算；缺任何一项输入时结果为 null，不得显示为 0。

#### Scenario: 亏损公司
- **WHEN** 归母净利润 TTM ≤ 0
- **THEN** 市盈率为 null，行带亏损标记，按市盈率筛选时该行不进结果

#### Scenario: 报告币种与报价币种不同
- **WHEN** 报告币种为人民币、报价币种为港元
- **THEN** 按 `fx.json` 中收盘日的汇率折算后再算倍数，行上标出报告币种

#### Scenario: 行情过期
- **WHEN** 某行收盘日落后最近交易日超过 3 个交易日
- **THEN** 该行价格派生指标置灰，默认不参与筛选，勾选「包含过期行情」后才参与

### Requirement: 筛选、比较与导出状态可分享
页面 SHALL 把市场、条件、行业、排序、显示列、搜索词、比较名单、视图与页码写入网址参数，打开同一网址 MUST 恢复同一结果；导出的 CSV MUST 与当前页面结果的行和列一致。

#### Scenario: 打开分享网址
- **WHEN** 用户打开 `/invest/screener?m=us&f=mcap.gt.1e10~pe.lt.20&sort=-mcap&cmp=US.NVDA,US.AMD`
- **THEN** 页面显示同样的条件芯片、按市值降序的结果，比较栏里有两家公司

#### Scenario: 比较名单超限
- **WHEN** 网址里的 `cmp` 有 7 个主键
- **THEN** 只取前 5 个，页面提示其余已忽略

#### Scenario: 导出
- **WHEN** 用户在筛出 137 行时点导出
- **THEN** 下载的 CSV 带 BOM，前两行为来源与数据日期，数据行 137 行，列为当前显示列

### Requirement: 窄屏可用
在 390 px 宽度下，页面 MUST NOT 出现页面级横向溢出；结果表只在容器内横向滚动且首列固定；可点击元素的点击区域不小于 44 px。

#### Scenario: 手机上加条件
- **WHEN** 390 px 宽下点「更多条件」
- **THEN** 条件以底部弹层打开，关闭后结果按新条件刷新，页面宽度不变
