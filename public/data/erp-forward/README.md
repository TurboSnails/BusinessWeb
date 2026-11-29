# L-057 前推影子记录

`l057.jsonl` 由 `.github/workflows/erp-forward-record.yml` 调用 `scripts/erp-forward-record.mjs` 写入，规格见 `docs/research/erp-timing-cn-2026-11-28/PREREG.md` 第九节（冻结 3906a52a）与 `CLARIFY-1.md`、`CLARIFY-2.md`。

- 第一行对应 2026-12 决策月（2026-12-31 收盘后写入）；上线前这里只有这份说明和一个空的 `l057.jsonl`（占位，免得页面请求它时报 404；空文件与不存在等价，脚本照常从首行写起）。
- **只追加，不回改**；每行一个 JSON 对象，`prev_sha256` = 上一行原文（UTF-8，不含换行）的 SHA-256，首行为 64 个 0。
- 字段：`decision_date`、`written_at`（UTC）、`late`（补写时）、`pe_lg`、`pe_csindex`、`pe_source`、`y10`、`y10_source`、`erp`、`z`、`tier`（C1 档位）、`ey_z`（E1）、`m1_yoy`、`m2_yoy`、`sc_stat_month`、`tier_e2p`（E2′）、`prev_sha256`。
  首行另有 `prev_tier`：2026-11 按同一规则算出的档位。按 CLARIFY-2，2026-11 用冻结快照的值（取自 2026-11-27），z 窗口里的 2026-11 也用它。
  漏写行：`{"decision_date", "written_at", "missing": true, "tier": <沿用上月>, "prev_sha256"}`。
- `pe_source` / `y10_source` 写成「来源:观测日期」，例如 `legulegu:2026-12-31`、`csindex:2026-12-31（乐咕当月取不到，按 PREREG (b) 切换）`、`eastmoney:2026-12-31`、`chinabond:…`。
- 哈希链校验失败时脚本停止写入、工作流失败，由 data-freshness 巡检告警；不自行修复，报告 manager。
- 这是研究记录，不是买卖指令；在「前推通过」之前 ERP 只作展示，不进入任何仓位规则。
