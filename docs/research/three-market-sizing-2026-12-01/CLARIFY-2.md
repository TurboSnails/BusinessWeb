# L-117 CLARIFY-2：前推生产数据源与研究快照的差别

写于建立月度前推台账时（2026-12-01）。票规则本身不变；回放测试仍用研究冻结快照对 `results.json` 的 `f_series` 逐月零差。本文件只说明**前推生产**读数用了哪些站内源。

| 票 / 输入 | 研究快照 | 前推生产 | 说明 |
|---|---|---|---|
| A 股估值 PE | 乐咕沪深 300 滚动 PE（`lg_pe_csi300`） | 同口径：乐咕 `index-basic-pe` 的 `addTtmPe`（Node 直取，与 akshare `stock_index_pe_lg` 同源） | 有生产采集 |
| 港股估值 PE | 亿牛恒指 PE 全历史 | 亿牛 `/t/all` + `data-raw/jixing-global/hk-daily.json` 官方日报拼接（`market-cycle-hk-pe-history.mjs` 同逻辑） | 亿牛指数序列 2026-10-30 停更后接官方日值 |
| A 股 / 港股价格 | 中证 000300 / Yahoo ^HSI | `public/data/index-history.json` 的 `csi300.monthly` / `hsi.monthly` | 月末价 |
| A 股资金面 | FRED `IR3TIB01CNM156N` 中国 3 个月银行间利率（月均值） | `public/data/cn-market-data.json` 的 `cnShibor3m`（中国货币网 Shibor 3M）取月末值 | **口径替代**：Shibor 3M 与 FRED 银行间月均值不是同一序列；前推只记 Shibor，不回改历史研究。规则阈值仍是「比 3 个月前高 ≥ 1 个百分点」 |
| 港股资金面 | 港金管局月末 1M HIBOR | 同源：HKMA `hk-interbank-ir-endperiod` 的 `ir_1m` | 有公开 API |
| 全球票 | v2.2 实时档位 `pageFinal` | `macro-posture.json` 前推记录里该月 **正式定档** `final`（`status=official`） | 月末未正式定档则本月不冻结，下一次再试 |

前推起点：2026-12 月末；满 36 个冻结月（至 2029-11）按 L-107 风格判定：三地组合（C1 仓位）回撤是否浅于固定 43/36/21，且年化差 ≥ −1 个百分点。
