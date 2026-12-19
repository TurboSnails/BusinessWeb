# stock-chart

## ADDED Requirements

### Requirement: 工作台类图表从统一指标库取值
美股数据中心「个股」页签的工作台、`/invest/chart` 与公司详情页图表 SHALL 从 `src/features/chart-kernel/` 取指标计算；网格计算器与 ETF 计划价格图在 CHT-6 完成前 MUST 保持原实现与原读数。每个指标的初值、预热输出、无量处理与副图基准 MUST 符合 design 第 4.1 节的口径表：EMA / MACD 沿用工作台现有口径（SMA 初值、预热为 null、柱 = DIF − DEA），RSI、BOLL、KDJ 对同一输入数组 MUST 与 `scripts/ths-screener-lib.mjs` 逐值一致（误差 ≤ 1e-9）。

#### Scenario: 与技术选股同一输入一致
- **WHEN** 对同一份 `sh600519` 日线夹具数组分别用 kernel 与 `ths-screener-lib.mjs` 计算 RSI(14)、BOLL(20,2)、KDJ(9,3,3)
- **THEN** 每个位置的值相等，`NaN` 对应 `null`；RSI 从下标 1 起有值，KDJ 从下标 0 起有值

#### Scenario: MVP 不改变现有 MACD 读数
- **WHEN** 对同一夹具用 kernel 与 CHT-1 之前的 `indicators.ts` 计算 MACD(12,26,9)
- **THEN** DIF、DEA、柱逐值相同，DEA 前 33 根为 null

#### Scenario: 无成交量的标的
- **WHEN** 一只指数的全部 K 线 `v` 都为 0，用户打开 OBV
- **THEN** 不画 OBV 副图，提示「该标的无成交量数据」，其他指标照常

#### Scenario: 网格图在 CHT-6 前不变
- **WHEN** CHT-1 到 CHT-3 上线后打开网格计算器的行情图
- **THEN** 均线、DIF、DEA、柱的读数与上线前相同

#### Scenario: 参数越界
- **WHEN** 网址里写 `rsi:0`
- **THEN** 该参数被夹到允许范围的下限，页面提示已调整

### Requirement: 指标与视图状态可分享
图表 SHALL 把标的、周期、指标及参数、叠加比较标的、对数坐标与区间预设写入网址；带 `ind` 参数打开时 MUST 以网址为准且不覆盖本机设置，直到用户自己改动。

#### Scenario: 打开分享链接
- **WHEN** 用户打开 `/invest/chart?s=sh600519&tf=1w&ind=ma:5,20~boll:20,2~rsi:6&log=1`
- **THEN** 显示周线、两条均线、布林带、RSI(6) 副图、对数坐标；本机原有设置不变

#### Scenario: 旧本机设置
- **WHEN** 本机存的是旧版设置（只有 `ma`、`macd`、`volume` 等布尔字段）
- **THEN** 自动迁成新版指标列表，图上显示的指标与迁移前相同

#### Scenario: 空均线列表的旧设置
- **WHEN** 本机存的是 `{ma: [], macd: false, volume: false}`
- **THEN** 迁移后显示 SMA 5、10、20、60 四条均线、没有副图，与迁移前旧代码显示的相同

#### Scenario: 回滚后旧代码读新设置
- **WHEN** v2 设置写入后代码回滚到旧版本
- **THEN** 旧代码从同步保留的 `ma`、`macd`、`volume` 字段读出均线、MACD 与成交量，不报错

### Requirement: 触屏手势不劫持页面滚动
在触屏设备上，图表 MUST 把纵向滑动交给页面滚动；横向拖动平移、双指缩放；长按显示十字光标并在读数栏显示当前 K 线与各指标的值。

#### Scenario: 手机上滚过图表
- **WHEN** 390 px 宽下手指从图表区域纵向滑动
- **THEN** 页面滚动，图表的可见区间不变

#### Scenario: 长按看读数
- **WHEN** 在某根 K 线上长按 300 ms
- **THEN** 出现十字光标，读数栏显示该日开高低收、涨跌幅与各指标值；点图外空白处后消失

### Requirement: 叠加比较
图表 SHALL 支持最多 3 个比较标的。日线按交易所当地日期对齐，比较标的休市处 MUST NOT 前向填充；基准为比较标的在「≤ 主标的可见区间第一天」的最近收盘价。比较模式 MUST 使用百分比坐标并禁用对数坐标，移除全部比较标的后恢复原对数设置；分钟周期 MUST NOT 跨市场比较。任一比较标的取数失败 MUST 只影响该标的。

#### Scenario: 比较标的休市
- **WHEN** 主标的为 `sh600519`，比较标的 `hk00700` 在某个 A 股交易日休市，十字光标停在该日
- **THEN** 该日没有 `hk00700` 的点，图例显示「休市」及其上一个交易日的读数与日期

#### Scenario: 对数与比较同时请求
- **WHEN** 用户打开 `/invest/chart?s=NVDA&cmp=SPY&log=1`
- **THEN** 以百分比坐标显示比较，对数按钮置灰并说明原因；移除 `SPY` 后切回对数坐标

#### Scenario: 分时跨市场
- **WHEN** 主标的为 `NVDA`，用户切到 5 分钟线并尝试叠加 `hk00700`
- **THEN** 比较按钮置灰，提示「分时不能跨市场比较」

#### Scenario: 比较标的取数失败
- **WHEN** 叠加的 `SPY` 返回上游错误
- **THEN** 主图与其他叠加正常显示，图例里 `SPY` 标「暂不可用」
