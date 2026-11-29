# L-084 接入说明（交给 manager 统一合并）

## 1. 本次已经改的（都在本分支，没有动共享文件）

| 位置 | 改动 |
|---|---|
| `docs/research/offense-defense-rerank-2026-11-30/` | `build.py`（只读各研究 results.json → `results.json`）、`export_ui.py`、`make_tables.py`（生成 RESULTS 里的两张大表：`python3 -I make_tables.py results.json leads|all`）、`results.json`、`RESULTS.md`、本文件 |
| `src/features/strategy-lab/OffenseDefenseRerankStudy.tsx` + `.test.tsx` | 研究卡片（article id `lab-offense-defense-rerank`）与组件测试（4 个用例） |
| `src/features/strategy-lab/data/offense-defense-rerank.json` | 页面数据（`export_ui.py` 导出，一行一条） |

**没有改**：`src/pages/StrategyLab.tsx`、`strategy-summary.ts`、`research-map.ts`、`src/data/siteUpdates.ts`、`docs/research/LEDGER.md`、`src/pages/VerifiedStrategies.tsx`、综合策略、说明书、任何仓位规则。

**依赖**：卡片与 RESULTS 引用的门槛文件 `docs/research/OFFENSE-OR-DEFENSE-2026-11-30.md` 目前只在主仓库工作区（未提交），本分支里没有；合并时请一并提交它。

**本研究不需要预注册、第二实现、文献**（任务书第 1、3 步与第 4 步第二实现对描述性重排不适用）：没有新试验，只做「已有数字相减 + 取中位数 + 比门槛」。复现：`python3 -I docs/research/offense-defense-rerank-2026-11-30/build.py && python3 -I docs/research/offense-defense-rerank-2026-11-30/export_ui.py`。

## 2. LEDGER 行（全文，追加在 L-083 之后）

```
| L-084 | 2026-11-30 | 攻守二选一口径下重排已算过的策略（描述性，不判定）：按 `OFFENSE-OR-DEFENSE-2026-11-30.md` 的进攻型 O1–O3 / 防守型 D1–D3（美股综合策略对现行 v2.2 不借钱，单一市场对一直持有），把 L-004 至 L-078 与 RETURN-OBJECTIVE 中已有年化 / 最大回撤 / 夏普的 135 行候选、探索格子与参照重新分类；只读各研究 results.json（少数照抄 RESULTS.md），不重算收益；R1–R5 未逐条重做 | 无（描述性，不预注册；用户 2026-11-30 要求） | 各研究已用数据（全部已看过） | 0（描述，不占试验） | **描述，不判定，不改任何原判定**（2026-11-30）：不借钱的写法中进攻型够格 29 行、防守型够格 14 行、攻守都够格 5 行；借钱 11 行不适用；无法判断 3 行；都不够 73 行。美股 19 行进攻型够格里 13 行含「现金部分放管理期货」同一模块；L-077 K1 / K2 因回撤容差由 1 放到 3 个百分点而变「够格」（规则变松，证据未变强）；美股防守型只有 L-016 K3、L-074 非对称波动目标两行，都几乎只靠 2020 年。A 股防守型集中在跌停潮（L-047 / L-075）与朋友择时（L-004 / L-056 / L-063），进攻型最大为 L-053 C1 红利低波替代（+5.79 / 回撤浅 3.54 / 夏普 +0.26）。给用户挑前推的 3 条线索：① 现金部分放 ≤15% 管理期货（L-078 E1，可与 R2 合并一份影子记录）；② A 股跌停潮半仓（L-075 R1 口径 +0.86 / 浅 13.80，胜过同平均仓位）；③ A 股红利低波替代（L-053 C1，需用户决定是否重开）。是否建前推由用户决定。见 `docs/research/offense-defense-rerank-2026-11-30/RESULTS.md` |
```

## 3. 研究中页签（`src/pages/StrategyLab.tsx`）

`LAB_STUDIES` 加一项（建议放在 `audit` 页签 `rules` 组，紧跟 `lab-overfit-audit`；它和过拟合审计一样是对已有结果的整理，不是候选检验）：

```ts
{ id: 'lab-offense-defense-rerank', tab: 'audit', group: 'rules', title: '按「攻守二选一」重新排一遍已经算过的策略', date: '2026-11-30', status: 'note', statusText: '描述（不判定）', summary: '把 135 行已经算过的候选和探索按新口径（进攻或防守一边明显占优、另一边差不多）重新比了一遍，不重算收益、不改任何原判定。不借钱的写法里进攻型够格 29 行、防守型 14 行、两边都够 5 行；美股进攻型大多用到同一个模块（现金放管理期货）。挑出 3 条值得建前推记录的线索：管理期货补位、A 股跌停潮半仓、A 股红利低波替代。', Component: OffenseDefenseRerankStudy },
```

并在文件顶部 `import OffenseDefenseRerankStudy from '../features/strategy-lab/OffenseDefenseRerankStudy'`。若 manager 想单独成组，可在 `LAB_GROUPS.audit` 加 `{ id: 'rerank', label: '按新口径重排' }` 并把 group 改成 `'rerank'`。

## 4. 策略汇总（`strategy-summary.ts`）

建议放在 L-061 之后（同为描述性条目）：

```ts
{
  id: 'L-084',
  title: '按「攻守二选一」重排已算过的策略',
  market: 'multi',
  family: '其他',
  verdict: 'audit',
  verdictText: '描述（不判定）',
  when: '—',
  why: '看过结果后换门槛的描述，不是检验，不改任何原判定。135 行里不借钱的进攻型够格 29、防守型 14、两边都够 5；美股 19 行进攻型里 13 行含「现金部分放管理期货」，L-077 K1 / K2 因回撤容差放宽到 3 个百分点才变够格；A 股防守型集中在跌停潮与朋友择时，进攻型最大是红利低波替代（年化 +5.79 个百分点）。',
  next: '挑出 3 条值得建前推的线索（管理期货补位、A 股跌停潮半仓、A 股红利低波替代），是否建由你决定。',
  link: lab('lab-offense-defense-rerank'),
  date: '2026-11-30',
},
```

（`lab()` 若需要 search 参数，按 `LAB_STUDIES` 的 tab 补 `?tab=audit`。）

## 5. 研究地图（`research-map.ts`）

第 10 行「点时数据与防过拟合」的 `us` 追加一格（这张表跨市场，只放一处即可）：

```ts
{ s: 'note', text: '按攻守二选一口径重排已有结果（L-084，描述，不改原判定）' },
```

## 6. 网站更新（`src/data/siteUpdates.ts`，顶部加一条）

```ts
{
  id: 'lab-offense-defense-rerank-2026-11-30',
  date: '2026-11-30',
  title: '研究中新增「按攻守二选一重排」：已经算过的策略按新口径重新比一遍',
  description: '按「进攻或防守一边明显占优、另一边差不多」的新口径，把站内 135 行已经算过的候选和探索重新比了一遍：不重算收益，不改任何原判定，只用来挑值得建前推记录的线索。不借钱的写法里进攻型够格 29 行、防守型 14 行、两边都够 5 行；美股进攻型大多来自同一个模块（现金部分放管理期货）。挑出 3 条线索：管理期货补位、A 股跌停潮半仓、A 股红利低波替代，是否建前推由你决定（L-084）。',
  href: '/invest/strategy-lab?tab=audit#lab-offense-defense-rerank',
},
```

## 7. 「通过检验」页

不适用：本研究不判定，没有任何一项因此「通过」，不放通过检验页。

## 8. 给 manager / 用户的决定点

1. **管理期货补位**：L-078 INTEGRATION 已有影子记录草案；建议把「现行 + 管理期货（E1）」作为主线、R2 作为并行一档写进同一份前推预注册（判定条件事先写定）。
2. **A 股跌停潮半仓**：如要前推，需另写预注册（2026-12 起，跌停占比每日更新）；L-047 的 2023-11 以后留出段仍按原计划等锁箱解封后读一次，两者不冲突。触发稀少，判定可能要多年。
3. **红利低波替代**：用户 2026-11-28 已决定 L-053 不建前推；若按进攻型重开，要写新预注册并说明是看过 L-084 后提出的。
4. 其余「够格」行或已在影子 / 前推记录中（L-004、L-057、L-062、L-037、L-026、L-027、L-042），或证据只靠一次事件 / 近年反向，不建议另建。
