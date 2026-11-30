# L-094 接入说明（交给 manager 统一合并）

## 1. 本次已经改的（都在本分支，没有动共享文件）

| 位置 | 改动 |
|---|---|
| `docs/research/recent-health-2026-11-30/` | `LITERATURE.md`、`IDEAS.md`、`SPEC.md`（预注册冻结 04c43d6a）、`fetch_etf.py` / `fetch_btc.py` 与 `inputs/` 快照、`cn_series.mjs`（A 股 15 指数日净值，复用 L-062 拼接与 strategies.mjs）、`run.py` → `results.json`、`replicate.py` → `replication.json`（56 项一致）、`export_ui.py`、`RESULTS.md`、本文件 |
| `src/features/strategy-lab/RecentHealthStudy.tsx` + `.test.tsx` | 研究卡片（article id `lab-recent-health`）与组件测试（3 个用例） |
| `src/features/strategy-lab/data/recent-health.json` | 页面数据（`export_ui.py` 导出，只含汇总） |

**没有改**：`src/pages/StrategyLab.tsx`、`strategy-summary.ts`、`research-map.ts`、`src/data/siteUpdates.ts`、`docs/research/LEDGER.md`、`src/pages/VerifiedStrategies.tsx`、综合策略、说明书、任何仓位规则、任何研究的原结论。

**复现**（仓库根目录；需要主仓库的 `data-raw/managed-futures/raw/` AQR 文件，脚本找不到时自动只读主仓库同一路径）：

```
node docs/research/recent-health-2026-11-30/cn_series.mjs <临时目录>/l094_cn.json
research-py/.venv/bin/python -I docs/research/recent-health-2026-11-30/run.py <临时目录>/l094_cn.json
research-py/.venv/bin/python -I docs/research/recent-health-2026-11-30/replicate.py
python3 docs/research/recent-health-2026-11-30/export_ui.py
```

## 2. LEDGER 行（全文，追加在当前最后一行之后）

```
| L-094 | 2026-11-30 | 站内在用 / 在跟踪规则的近期体检（用户「特别是最近是否有效」；描述性，不判定）：现行 v2.2（不借钱）、M13、L-037 板块轮动、L-026 防守倾斜、L-042 风格轮动 R2、L-055 管理期货卫星（另报 E1）、L-078 R2、L-004 朋友 ETF 择时（影子口径 = L-056 主口径）、L-062 空仓持红利低波、L-057 ERP 三档、L-069 金银比 + VIX 买白银（逐笔）、L-039 BTC MA200（只历史部分）；各用自己的对照，报 2010 / 2015 / 2020 / 2023 年起年化、最大回撤、夏普与滚动 36 个月超额；结论按 SPEC 机械规则分仍有效 / 减弱 / 已失效 / 样本太短（2015 年起与 2020 年起优势方向 + 2015 年起另一边在容差 × 2 内） | 04c43d6a（`recent-health-2026-11-30/SPEC.md`，计算前冻结） | 各研究冻结输入（KF 大盘 / 12 / 49 行业到 2026-09、AQR TSMOM 到 2026-05、L-042 `inputs/legs_dxus.csv` 到 2023-10、15 个中证全收益指数与 H20269 到 2026-11-27、L-057 冻结快照月末摘录、L-066 逐笔）；新取 Yahoo SPY / BIL / DBMF / KMLM 月末到 2026-11（只报告）、Bitstamp BTC/USD 日线到 2026-11-26（L-039 同一组请求重取，复现逐位一致）；未读 factorlab 锁箱、未打开风格轮动 `confirm/legs_*_full.csv`（锁箱段只引用已公布数字）、未读 L-047 跌停数据、未读 `public/data/crypto-forward/` | 0（描述，不占试验） | **描述，不判定，不改任何原结论**（2026-11-30，第二实现 56 项一致，最大差 9.4e-11）：**仍有效 7**——L-078 R2（对现行 2015 年起 +2.02、2020 年起 +2.94 个百分点，回撤同；2023 年起 +0.08、回撤深 2.1）、L-055（对 M13 +0.32 / +0.14 / +0.07，只剩零头）、L-042（除美国发达 2015–2023-10 夏普 0.30 对 0.26；锁箱段 1.46 对 1.20，美国反向）、L-004（2015 年起 15 个指数回撤全部更浅，中位浅 27；年化差中位 −0.9）、L-062（年化差中位 +5.2，但一直持有红利低波 9.0% 更高）、L-057（回撤比同平均仓位浅 4.7 / 3.0；2023 年起深 1.0）、L-039（回撤浅 11–20，但 2020 年起少赚 8.0）；**减弱 2**——v2.2（2015 年起回撤 −19.2% 对大盘 −24.8%，年化少 3.7，2020 年起少 5.3，超出容差）、L-069（2015 年起 10 笔赢 5、中位 −0.25）；**已失效 3**——M13（2010 年后四个起点都跑输大盘，2015 年起 12.0% 对 13.5%）、L-037（2015 / 2020 年起夏普低于大盘，2023 年起年化落后 10.2）、L-026（2015 年起年化 −2.0、夏普 0.71 对 0.77）。美股不借钱写法 2010 年后无一跑赢持有大盘；ETF 实盘近似 2023 年起 E1 −0.11、R2 −0.41（对现行）。综合策略与说明书不改。见 `docs/research/recent-health-2026-11-30/RESULTS.md` |
```

## 3. 研究中页签（`src/pages/StrategyLab.tsx`）

`LAB_STUDIES` 加一项，建议放 `audit`（规则可信度）页签 `rules` 组，紧跟 `lab-offense-defense-rerank`（同为对已有规则的描述性整理，不是候选检验）：

```ts
{ id: 'lab-recent-health', tab: 'audit', group: 'rules', title: '在用规则近期体检：最近还管不管用？', date: '2026-11-30', status: 'note', statusText: '描述（不判定）', summary: '12 条正在用或正在跟踪的规则，用 2015、2020、2023 年起的数据各和自己的对照比一遍：仍有效 7 条、减弱 2 条、已失效 3 条。现行综合策略防守还在但每年少赚 3.7 个百分点；谷底回补对现行仍多 2 个百分点；管理期货补位只剩零头；M13、板块轮动、防守倾斜最近都不管用了。不改任何原结论。', Component: RecentHealthStudy },
```

文件顶部 `import RecentHealthStudy from '../features/strategy-lab/RecentHealthStudy'`。

## 4. 策略汇总（`strategy-summary.ts`）

建议放在 L-084 之后（同为描述性条目）：

```ts
{
  id: 'L-094',
  title: '在用规则近期体检（2015 / 2020 / 2023 年起）',
  market: 'multi',
  family: '其他',
  verdict: 'audit',
  verdictText: '描述（不判定）',
  when: '—',
  why: '近期段研究时都看过，只描述方向，不是样本外检验。仍有效 7（谷底回补、管理期货卫星〔只剩零头〕、风格轮动海外、朋友择时防守、空仓持红利低波、ERP 三档、BTC 均线防守），减弱 2（现行 v2.2 代价变大、金银比买白银），已失效 3（M13 对大盘、板块轮动、防守倾斜）。美股不借钱的写法 2010 年后都没跑赢持有大盘。',
  next: '不改规则；真正的检验仍靠 2026-12 起的前推记录（L-086 管理期货补位、L-057、L-062、L-069、L-039）。',
  link: lab('lab-recent-health'),
  date: '2026-11-30',
},
```

（`lab()` 若需要 search 参数，按 tab 补 `?tab=audit`。）

## 5. 研究地图（`research-map.ts`）

第 10 行「点时数据与防过拟合」的 `us` 追加一格（跨市场，只放一处）：

```ts
{ s: 'note', text: '在用规则近期体检（L-094，2015 / 2020 / 2023 年起，描述）' },
```

## 6. 网站更新（`src/data/siteUpdates.ts`，顶部加一条）

```ts
{
  id: 'lab-recent-health-2026-11-30',
  date: '2026-11-30',
  title: '研究中新增「在用规则近期体检」：12 条规则最近还管不管用',
  description: '把正在用或正在跟踪的 12 条规则，用 2010、2015、2020、2023 年起的数据各和自己的对照比了一遍，并看滚动 36 个月的超额走势。仍有效 7 条（谷底回补、管理期货卫星但只剩零头、海外风格轮动、朋友择时的防守、空仓持红利低波、ERP 三档、BTC 均线防守），减弱 2 条（现行综合策略防守还在但每年少赚 3.7 个百分点、金银比买白银），已失效 3 条（M13 对大盘、板块轮动、防守倾斜）。只是描述，不改任何原结论和综合策略（L-094）。',
  href: '/invest/strategy-lab?tab=audit#lab-recent-health',
},
```

## 7. 「通过检验」页

不适用：本研究不判定，没有任何一项因此「通过」，不放通过检验页。已在通过检验页的 L-042（风格轮动）与 L-055 的卡片可以考虑加一句「近期体检：仍有效（L-094）」，由 manager 决定，本分支没有改。

## 8. 给 manager / 用户的要点

- **已失效 3 条都是「研究中 / 影子运行」的东西，不是仓位规则**：L-037 板块轮动、L-026 防守倾斜各自的 ETF 影子记录照常，届时复核可引用本体检。M13 不是现行规则（用户默认不借钱）。
- **现行 v2.2 判「减弱」**：防守还在，代价比以前大（2020 年起每年少赚 5.3 个百分点）。这是描述，不触发任何规则修改。
- **数据来源变化**：L-057 原始文件、L-039 原始响应、L-055 的 ETF 原始文件已不在本机。本研究改用 L-057 冻结快照摘录（`scripts/research/erp-forward/frozen-window.json`）与重新取的 Bitstamp 数据，复现均逐位一致（见 RESULTS 第六节第 6 条）。
- 本分支在 worktree 里建了 `node_modules` → 主仓库的软链接（未提交，用于 typecheck / lint / vitest）。
