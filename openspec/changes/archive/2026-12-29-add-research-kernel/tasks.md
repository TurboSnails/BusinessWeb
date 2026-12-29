# 任务

顺序：先契约，再并行实现，再集成与审查。同一文件只有一个 owner。每项都先写失败测试。方括号里是审查条件编号（design 第 10 节）。

## 1. 契约与骨架（manager）
- [x] 1.1 `labkit/types.py`、`labkit/errors.py`、`labkit/__init__.py`、`tests/test_labkit_types.py`。[B1、B2、B3]
- [x] 1.2 审查人复核（design 10.8）；N1–N7 已改进契约（10.9）。

## 2. 引擎（worker 引擎）　文件：`labkit/{view,schedule,engine,costs,lookahead,_replay,forward}.py`、`tests/test_labkit_{engine,lookahead,forward}.py`、`tests/labkit_cases.py`
- [x] 2.1 视图：截断、只读、`available_at` 严格早于 `now` 才可见、零点时间戳到下一交易日才可见、`rng()` 由种子与决策日生成；`hindsight` 特征让结果带标记。[C3]
- [x] 2.2 日程与成交规则（含晚 `month_offset` 个月）；成本、现金；一份记账函数供 `run` 与 `run_targets`；台账；终止、停牌、缺价、杠杆；`start` 前的决策照常挂单；目标已终止留现金；同收盘成交；部分顺延。[B2、N1、N2、N4、N6]
- [x] 2.3 分段续跑 = 一次跑完（逐位一致）；日历未知停在前一天；策略状态 JSON 往返；金样文本测试。[B3、B4]
- [x] 2.4 前视检查：以决策日为切点、新进程、新实例、保留日历、先查确定性；毒化作用在原始表；比较决策与切点前的字段和特征；策略文件静态检查。五种故意前视的样例全部被拦，两种正常策略不误报。[B5、C2]
- [x] 2.5 前推：状态存取、只追加、`recorded_at` 与 `late`、数据修订与规则改动分开报；`view_hash` 含 `held()` 与策略状态；成交与决策取自 `DayRow`。[C4、N3]
- [x] 2.6 性能：9 年 × 500 只月度调仓 `run` < 30 秒，`run_targets` < 1 秒。

## 3. 指标、检验与门槛（worker 统计）　文件：`labkit/{metrics,inference,robust,gates}.py`、`tests/test_labkit_{metrics,inference,robust,gates}.py`
- [x] 3.1 指标与检验，口径必填；手算样例 + 第三方对照（statsmodels、arch、scipy）；空值报错。D 报告里的真实错误做成反例。
- [x] 3.2 稳健性：成本翻倍、晚一期、去掉最好一年、两半、2015 / 2020 / 2023 起、2008 年段、循环平移安慰剂、同平均仓位恒定持有。`run_targets` 由参数传入。
- [x] 3.3 `objective`、`offense`、`defense` 三套门槛与等级；附加条件带 `on_fail` 并按顺序判；探索封顶「线索」；缺指标按不过处理；「样本不足」条件先于主门槛。[C7]

## 4. 数据、流程与命令（worker 流程）　文件：`labkit/{inputs,align,doctor,registry,study,cli,prof,__main__}.py`、`labkit/templates/`、`tests/test_labkit_{inputs,align,doctor,registry,study,cli}.py`、`research-py/pyproject.toml`（仅 profile 组）、`uv.lock`、根目录 `.gitignore`（仅加两行：`local/` 与快照目录）
- [x] 4.1 输入锁、时点对齐、体检九项（`key_dup / px_positive / ohlc / missing / ret_extreme / adj_jump / survivorship / return_basis / last_bar`）；`load_prices` 的 `universe` 必填，前推用到 `factor-data` 就报错；`factor-data` 直读检查只查本研究目录。[C11、C12、C17]
- [x] 4.2 查重、冷却、名额：只对结构化行自动拒绝，旧行列「可能冲突」并要求 `--not-variant-of … --reason`；产物过期先调 Node 重生成。[C9、C10]
- [x] 4.3 `new / check / register / freeze / amend / run / replicate / judge / profile` 状态机与退出码；`engine: labkit | custom`；冻结记录须在 `HEAD`；`runs.jsonl`；受保护哈希含递归导入的仓库内文件；`run-meta.json` 与 `results.json` 分开；用 factorlab 行情的研究预注册文件名为 `PREREG.md`；复算与 `custom` 脚本拿到的是按名字链接好全部输入的临时目录。[C5、C6、C11、C16、N7]
- [x] 4.4 `register`：锁放 `git-common-dir`，编号取工作区与 `origin/main` 最大值加一，插在最后一条 `| L-` 行之后，写前再读。[C8]
- [x] 4.5 不可再分发或许可未知：序列写 gitignore 的 `local/`，入库结果只留标量；`check` 同查暂存区与已跟踪文件、主目录绝对路径。[C13]
- [x] 4.6 `forward` 命令只做薄包装，调用 2.5。

## 5. 登记检索（worker 网站）　文件：`scripts/build-research-registry.mjs`、`scripts/lib/research-registry.mjs`、`scripts/build-research-registry.test.mjs`、`src/features/research-registry/`、`src/pages/StrategyLab.tsx`、`src/data/siteMap.ts`、`package.json`、`scripts/vercel-ignore-build.sh`、`scripts/deploy-branch-sync.mjs` 及测试、`scripts/lib/dataset-specs.mjs`、`.gitignore`（仅加两份产物）
- [x] 5.1 解析器与两份 JSON（列表截 160 字、全文另放），带登记簿 sha256；解析行数 = `| L-` 行数；多列行、`L-093` 重复、待算行做成样例；单行问题只警告。[C10、C14]
- [x] 5.2 「查研究」页签：搜索、筛选、市场 × 结论计数、地址栏可分享、手机卡片；样式进 CSS；组件测试用假数据；全站索引只登记页签。[C14]
- [x] 5.3 只改登记簿时 Vercel 与 `deploy` 同步也会构建，补测试。[C14]

## 6. 读数优化（worker 优化）　文件：`research-py/factorlab/store.py`、`tests/test_factorlab_store_pushdown.py`
- [x] 6.1 下推日期与代码、一次因子化；与旧实现逐位一致（值、dtype、行序、索引、列名）；重复键与旧实现一样报错；锁箱行不进内存。不动 `evaluate.py`，不改可空布尔列类型。[C15]

## 7. 复算旧研究（worker 复算，依赖 2、3）　文件：`research-py/labkit_parity/`、`tests/test_labkit_parity.py`
- [x] 7.1 宏观攻守 v2.2（E1 口径）：不扣费与扣费各跑一次，逐日净值相对差 ≤ 1e-9；晚一个月期末净值 175.0978。[C1、N1]
- [x] 7.2 可转债双低 L-093：事后剔除用 `hindsight=True` 对上旧净值 ≤ 1e-9；另报「只用当时可知信息剔除」的差距；晚一个月能跑完。[C1、C3、N2]

## 8. 演练新研究（依赖 2–4、6；预注册与计算分两次提交）　文件：`docs/research/yearend-consumption-<日期>/`
- [x] 8.1 立项、锁定输入、体检、写 `PLAN.md`（E 报告 7.4，「值得前推」改为「线索」）、`check`、`register`、冻结（单独提交）。
- [x] 8.2 计算、独立复算、判定、归档。逐日、逐月、逐年序列只写 `local/`。[C13]

## 9. 审查、文档、发布
- [x] 9.1 独立代码审查（规范轴 + 规格轴）与独立找错；修复。
- [x] 9.2 `docs/research/RESEARCH-WORKFLOW.md`（人看）、`agent-kit/common-brief.md`（agent 用，改掉「写 SPEC.md、不许改登记簿」两条旧规矩）。[C16]
- [x] 9.3 验证报告、全量检查、发布、线上核对、归档本 change。
