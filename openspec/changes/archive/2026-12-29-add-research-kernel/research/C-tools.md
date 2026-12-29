# C：分析与排查工具（Perspective、Memray、magic-trace、Hardcaml、python-training）

日期 2026-12-29。上游快照：perspective `5227725`、memray `30056dc`、magic-trace `b3faf23`、hardcaml `d9da179`、python-training `0c53609`（`~/.cache/quant-upstream/`，只读）。上下文 `731bf14e…e220a` 已核验通过。

## 1. 逐仓库结论

| 仓库 | 结论 | 一句话理由 | 许可证 |
|---|---|---|---|
| Perspective | **不用**（学交互自己写） | 400 行研究登记要多下载约 4.8 MB（wasm + js），换来的分组 / 透视用几十行 JS 就能做 | Apache-2.0 |
| Memray | **直接用**（只作开发依赖） | macOS arm64 上能跑，几分钟内指出了读面板的内存和时间浪费 | Apache-2.0 |
| magic-trace | **不用** | 只支持 Linux + Intel CPU，本机 Apple M4 完全用不了 | MIT |
| Hardcaml | **不用**（借一条测试写法） | OCaml 的硬件设计库，我们没有 FPGA / 硬件设计 | MIT |
| python-training | **不用** | 面向业务人员的入门课，只有数据缺失可视化一处值得借 | Apache-2.0 |

## 2. 实测记录

### 2.1 环境

- macOS 26.4.1（25E253），Apple M4，10 核，24 GB。
- 临时环境 `$TMPDIR/toolsC/venv`：Python 3.12.14、pandas 2.3.3、numpy 2.5.5、pyarrow 26.0.1、memray 1.21.0、pyinstrument 5.1.4、viztracer 1.1.1、py-spy 0.4.4。
- 依赖来自 `uv export --frozen --no-hashes --no-emit-project`，没有改 `research-py/.venv`、`pyproject.toml`、`uv.lock`。
- **测量时本机很挤**：其他会话的 Python（单个约 9 GB）、安卓模拟器等让 swap 用到 18.5–25.7 GB。耗时抖动很大（同一脚本 36–156 秒），**只看量级和同次对照，不要跨工具比耗时**。内存数字受影响小。

### 2.2 怎样跑才不写登记簿

`evaluate_factor` 每调用一次都记账，不能关（`research-py/factorlab/evaluate.py:377`、`:571`、`:576`）。唯一出口是测试钩子 `guard.set_test_overrides(ledger_root=…)`（`guard.py:58`）：登记与序列写到临时目录；读仓库数据时一律截在锁箱起点前（`data.py:154-163`）。驱动脚本要点：

```python
guard.set_test_overrides(ledger_root=Path(tmp))          # 登记簿改写到 $TMPDIR
evaluate_factor("cn", "rev_1m", motivation="profiling")  # 旧因子；不打印任何统计
```

选 `rev_1m` 是因为它只用价格字段，不触发 `factor-data/cn/derived/` 的财报缓存写入。跑前跑后比对 `factor-ledger` 与 `factor-data`（不含 raw/）全部文件的修改时间和大小，无差异（第 6 节）。

### 2.3 数据规模

- `factor-data/cn/prices.parquet`：847 MB，16,221,435 行，28 列。
- 全历史评估第一次跑了 12 分钟以上仍在读数阶段（进程大部分被换出），我主动终止。**全历史下现有写法的峰值与耗时没有实测值。**
- 之后用子集：`$TMPDIR` 里另存 2019-01-01 至 2023-10-31 的 5,108,721 行（不含锁箱行），`FACTORLAB_DATA` 指过去，代码路径不变。面板 1,171 天 × 3,819 只（探索层 70%），12 个字段。

### 2.4 Memray（子集，一次完整探索层评估）

```
FACTORLAB_DATA=$TMPDIR/toolsC/data python -m memray run -o mem.bin drive.py <tmp-ledger>
python -m memray stats mem.bin
```

- `load_market 29.9s`，`evaluate_factor total 47.7s`，峰值内存 **3.81 GB**（面板本身只有 0.35 GB），累计分配 34.8 GB。
- 按累计分配量的前 5 个分配点（`memray stats`，路径在 site-packages 下）：

| # | 位置 | 累计 |
|---|---|---|
| 1 | `pandas/core/sorting.py:710` compress_group_index（pivot 内部） | 4.12 GB |
| 2 | `<frozen importlib._bootstrap>:488`（导入库） | 3.04 GB |
| 3 | `pandas/core/array_algos/take.py:157` | 2.00 GB |
| 4 | `pandas/core/algorithms.py:595` factorize_array | 1.80 GB |
| 5 | `pandas/core/array_algos/take.py:155` | 1.51 GB |

- 峰值时刻按我们自己的代码行归属（`FileReader.get_high_watermark_allocation_records`）：

| 位置 | 峰值时占用 | 是什么 |
|---|---|---|
| `research-py/factorlab/store.py:118` read_prices | 1.32 GB | `pd.read_parquet` 读全表（含一个恰好 1 GiB 的块，见下） |
| `research-py/factorlab/store.py:133` load_panel | 0.87 GB | 逐字段 `df.pivot(...).sort_index()` |
| `research-py/factorlab/store.py:122` read_prices | 0.44 GB | `df[df["date"] < cut]` 整表复制 |

峰值里有两个恰好 1.074 GB 的块（一个栈在 `pyarrow/dataset.py` 导入处，一个无栈）。推断是内存池一次性保留的地址空间、不一定常驻，**未核实**。

### 2.5 cProfile 与 pyinstrument（子集）

cProfile，`evaluate_factor` 共 36.1 秒（进程累计 42.7 秒）：

| 累计秒 | 位置 | 说明 |
|---|---|---|
| 24.8 | `factorlab/data.py:150` load_market | 占 69% |
| 23.2 | └ `factorlab/store.py:130` load_panel | 其中 pivot 内部 compress_group_index 14.1、argsort 6.4、factorize 3.9 |
| 5.0 | `factorlab/backtest.py:427` _backtest_vs_universe | 其中 `_bool`（`backtest.py:186`）3.1 |
| 2.2 | `factorlab/evaluate.py:56` _forward_returns | |
| 1.1 | `factorlab/guard.py:407` truncate_panel | |

pyinstrument（另一次运行，更挤，63.6 秒）结构一致：`DataFrame.pivot` 26.7、`DataFrame.combine_first` 5.3（`evaluate.py:71`）、`_bool` 5.7、`truncate_panel` 2.5、`restrict_codes` 1.4 秒。

### 2.6 本机可用的时间剖析器

| 工具 | 本机结果 |
|---|---|
| py-spy 0.4.4 | **不能直接用**：`This program requires root on OSX.`，要 sudo |
| pyinstrument 5.1.4 | 能跑，无需 sudo，直接出文本调用树。**推荐默认** |
| viztracer 1.1.1 | 能跑：`viztracer --min_duration 1ms -o viz.json drive.py …`，29.8 MB / 20,579 条时间线，`vizviewer viz.json` 本地看。想看「先后顺序」时用 |
| cProfile | 能跑，标准库，数函数调用次数用 |

viztracer 是本机最接近 magic-trace 时间线视图的东西（粒度是 Python 函数，不是每条分支）。

### 2.7 Perspective

**包名**：旧的 `@finos/perspective`、`@finos/perspective-viewer` 停在 3.8.0，npm 上标记 deprecated；现用 `@perspective-dev/{client,server,viewer,viewer-datagrid,viewer-charts,react}` 5.13.1。项目现归 OpenJS Foundation（`perspective/README.md:163-165`）。

**试验**：`$TMPDIR/toolsC/psp`，Vite 8.4.6 + React 18（与仓库 `package.json` 同大版本），400 行合成 JSON，只装数据网格插件（没装图表插件）。

```
npm i @perspective-dev/{client,server,viewer,viewer-datagrid,viewer-charts,react}@5.13.1 react@18 react-dom@18 vite@8 @vitejs/plugin-react
npx vite build && npx vite preview        # 再用 playwright-core + 本机 Chrome 打开
```

| 构建产物 | 原始字节 | gzip -9 | brotli |
|---|---|---|---|
| perspective-server.wasm | 2,692,321 | 2,660,272 | 2,648,821 |
| perspective-viewer.wasm | 2,097,109 | 2,088,294 | 2,083,046 |
| Grid chunk（js，含 perspective） | 311,446 | 79,692 | 65,125 |
| Grid chunk（css） | 184,507 | 29,814 | 24,142 |
| 合计（Perspective 增量） | 5,285,383 | 4,858,072 | 4,821,134 |

- wasm 内部已自压缩（`pro_self_extracting_wasm`），gzip / brotli 几乎压不动。React 主包另计（142 KB / gzip 46 KB）。构建还吐出一个 677 KB 的 `perspective-js.wasm`（因我 `?url` 引了它），浏览器没有请求。
- **懒加载**：可以。`React.lazy` 后 Perspective 全在独立 chunk 和 wasm 里，首页不带。
- **离线静态数据**：可以。`fetch` JSON → `worker.table(rows)` 实测通过，无服务器。Arrow `ArrayBuffer` 见其 `packages/react/README.md`，**未实测**。
- **React 18 接法**：`<PerspectiveViewer client={table} config={{group_by:['市场','结论'], columns:[…], aggregates:{…}}}/>`；启动时 `perspective_viewer.init({server: fetch(SERVER_WASM), viewer: fetch(VIEWER_WASM)})`，wasm 用 `?url` 引入，`build.target: 'esnext'`（上游 `docs/md/how_to/javascript/importing.md`「Vite」节）。引擎跑在 blob Web Worker 里。
- **移动端**：iPhone 13 视口模拟下能渲染，页面无横向滚动；打开设置面板后面板占右侧一半多，表格被挤到只剩一列半，拖拽分组在触屏上**未实测**。本机 localhost 就绪时间：桌面首开 3.2 秒、移动模拟 0.9 秒，**不代表真机和真实网络**。
- **中文与主题**：`viewer/dist/css/intl/zh.css` 汉化了设置面板；`TOTAL`、`count` / `avg`、`Rollup`、`Flat` 仍是英文。自带十余套主题（CSS 文件）。默认正蓝负红，和 A 股「红涨」习惯不同；能否改、怎么改**未核实**。

**现有做法对照**

- `src/features/screener`：只有 `types.ts` 和测试夹具，没有表格。
- `src/features/strategy-lab`：约 110 个 `.tsx` 手写 `<table>`，配 `components/ui/TableWrap.tsx`（吸顶表头、固定首列）和 `LabTable.tsx`（对比表、差值着色）。研究汇总 `StrategySummary.tsx` 是卡片列表，已有多词搜索、结论 / 市场 / 层级 / 新目标筛选（`:299-305`、`:419`）、视图记在 localStorage。
- `src/features/research-hub`：只有 `FinancialHistory.tsx` 一处表格，同样走 `TableWrap`。
- 仓库没有表格库和虚拟滚动。

**判断：为 400 行引入它不值。**

- `docs/research/LEDGER.md` 现有 398 条 `| L-` 行；结构化的 `strategy-summary.ts` 只有 133 条，且 `StrategyEntry` 没有「年化」「回撤」字段。**真正缺的是结构化登记数据，不是表格控件**：第一步是从登记簿生成 `public/data/research-registry.json`。
- 值得学、自己写的四个交互：①按市场 / 结论分组并显示计数（`Map` 分组 + 折叠行）；②一张二维透视（行 = 类型，列 = 结论，格子 = 条数，点格子下钻到列表，用来查重）；③列选择（复选框，存 localStorage）；④保存视图（筛选 + 分组 + 列写进 URL 参数，可分享，比它的 `save()/restore()` 更合静态站）。
- 何时才换（经验判断，**未实测**）：几千行以内原生表格加分页或折叠够用；上万行先加虚拟滚动（如 TanStack Virtual，十来 KB 量级，未核实）；要让人在浏览器里对 **10 万行以上**的明细（逐笔、逐日持仓）临时任意透视时，Perspective 才划算。

### 2.8 magic-trace

- 只支持 Linux；依赖 Intel Processor Trace，**不支持 ARM、不支持 AMD**，建议 Skylake 及以后。来源：上游 wiki「Supported platforms, programming languages, and runtimes」（2026-12-29 读取）；`magic-trace/README.md`「Install」第 1 条（VMs are mostly not supported, Intel only, Linux only）。
- 虚拟机：要求宿主机是 KVM、内核 5.0+（同一 wiki 页）。Apple 芯片上的 Docker / Linux 虚拟机是 ARM，一样不行。
- Python：**只能解出 C 帧**（同一 wiki 页「Python, but magic-trace will only decode C frames」），看不到我们的 Python 函数名。
- 所以「普通 Python 开发者优先装 magic-trace 立刻见效」在本机**不成立**：装不了；就算换一台 Intel Linux，看纯 Python 研究代码也得不到函数级结果。本机替代见 2.6。

### 2.9 Hardcaml

用 OCaml 写 FPGA / ASIC 硬件设计和仿真的库，和行情研究、回测、静态网站没有交集。可借的一条是**期望测试**（`docs/waveforms.md:72-99`：把仿真波形印成 ASCII，作为 `[%expect]` 存进源码，改了行为 diff 一眼可见）：新内核可以对一个小样例把「逐日 日期 / 信号 / 目标仓位 / 成交 / 净值」印成定宽文本作为金样文件，回测与逐日前推两条路各印一份，要求逐位相同。这正好对应 BRIEF 的验收项，pytest 里比字符串即可，不需要新依赖。

### 2.10 python-training

课程目录（`notebooks/`）：`0_best_practices`、`1_basic`、`2_straddle`、`3_flights`、`4_webapi`、`5_website`、`6_financial_data`、`7_advanced_plotting`、`8_altman_z_double_prime`、`9_3d_plotting`；Apache-2.0。README 写明面向 JPMorgan 的业务分析师和交易员的入门培训。

**不够用。** 真正值得借的只有一处：

1. `3_flights.ipynb`：用 `missingno.matrix` 画数据缺失矩阵。我们的「数据体检」可以照这个思路做：按字段 × 年份输出缺失率表（自己用 pandas 写，不必加依赖）。

其余（单元测试、蒙特卡洛定价、网页 / 接口抓取、seaborn / plotly 画图）我们已经有或用不上。`8_altman_z_double_prime.ipynb` 的 Z'' 公式可当候选因子素材，但那是一次新试验，要走预注册并占预算，不是工具，这里不计。

## 3. 建议的开发依赖与命令

`research-py/pyproject.toml` 单独开一组，默认 `uv sync` 和 CI 不装：

```toml
[dependency-groups]
profile = [
  "pyinstrument>=5.1",
  "memray>=1.21; sys_platform != 'win32'",
  "viztracer>=1.1",
]
```

不加 py-spy（macOS 要 sudo）、不加 magic-trace。`.gitignore` 加 `research-py/.profiles/`。

一条命令（草案，**未运行**；放新内核的命令行里）：

```
uv run --group profile python -m labkit.profile [--tool time|mem|trace] -- <脚本> [参数…]
```

| `--tool` | 包住 | 输出（`research-py/.profiles/<UTC 时间>/`） |
|---|---|---|
| `time`（默认） | pyinstrument | `time.txt` 调用树、`summary.json`（墙钟、CPU、`ru_maxrss`、git 提交、数据快照哈希、swap 已用量） |
| `mem` | `memray run` + `memray stats` | `mem.bin`、`mem.txt`、`flame.html`、峰值时按本仓库代码行归属的前 10 项 |
| `trace` | viztracer `--min_duration 1ms` | `trace.json`（`vizviewer` 打开） |

两条必须写进实现：①目标脚本若会调 `evaluate_factor`，命令先把登记簿指到临时目录（测试钩子），并只允许评估登记簿里已有的因子、不打印统计，否则剖析就成了不记账的试验；②swap 已用很高时在 `summary.json` 标「耗时不可信」。

## 4. 性能热点与改法

都只给建议，仓库代码没动。

### 4.1 读面板：`store.py:114-133`（最大的一项，已做对照实测）

现状三个浪费：读整个文件后才按日期过滤（`:118-126`）；过滤时整表复制（`:122`）；每个字段单独 `df.pivot`，12 个字段把同一套 (date, code) 索引重算 12 遍（`:133`）。

改法：日期过滤下推给 pyarrow、`code` 用字典编码、日期和代码只因子化一次、各字段直接撒点进二维数组。

```python
t = pq.read_table(path, columns=["date", "code", *fields], filters=[("date", "<", end_ex)],
                  read_dictionary=["code"])
d_idx, dates = pd.factorize(t.column("date").to_numpy(), sort=True)
ca = t.column("code").unify_dictionaries().combine_chunks()
names = np.asarray(ca.dictionary.to_pylist(), dtype=object); order = np.argsort(names)
rank = np.empty_like(order); rank[order] = np.arange(len(order))
c_idx = rank[ca.indices.to_numpy()]
for f in fields:                      # 布尔字段用 float32，空值为 NaN
    m = np.full((len(dates), len(names)), np.nan); m[d_idx, c_idx] = t.column(f).to_numpy()
```

（布尔列需 `to_numpy(zero_copy_only=False).astype("float32")`。）

对照（子集，11 个字段，同一脚本各跑两次）：

| | 墙钟 | CPU | 峰值内存 |
|---|---|---|---|
| 现有 `store.load_panel` | 17.5 / 18.6 s | 12.7 / 14.1 s | 3.55 GB |
| 改法 | **0.9 / 0.9 s** | 0.9 / 1.0 s | **1.66 / 1.71 GB** |

- 输出逐位一致（行列索引相同；布尔按 0 / 1 / NaN 比较）。
- 同一改法跑**全历史**（起点到 2023-10-31）：8.9 s（CPU 3.9 s），峰值 4.0 GB，面板 2.05 GB。现有写法全历史没跑出来。
- 预计收益：子集上一次评估 36 s → 约 14 s（按 cProfile 扣减推算，**未整体实测**）。
- 顺带收紧护栏：现在锁箱行会先整表读进内存再丢掉，下推后根本不读。

落地前必须处理：①`pivot` 遇重复 (date, code) 会报错，撒点会静默覆盖，要显式查重；②过滤后字典里若残留无行的代码，列要剔掉；③布尔列从可空 `boolean` 变成 float32，要核对所有读 `limit_up` / `limit_down` / `is_suspended` 的地方（`universe.bool_values` 支持浮点，其余**未核实**）；④加一个新旧逐位一致的测试。

### 4.2 `evaluate.py:71` combine_first

`px.where(has).combine_first(close.ffill())` 两边同形状，等价于 `np.where(np.isnan(px), ffill, px)`。微基准（子集全列）：4.46 s → 0.125 s，结果一致。预计每次评估省 2–5 s（随机器负载）。

### 4.3 截断与分层的二次复制：`guard.py:407`、`data.py:85`

读完再 `.loc` 删行、删列，pyinstrument 下共 3.9 s。做 4.1 时把日期上界和本层代码一起下推（代码少读约 30%），这两步变成空操作。预计省 1–4 s 和一份面板拷贝（**未实测**）。

### 4.4 `backtest.py:186` _bool

每次回测对布尔宽表 `reindex` 后转 numpy，两次剖析里 3.1–5.7 s；单独微基准只有 0.47 → 0.34 s（float32），差距可能来自内存压力下 3,819 个扩展列块的开销。**收益不确定**，做完 4.1 后重测再决定。

### 4.5 导入开销

`guard.py` / `evaluate.py` 导入 scipy、statsmodels 约 4 s（pyinstrument 2.5 + 1.8 s）。一次性开销，批量研究里可忽略，不建议改。

## 5. 与事实不符的说法

**限制**：派给我的材料里只有贴文的一句话和 11 个仓库名单（快照 `BRIEF.md`、任务说明），贴文全文不在，无法逐条核对全文。需要的话请把原文给我。

| # | 说法 | 事实 | 出处 |
|---|---|---|---|
| 1 | 「普通 Python 开发者优先装 magic-trace 立刻见效」 | 只支持 Linux | wiki Supported platforms；`magic-trace/README.md` Install |
| 2 | 同上 | 只支持 Intel（Intel PT），不支持 ARM / AMD | wiki 同页「Supported CPUs」 |
| 3 | 同上 | Python 只解出 C 帧 | wiki 同页「Supported runtimes」 |

另外两点提醒（不确定贴文是否这样写）：Perspective 若写作 `@finos/perspective`，该包已弃用（npm registry）；Memray 不支持 Windows（`memray/README.md:43`）。

## 6. 收尾核对

```
$ diff before.txt after.txt ; echo diff_exit=$?      # factor-ledger 与 factor-data（不含 raw/）全部文件 mtime + 大小
diff_exit=0
$ git status --short research-py/factor-ledger ; echo git_exit=$?
git_exit=0
```

`research-py/factor-ledger` 没有新增改动。临时脚本和产物都在 `$TMPDIR/toolsC/`（会被系统清理；要留的代码已摘在上面）。
