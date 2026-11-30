# L-114 合并说明（manager 统一合并）

结论：**按规则跳过**（冷却期 + 同一候选已在 L-008 F1 / F2、L-009 判过不通过）。0 个确认候选，不占规则 7 的季度预算。没有页面卡片（没有结果可展示）。

## LEDGER 行（全文）

| L-114 | 2026-12-01 | 热度分位基准漂移（审计 5.3：滚动 20 年 / 去趋势分位、雷达分档单独标定）——**按规则跳过** | 未预注册（`heat-percentile-2026-12-01/SKIP.md`） | 美国 1973–2026（已用） | 0 | **跳过**：滚动 20 年分位即 L-008 F2、对称分档即 L-008 F1（2026-11-24 均不通过），去趋势分位是同一方法的变体，用新热度改仓位即 L-009 M2–M5（不通过），冷却至 2027-02-22；同一数据上重测同一候选不产生新证据。热度与雷达档位不决定仓位（L-009），只剩展示层问题，改法见 INTEGRATION；证据只能靠前推 |

## 建议的生产改法（展示层，不改仓位，不需要回测）

1. `scripts/lib/combined-strategy/matrix.mjs` `buildEvidence`：`since2000.months === 0` 时补一句「2000 年以后没有出现过，统计全部来自 1973–1999 年。」；页面 `src/features/combined-strategy/` 九格卡片同步。
2. `scripts/lib/market-radar/indicators.mjs` `aggregateScores` 的 `tier: baseTier(score)`：保留数值，但页面上档位名旁标「借用宏观攻守分档线，不用于定仓位」；或在雷达页只显示综合分。改文案要同步说明书里对应段落（说明书由用户决定是否改）。
3. 雷达指标卡（`buildIndicators`）：在全史分位旁另算并展示「近 20 年分位」（只展示、不计分，`percentileSince` 同理），热度说明写明计分仍用全史分位及其在 2000 年后长期偏热的原因；与指标注册表（`src/features/macro/indicatorRegistry.ts`，PE 分位默认近 10 年）的口径差异在注册表里登记。
4. 不改：`rankAt` 计分口径、`classifyHeat` 阈值、`fusion.mjs` 任何规则。

## 其他共享文件

- research-map / strategy-summary / LAB_STUDIES / siteUpdates：不加（没有结果）。如需在研究地图标注，可在「热度 / 雷达分位」对应行写「L-114 跳过：L-008 F2 已测，冷却至 2027-02-22」。
- TODO `docs/TODO-投资工具优化.md` 5.3：建议改写为「仓位检验按 LEDGER 规则跳过（L-114）；展示层改法见 `docs/research/heat-percentile-2026-12-01/INTEGRATION.md`」。
