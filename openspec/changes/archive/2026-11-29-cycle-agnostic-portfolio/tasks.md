# 任务

Orchestrator（Claude 主会话）负责拆分、审稿、合并与发布；实现与独立第二实现交给不同的子 agent；Verifier 以命令输出为准。本变更只含第 0–2 阶段；第 3–5 阶段见 design 第 6–7 节，各自另开变更。

## 0. 共同规则（owner：`docs/research/portfolio-modules-2026-11-29/COMMON.md`）

- [x] 0.1 写 `COMMON.md`：目标、杠杆（默认不借钱）、成本、样本分工、试验预算（含项目级 Holm 与美国累计次数）、独立第二实现、页面规则（新条目适用、旧条目不改判）；引用 LEDGER 规则，不重抄
- [x] 0.2 LEDGER 登记 L-061「组合诊断（描述性，0 候选）」
- 验收：COMMON.md 与 LEDGER 行入库

## 1. 组合诊断（owner：`docs/research/portfolio-modules-2026-11-29/`、`src/features/strategy-lab/`）

- [x] 1.1 写并提交冻结规格 `DIAG.md`（模块分层、统一口径、危机段规则与生成的清单、有效赌注定义、核对容差），提交前不载入任何模块收益
- [x] 1.2 模块序列：SEC 读已有序列；V22 / TILT / STY / MF 按冻结规则在统一口径下重建，逐项与原研究核对并记录
- [x] 1.3 `diagnose` 脚本：相关（全期 / 2000 起 / 危机月，含重叠月数）、分层有效赌注数与区间、危机段表；结果只含汇总统计
- [x] 1.4 独立第二实现：覆盖序列重建、相关、有效赌注数与危机表
- [x] 1.5 导出页面数据；研究地图页签末尾新增「组合诊断」一节与测试；LEDGER L-061 写结论
- 验收：同输入两次输出一致（除生成时间）；第二实现差 < 1e-9 或在核对容差内；`npx vitest run src/features/strategy-lab`、typecheck、390 宽无横向溢出

## 2. 风险读数（owner：`src/pages/WatchBoard.tsx`、`src/features/market-cycle/`，立项时细化）

- [x] 2.1 盘点所需读数的数据文件与日期（宏观档位、趋势、估值分位、三个风险偏好比值、信用利差、VIX）→ `docs/research/portfolio-modules-2026-11-29/PHASE2-INVENTORY.md`
- [x] 2.2 在观察盘 / 宏观温度新增「风险预算」读数块：再跌 30% 的损失、可用现金（本机读取，不上传）、三个比值（只展示，注明证据）、过期提示 → `src/features/risk-budget/`，观察盘 `/watch`；宏观温度页未加（同一组读数已在观察盘，避免两处维护）
- [x] 2.3 耦合清单（design 第 4 节）：用户授权维护者决定，四处全部保留并写明理由
- 验收：页面标「描述，不是买卖建议」；耦合清单结论已写入 design
