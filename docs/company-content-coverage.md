# 公司研究资料缺口检查

离线检查**合并后**的公司研究正文是否可读。默认通过 esbuild 调用 `src/data/companyShardBuild.ts` 的 `buildResolvedCompanies`，合并五市场（`us` / `ndx` / `adr` / `hk` / `cn`）手工页与 `public/data/{market}.json` 补全层——与详情分片、公司页同一口径。只读；不改任何数据。

与成分检查、新鲜度检查不重复：那些管名单与时效；本工具管合并后正文缺口、占位、索引/refs 对齐。

## 用法

```bash
node scripts/company-content-coverage.mjs
node scripts/company-content-coverage.mjs --json
node scripts/company-content-coverage.mjs --json --samples 5
node --test scripts/company-content-coverage.test.mjs
```

`--json` 输出完整 `issues[]`，按 `kind` / `field` / `market` 筛选。`path` 为页面定位（如 `/research-notes/us/ABBV#cd-thesis`），不是 raw JSON 行号。

## 检查什么

| 类别 | `kind` | 含义 |
| --- | --- | --- |
| 缺项 | `missing` | `thesis` / `risk` / `next` / 资料来源 / `profile` / `moat` 为空；或合并后公司不在 `company-index` / `company-refs.items` |
| 占位 | `placeholder` | 「程序化初筛占位」等，或字段实质只剩 `[MISSING]` |
| 无详情 | `no_detail` | 索引有代码，但 `buildResolvedCompanies` 结果中没有 |
| 不一致 | `inconsistent` | 合并后名称 vs 索引/refs；`market` 字段不符；`researchReport` 断链 |
| 不适用 | `na` | 程序化初筛不要求独立报告/护城河/简介深度 |

**不算必须**：`scenarios`、`ratioNote`、行情 `metrics` / `marketRefresh`。

资料来源检查只识别线索，包括公司网址、`researchReport`、带证据词的 `asOf` 和原件类指标。它不会联网核实原文或判断内容正确性。纯日期 `asOf`（如 `2026-10-01`）**不算**证据；行情刷新源不算。

**不要**用 `site-text-*` 猜测是否有详情——以合并结果为准。

## 注意

- `company-refs` 映射在 **`items`**（inline 外壳），不要把外壳顶层当成代码表。
- `summary.issueCount`、`byField` 和待核查清单均排除不适用项。`issues` 和 `byKind.na` 保留这些记录，便于复核分类。
