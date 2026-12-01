# L-117 CLARIFY-2：前推生产数据源与研究快照的差别

写于建立月度前推台账时（2026-12-01）；2026-12-01 审查后补港股月末价、利率原生月与 Shibor/FRED 对照数字。票规则本身不变；回放测试仍用研究冻结快照对 `results.json` 的 `f_series` 逐月零差。本文件只说明**前推生产**读数用了哪些站内源。

| 票 / 输入 | 研究快照 | 前推生产 | 说明 |
|---|---|---|---|
| A 股估值 PE | 乐咕沪深 300 滚动 PE（`lg_pe_csi300`） | 同口径：乐咕 `index-basic-pe` 的 `addTtmPe`（Node 直取，与 akshare `stock_index_pe_lg` 同源） | 有生产采集 |
| 港股估值 PE | 亿牛恒指 PE 全历史 | 亿牛 `/t/all` + `data-raw/jixing-global/hk-daily.json` 官方日报拼接（`market-cycle-hk-pe-history.mjs` 同逻辑） | 亿牛指数序列 2026-10-30 停更后接官方日值 |
| A 股价格 | 中证 000300 | `public/data/index-history.json` 的 `csi300.monthly` | 月末价 |
| 港股价格 | Yahoo ^HSI 日线 → 月末 | **`indexes.hsi.daily` 按月取最后一个交易日**（`lastByMonth`） | **不用** `hsi.monthly`：Yahoo `interval=1mo` 经 `parseMonthly` 后 bar 时间戳是香港时间每月 1 日 00:00，`toISOString` 变成上月最后一天，导致整列错一个月（例：`hsi.monthly['2026-10-31']=22694.77` 其实是 11-27 收盘）。与研究 `yahoo_hsi_daily` 比，趋势票 225 个月里约 38 个月不一致。`hsi.daily` 自 2021-11 起，够 10 个月趋势窗。`parseMonthly` 时区错位影响其他页面，本分支不改，见 TODO 子项 |
| A 股资金面 | FRED `IR3TIB01CNM156N` 中国 3 个月银行间利率（月均值） | `public/data/cn-market-data.json` 的 `cnShibor3m`（中国货币网 Shibor 3M）取**当月真实月末值** | **口径替代**。适配层回放：2007-04～2026-09 共 **234** 个可比较月，FRED 不利 **19** 次、Shibor 不利 **12** 次，票不一致 **13** 个月（FRED 多报不利 10 次、Shibor 多报 3 次）。前推只记 Shibor，不回改历史研究。阈值仍是「比 3 个月前高 ≥ 1 个百分点」 |
| 港股资金面 | 港金管局月末 1M HIBOR | 同源：HKMA `hk-interbank-ir-endperiod` 的 `ir_1m` | 有公开 API。**发布滞后**：公报常晚于月末；禁止用 `monthlyFfill` 把未发布的 M 月填成 M−1。冻结前要求 **M 与 M−3 都是当月真实观测**（历史内部缺口可以填）。A 股 Shibor 在 `cn-market-data` 过期时同理 |
| 全球票 | v2.2 实时档位 `pageFinal` | `macro-posture.json` 前推记录里该月 **正式定档** `final`（`status=official`） | 月末未正式定档则本月不冻结，下一次再试 |

## 冻结就绪与顺序

- 按月顺序处理：遇到未就绪月份 **break**（不 `continue` 跳过后面月份乱序追加）。
- 就绪：各输入日期落在信号月 M；利率 M 与 M−3 为原生值；v2.2 正式定档；四张票可算。
- 月末过后超过 10 个日历日仍未就绪 → 写入 `missing` 并以非零退出（避免每天静默 exit 0）。

## 判定时点与收益算法

- 前推起点：2026-12 月末信号；满 36 个信号月至 **2029-11**。
- 收益月 t 用信号月 t−1 的 f（SPEC 第 3 节票 → 第 2 节收益）；对应收益窗到 **2029-12**，**最早判定 2030-01**（不是 2029-12）。
- 组合收益：SPEC 第 2 节人民币全收益（美股 / A 股 / 港股扣年费、现金 = 上月末中国 3M 利率 / 1200、调仓 κ = 0.15%）与 L-106 组合引擎；台账同步冻结收益月目标权重（`returns[]`），损益待收益月收齐后写入。
- L-107 风格：第一次可判「不确定」；满 **60** 个月（约 **2031-12**）终判。门槛：三地组合（C1）回撤浅于固定 43/36/21，且年化差 ≥ −1 个百分点 → 确认；回撤更深或年化低 1 个百分点以上 → 不成立；其余不确定。
