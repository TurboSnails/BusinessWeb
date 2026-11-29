# L-080 接入说明（交给 manager 统一合并）

## 1. 本研究已经提交的（只在自己的目录和新文件里）

| 位置 | 内容 |
|---|---|
| `docs/research/option-sentiment-us-2026-11-30/` | LITERATURE、IDEAS、SPEC（冻结 **46465686**）、`build_inputs.py` + `inputs.json`（Cboe SKEW / VIX3M 快照）、`signals.py`、`diag.py` + `diag.json`、`run.py` → `results.json`、`replicate.py` → `replication.json`、`export_ui.py`、RESULTS、本文件 |
| `src/features/strategy-lab/OptionSentimentUsStudy.tsx` + `.test.tsx` | 研究卡片（article id `lab-option-sentiment-us`，testid 同名）与组件测试（3 项通过） |
| `src/features/strategy-lab/data/option-sentiment-us.json` | 页面数据（`export_ui.py` 导出；第二实现不一致时拒绝导出） |

**没有改**（按任务书留给 manager）：`src/pages/StrategyLab.tsx`、`strategy-summary.ts`、`research-map.ts`、`src/data/siteUpdates.ts`、`docs/research/LEDGER.md`、`src/pages/VerifiedStrategies.tsx`、综合策略与说明书。

**本机依赖**：`run.py` 通过 `modules.load()` 需要 `data-raw/managed-futures/raw/`（AQR 原始文件，gitignore，不入库）。在 worktree 里我是软链到主仓库的同名目录，没有提交该软链。

## 2. LEDGER 行（全文，加在 L-079 之后）

| L-080 | 2026-11-30 | 美股期权市场读数作综合策略仓位信号（研究地图「还没做」的 SKEW + 文献更强的方差风险溢价 VRP、VIX 期限结构）。确认候选（均为**进攻型**，按 OFFENSE-OR-DEFENSE 门槛 O1–O3 + R1–R5）：C1 VRP 高位补满（月末 VIX² − 当月日收益已实现方差 ≥ 扩张窗口 80% 分位 → 之后 3 个月股票补到 100%，其余 v2.2）；C2 = C1 + VRP < 0 时下个月封顶 50%。对照现行 v2.2（不借钱），另报持有标普、同平均仓位恒定。另 16 格探索（阈值 / 持有期 / 三个月 RV / 滚动分位、VXO 版 1986 起、加续持、只防守、SKEW 两个方向、期限结构倒挂降仓 / 反向补满、叠加 L-078 R1 / R2） | 46465686（SPEC、IDEAS、LITERATURE、信号计数，计算前冻结） | FRED VIXCLS 1990 起、VXOCLS 1986–2021、VXVCLS 2007-12 起与标普日收盘（复用 gsr-vix-bottom / divergent-vol 冻结输入）；Cboe SKEW 1990 起、VIX3M 2009-09 起（新取，首次使用）；Ken French 大盘 / RF、v2.2 pageFinal；美国 1990–2026 已用掉，最高「历史未证伪」；未读 factorlab 锁箱 | 2（另 16 个探索） | **C1、C2 都「不通过」**（2026-11-30，pandas 第二实现 40 个数一致，最大差 0）：1990-02 至 2026-09 C1 年化 12.20%、夏普 0.748，现行 10.10% / 0.730、持有 11.25%；但最大回撤 −22.90%（2021-12 → 2022-09）比现行 −19.17% 深 3.73 个百分点，**O2 不过**，成本翻倍深 3.83（R5 不过）；O1、O3、两半（+1.27 / +2.94）、晚一个月（+2.15 / 深 2.58）、循环平移 p 0.002（Holm 0.005）、去掉 2020 年仍 +1.50 都过。C2 11.38% / −24.35%，O2、R2、R5 不过（降仓丢掉反弹月）。机制：缓跌熊市（2022、2000–02）期权一直贵，规则一直加仓；2022 危机段 C1 −22.9% 对现行 −13.6%。VRP 对之后 3 个月超额收益 1990–2007 t 3.19（复现 BTZ），2008–2026 t 0.43（发表后消失）；SKEW、期限结构 t ≈ 0。探索：X12 期限结构倒挂降仓 2008 年后回撤 −16.01% 对 −19.17%、年化 +0.14，但几乎只靠 2020 年一次、平移 p 0.11，只作线索；VXO 版回撤 −41%。综合策略不改，不建前推；VRP 补满类写法冷却至 2027-02-28。见 `docs/research/option-sentiment-us-2026-11-30/RESULTS.md` |

## 3. LAB_STUDIES 条目（`src/pages/StrategyLab.tsx`）

- import：`import OptionSentimentUsStudy from '../features/strategy-lab/OptionSentimentUsStudy'`
- 位置：`tab: 'vol'`、`group: 'assets'`，紧跟 `lab-strategy-optimize`（L-077）之后（L-078 已移到通过检验页）。

```ts
{ id: 'lab-option-sentiment-us', tab: 'vol', group: 'assets', title: '期权市场读数当仓位信号：方差风险溢价、VIX 期限结构、SKEW', date: '2026-11-30', status: 'fail', statusText: '不通过（回撤超限）', summary: '期权隐含波动减实际波动（方差风险溢价）是文献里最强的期权读数。补偿处于历史高位时把现金补满到 100% 股票 3 个月：1990–2026 年化 12.20%，现行 10.10%、持有标普 11.25%，时点检验显著；但 2022 年缓跌熊市里期权一直贵、规则一直加仓，最大回撤 −22.90% 比现行深 3.73 个百分点，超过 3 个百分点容差，不通过；再加「补偿为负时降仓」更差。读数的预测力在论文发表后（2008 年起）基本消失；SKEW、期限结构没有预测力，期限结构倒挂降仓只靠 2020 年一次，只作线索。综合策略不改。', Component: OptionSentimentUsStudy },
```

## 4. strategy-summary 条目（`src/features/strategy-lab/data/strategy-summary.ts`，放 L-078 之后）

```ts
{
  id: 'L-080',
  title: '期权市场读数当仓位信号：方差风险溢价、VIX 期限结构、SKEW',
  market: 'us',
  family: '仓位与杠杆',
  verdict: 'unreliable',
  verdictText: '不通过（回撤超限）',
  when: '宏观攻守 v2.2 档位不变；月末「VIX² − 当月实际方差」处在历史 80% 分位以上时，之后 3 个月把现金补满到 100% 股票（C1）；C2 再加「实际波动超过期权隐含时下个月封顶 50%」。不借钱。',
  why: '1990-02 至 2026-09 C1 年化 12.20%、夏普 0.748（现行 10.10% / 0.730，持有标普 11.25%），信号循环平移 p 0.002；但最大回撤 −22.90% 比现行 −19.17% 深 3.73 个百分点，超过进攻型门槛的 3 个百分点（成本翻倍也超）。2022 年这种缓跌熊市里期权一直贵，规则一直加仓（危机段 −22.9% 对 −13.6%）。C2 11.38% / −24.35% 更差。读数本身的预测力 1990–2007 t 3.19、2008 年后 t 0.43；SKEW、期限结构 t ≈ 0。',
  next: '综合策略不改，不建前推。期限结构倒挂降仓（探索）2008 年后回撤浅 3.16 个百分点，但几乎只靠 2020 年一次，若要继续只能从 2026-12 起前推观察；VRP 补满类写法冷却至 2027-02-28。',
  link: lab('lab-option-sentiment-us'),
  date: '2026-11-30',
},
```

（`lab()` 是该文件已有的辅助函数，L-077 同样写法。）

## 5. research-map（`src/features/strategy-lab/data/research-map.ts`）

- 第 12 行「另类数据与情绪」`us`：把 `{ s: 'todo', text: 'CBOE SKEW 指数；财报电话会文本' }` 换成两格：
  - `{ s: 'fail', text: '期权读数当仓位信号（L-080）：方差风险溢价补满年化 +2.1 个百分点但回撤超限；SKEW、期限结构无预测力' }`
  - `{ s: 'todo', text: '财报电话会文本' }`
- 第 8 行「动态仓位与风险缩放」`us` 可追加：`{ s: 'fail', text: '期权风险补偿高时补满股票（L-080，回撤超限）' }`（可选）。
- `RESEARCH_GAPS` 删除「CBOE SKEW 指数」一项（已做）。
- `MAP_AS_OF` 由 manager 统一更新。

## 6. siteUpdates 一条（`src/data/siteUpdates.ts` 顶部）

```ts
{
  id: 'lab-option-sentiment-us-2026-11-30',
  date: '2026-11-30',
  title: '研究中新增「期权市场读数当仓位信号」：方差风险溢价年化更高，但缓跌熊市里回撤超限',
  description: '研究地图里「期权情绪」一直没做。先读文献：期权隐含波动减实际波动（方差风险溢价）证据最强，VIX 期限结构和 SKEW 弱。事先选两个写法：补偿处于历史高位时把现金补满到 100% 股票 3 个月，1990–2026 年化 12.20%（现行 10.10%、持有标普 11.25%），但 2022 年那种慢慢跌的熊市里期权一直贵、规则一直加仓，最大回撤 −22.90% 比现行深 3.73 个百分点，不通过；再加「补偿为负时降仓」更差。这个读数的预测力在论文发表后基本消失，SKEW 与期限结构没有预测力。综合策略不改（L-080）。',
  href: '/invest/strategy-lab?tab=vol#lab-option-sentiment-us',
},
```

## 7. 通过检验页

两个确认候选都「不通过」，**不进通过检验页**。

## 8. manager 需要知道的

- O2 只差 0.73 个百分点；按 OFFENSE-OR-DEFENSE 不放宽门槛，同类写法在美国 1990–2026 上冷却到 2027-02-28。
- 探索 X12（期限结构倒挂降仓）形式上够得着防守型 D1 / D2（2008 年后回撤浅 3.16、年化 +0.14），但样本只有 19 年、好处来自 2020 年一次、平移 p 0.11、而且是看过结果后才补的描述；如要跟进，只能另立前推预注册（2026-12 起记录月末 VIX / VIX3M），不能在历史数据上升级。
- `OFFENSE-OR-DEFENSE-2026-11-30.md` 在主仓库工作区，worktree 的提交里没有这个文件（SPEC 只按路径引用）。
