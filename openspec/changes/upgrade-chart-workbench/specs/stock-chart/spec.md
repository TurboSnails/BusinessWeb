# stock-chart

## ADDED Requirements

### Requirement: 全站只有一份技术指标实现
所有前端 K 线图 SHALL 从 `src/features/chart-kernel/` 取指标计算；RSI、BOLL、KDJ 的结果 MUST 与 `scripts/ths-screener-lib.mjs` 对同一输入逐值一致（误差 ≤ 1e-9），不足窗口的位置为 null。

#### Scenario: 与技术选股一致
- **WHEN** 对同一份 `sh600519` 日线夹具分别用 kernel 与 `ths-screener-lib.mjs` 计算 RSI(14)、BOLL(20,2)、KDJ(9,3,3)
- **THEN** 每个位置的值相等，`NaN` 对应 `null`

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

### Requirement: 触屏手势不劫持页面滚动
在触屏设备上，图表 MUST 把纵向滑动交给页面滚动；横向拖动平移、双指缩放；长按显示十字光标并在读数栏显示当前 K 线与各指标的值。

#### Scenario: 手机上滚过图表
- **WHEN** 390 px 宽下手指从图表区域纵向滑动
- **THEN** 页面滚动，图表的可见区间不变

#### Scenario: 长按看读数
- **WHEN** 在某根 K 线上长按 300 ms
- **THEN** 出现十字光标，读数栏显示该日开高低收、涨跌幅与各指标值；点图外空白处后消失

### Requirement: 叠加比较
图表 SHALL 支持最多 3 个比较标的，以可见区间起点为 0% 的百分比坐标显示；任一比较标的取数失败 MUST 只影响该标的。

#### Scenario: 比较标的取数失败
- **WHEN** 叠加的 `SPY` 返回上游错误
- **THEN** 主图与其他叠加正常显示，图例里 `SPY` 标「暂不可用」
