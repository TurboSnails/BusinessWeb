# B｜数据层：从 ArcticDB、Flint、TernFS、D-Tale 学什么、怎么写

2026-12-29。快照 v0002。上游为 `~/.cache/quant-upstream/`（只读）：ArcticDB `3e965f3`（2026-12-24）、flint `e4d0aba`（2019-08-06）、ternfs `a765867`（2026-12-24）、dtale `a580797`（2026-12-28）。上游路径写 `仓库/文件:行号`。标「推断」的是我的判断，标「未核实」的没有查。

## 1. 一句话结论

| 仓库 | 结论 | 理由 |
|---|---|---|
| ArcticDB | **学设计自己写**，不引依赖 | 版本号 / 快照 / 按时刻读 / 下推值得照做；但许可证对「生产用途」和「有经济收益」有限制，不收我们 schema 的 `string`、`boolean` 类型，`as_of` 按写入时间而不是公告时间，清理旧版本后历史读不回 |
| Flint | **不用**，只借连接语义 | 2019-08 后无提交，仅支持 Spark 2.3 / 2.4；我们单机 pandas，`merge_asof` 够用 |
| TernFS | **学三条设计**，不用软件 | GPL-2.0-or-later 的分布式文件系统，单机用不上 |
| D-Tale | **不作依赖**；需要时在临时环境手工看数 | 是交互看表工具，默认检查偏通用统计，缺金融检查；检查清单自己写 |

### 我们现在的数据层（基线）

- 布局：`{root}/{market}/{securities,prices}.parquet` + `raw/` + `MANIFEST.json`（`research-py/factorlab/schema.py:3-21`）。体积：`factor-data` 12 GB（cn 8.4 G，其中 `cn/raw` 7.5 G；hk 2.2 G；us 1.0 G），`data-raw` 931 MB，`docs/research` 997 MB。
- cn 日线：16,221,435 行、28 列、16 个行组，847 MB 单文件，覆盖 2005-01-04 至 2026-11-27。
- 快照身份：`MANIFEST.json` 记 sha256，`data.snapshot_hash` 取其哈希（`factorlab/data.py:127-133`）；`datapack.py` 能按预注册冻结的 sha256 核对（`datapack.py:124-161`）。但文件原地覆盖写（`store.py:65-72`），旧内容不保留。
- 锁箱：`store.read_prices` 默认截掉起点及以后（`store.py:114-127`）；`data.load_market` 按模式和解封凭证截断（`data.py:150-197`）；财报按 `avail_date` 截（`fundamentals_cn.py:97-104`）。
- 点时：`schema.py:19-20` 要求「事后才知道」的字段不得当历史值。cn 的 `is_st` 在 2010-01 至 2023-10 无缺失（本次实读 10,523,005 行）。

### ArcticDB 要点

- 能力：`read(symbol, as_of=版本号|快照名|时间, date_range, columns, query_builder, lazy)`（`ArcticDB/python/arcticdb/version_store/library.py:2123` 起，`as_of` 说明在 2151）；`snapshot()`（同文件 2861）；`QueryBuilder` 过滤 / 投影 / 分组 / 重采样（`processing.py:445` 起）；`lmdb://` 本地后端（`adapters/lmdb_library_adapter.py:106`）。
- 实测语义（7.4.0 临时库）：改写后 `as_of=写入前时刻`、`as_of=快照名`、`as_of=0` 都读回旧值；再以 `prune_previous_versions=True` 写一次后，版本号和时间两种读法报 `NoSuchVersionException`，只有进了快照的版本还在。该参数默认 False（`library.py:1136` 起的说明）。
- **`as_of` 是「库里什么时候写进去的」**，不是「市场当时什么时候知道的」。回填三年前的公告，`as_of` 帮不上，仍要自己存 `known_at`（推断，依据上面的参数说明）。
- 安装：macOS arm64 + Python 3.12 **能装**，`uv pip install arcticdb` 得 7.4.0 的 `cp312-macosx_15_0_arm64` wheel（上传日 2026-12-22）。
- 类型：pandas `string`（含 `pd.NA` 语义）和可空 `boolean` 列写入报错（实测；`object` 可以）。`store` 读出的正是这两种类型，接入要先转换。

**许可证（BSL 1.1），逐字引用**

- `ArcticDB/LICENSE.txt:31`：「The Licensor hereby grants you the right to copy, modify, create derivative works, redistribute, and make non-production use of the Licensed Work. The Licensor may make an Additional Use Grant, above, permitting limited production use.」
- `LICENSE.txt:7-15`：「Additional Use Grant: You may make use of the Licensed Work under the terms of this License, provided that you may not use the Licensed Work for a Database Service. A “Database Service” is a commercial offering that allows third parties (other than your employees and contractors) to access the functionality of the Licensed Work by creating tables whose schemas are controlled by such third parties.」
- `LICENSE.txt:17-23`：「the change date is two years as of the release date of the respective version」，到期转 Apache 2.0。
- `ArcticDB/README.md:142-143`：「users may not use ArcticDB for production use or for a Database Service, without agreement with Man Group Operations Limited.」
- `ArcticDB/docs/mkdocs/docs/licensing.md:7`：「ArcticDB is available at no cost for non-commercial, personal, or academic use.」
- `licensing.md:9`：「a commercial agreement is required for any business use. That includes use in research or dev environments, or where any economic benefit is being derived.」

对本项目（推断，非法律意见）：网站不提供让第三方建表的服务，「Database Service」一条碰不到。风险在另外两条：许可正文只给「非生产用途」，附加授权的措辞又没有明说放开生产用途；FAQ 把「产生任何经济收益」归为需商业协议。用它产出指导实盘的研究并发布到公开网站，能否算个人非生产用途说不清。公开仓库只声明依赖、不分发其代码，不触发「须展示许可」一条。两年前的版本（README 版本表：5.1 于 2026-11-15 转 Apache）没有这层限制，但 PyPI 上 4.5.0 / 5.0.0 / 5.1.0 / 5.2.0 都没有 cp312 macOS arm64 wheel（其余版本未核实）。

### Flint 要点

- `leftJoin(right, tolerance, key)`：向后取最近一行，默认容差 `0ns` 即精确匹配（`flint/python/ts/flint/dataframe.py:576`；`TimeSeriesRDD.scala:997-1028`）。`futureLeftJoin(..., strict_lookahead)`：向前取最近一行，`True` 时只接受严格更晚的行（`dataframe.py:611`；`TimeSeriesRDD.scala:1034-1069`）。容差是绝对时长窗口（`Windows.scala:32-52`），不认交易日。
- 窗口与 summarizer：`summarizeWindows`（`dataframe.py:1099`）、`addWindows`、`summarizeCycles`、`summarizeIntervals`；summarizer 有均值、方差、协方差、相关、分位数、OLS、EWMA、z-score 等（`python/ts/flint/summarizers.py`）。
- 维护：最后提交 2019-08-06；要求 Spark 2.3 / 2.4（`flint/README.md:17`）；PyPI `ts-flint` 最新 0.6.0（2018-07-25）。
- `merge_asof` 覆盖面（本次小样例核过前五项）：向后 = `leftJoin`；`direction="forward"` = `futureLeftJoin`；`allow_exact_matches=False` = 严格（pandas 两个方向都支持，Flint 只给了向前）；`by=` = `key`；`tolerance=` = 容差。时间窗 summarizer 用 `groupby().rolling("20D", closed=...)` 可替代。覆盖不了的只有分布式执行，我们 1,600 万行不需要。注意两张表都要按连接键 `on` 全局排序。

### TernFS 对研究快照有用的四点

1. 文件建好后不改（`ternfs/README.md:14`）→ 快照按内容哈希命名，只增不改。
2. 半写文件对读者不可见（`README.md:27`）→ 先写临时文件，`os.replace` 原子改名，清单最后写。
3. 元数据与内容分离（元数据分片与块服务是两套组件，`README.md` Components 节）→ 清单（小、进 git）与数据（大、gitignore）分开，引用只靠哈希。
4. 防静默损坏：有 scrubber 巡检（`README.md:155`）；删除先留快照、到期才清（`docs/gc.md`）→ 打开时校验哈希，提供 `verify --all`；清理只删没有任何研究引用的文件。

### D-Tale 默认做什么

它主要是网页看表工具，下列是打开某列或某面板时才算的，没有「一键体检、给出通过 / 不通过」（依据 `dtale/dtale/` 下 `describe.py`、`views.py`、`duplicate_checks.py`、`correlations.py`、`timeseries_analysis.py`、`ppscore/`）。

| 项 | 实现 | 对行情数据 |
|---|---|---|
| 缺失数 / 占比、计数、分位 | `describe.py:6-70` | **有用** |
| 重复行 / 列 / 列名 | `duplicate_checks.py` | **有用**，需按 `(date, code)` 键查 |
| 异常值：四分位距 1.5 倍 | `views.py:2479` 起 | **不适合收益率**：实测 t(3) 模拟收益 5.2% 被标出 |
| 偏度、峰度 | `views.py:773-778` | 参考值，不宜设门槛 |
| 低方差（唯一值比 <0.1 且最频值 / 次频值 >20） | `views.py:2441-2447` | 可抓停更的常数列 |
| 相关矩阵（Pearson） | `correlations.py:31` | 查重复因子有用 |
| PPS（超过 5,000 行先抽样） | `ppscore/calculation.py:215` | 数据体检用不上 |
| HP / BK / CF 滤波、季节分解、STL | `timeseries_analysis.py` | 是分析不是检查；双边滤波用到未来值，**不得进信号** |

缺的金融检查：停牌缺口、复权因子跳变、幸存者偏差、价格口径与总收益口径混用、时区、最后一根未收盘 K 线、供应商回填（在上述文件里没找到对应实现）。

- 离线无界面：`load_describe`、`calc_outlier_range`、`ShowDuplicates`、`ppscore` 能直接 import 调用；实测把 `socket.connect/bind` 禁掉后可跑。但 `dtale.views` 会连带导入 Flask 整套依赖，首次导入要建 matplotlib 字体缓存。
- 许可：LGPL-2.1（`dtale/LICENSE`、`README.md:2007`）。原样作依赖调用、不分发，对我们的代码没有开源要求；若改它的源码并分发，改动须按 LGPL 公开（推断）。

## 2. 接口建议（`research-py/labkit/`，签名级）

原则：labkit 不自己打开 `factor-data`；大行情只引用、不复制；一切时间点都显式传入。

```python
# 2.1 不可变快照
@dataclass(frozen=True)
class Source:  # 进清单
    name: str; url: str | None; fetched_at: datetime   # 带时区 UTC
    license: str                                       # 不知道就写 "unknown"
    notes: str = ""

def freeze(data: pd.DataFrame | bytes, source: Source, *, name: str,
           root: Path = SNAPSHOTS) -> Ref: ...
    # 序列化 → sha256(文件字节) 作 id → 临时文件 + os.replace → {root}/ab/<sha>；已存在则只追加来源记录
def open_ref(ref: Ref) -> pd.DataFrame | bytes: ...    # 读前校验哈希，不符即抛
def ref_market(market: Literal["cn", "hk", "us", "us_kf"]) -> Ref: ...
    # 不复制：记 factorlab MANIFEST 的 sha256；open 时比对当前文件，变了即抛
def lock(study_dir: Path, refs: dict[str, Ref]) -> Path: ...  # 写 inputs.lock.json（进 git）
def verify(study_dir: Path | None = None) -> list[Problem]: ...

# 2.2 按「当时可知」读取（事件类表：公告、财报、修订）
def as_known(table: pd.DataFrame, at: pd.Timestamp, *, key: list[str],
             known_col: str = "known_at") -> pd.DataFrame: ...
    # 只留 known_at <= at；同一 key 取 known_at 最新的一版；known_col 缺失或有空值即抛

# 2.3 时点对齐
def next_session(known_at: pd.Series, calendar: pd.DatetimeIndex, *,
                 market_close: time, tz: str, date_only: Literal["next", "same"] = "next") -> pd.Series: ...
    # 只有日期没有时刻 → 默认下一交易日；收盘后公告 → 下一交易日
def asof_join(left, right, *, on: str, right_on: str, by: list[str] | None = None,
              tolerance: pd.Timedelta | None = None, sessions: int | None = None,
              calendar: pd.DatetimeIndex | None = None, allow_exact: bool = False) -> pd.DataFrame: ...
    # 只做向后连接；默认严格（同一时刻不算已知）；保留 right_on 列供审计
def forward_label(...) -> pd.DataFrame: ...            # 向前取值另设函数，输出列强制带 fwd_ 前缀

# 2.4 体检
def check(df, spec: CheckSpec, *, previous: Ref | None = None) -> Report: ...
    # Report: items[(id, level: ok|warn|fail, n, sample_rows)], passed；写进研究目录

# 2.5 读行情的唯一通道
def load_prices(market, fields, *, mode="explore", token=None, prereg=None, start=None) -> MarketData:
    return factorlab.data.load_market(market, fields, mode, token, prereg, start=start)
```

### 体检清单与默认阈值（建议值，未在全部数据上校准）

| id | 检查 | 默认 |
|---|---|---|
| key_dup | `(date, code)` 重复 | >0 fail |
| px_positive | `close`、`close_adj` ≤0 | >0 fail |
| ohlc | 不满足 `low ≤ min(o,c) ≤ max(o,c) ≤ high` | >0 fail |
| missing | 必需列缺失占比 | >0 warn，>0.1% fail |
| ret_extreme | 复权日收益超出当日涨跌幅比例 0.6 个百分点（`no_limit_inferred` 日除外）；无涨跌停市场用 >35% | warn 并列出（cn 2010-01 至 2023-10 超 35% 的有 114 行） |
| adj_jump | 复权因子 `close_adj/close` 单日下降 >1% | warn 并列出 |
| suspension | 按交易日历逐股缺口 >20 个交易日 | warn；持仓跨缺口的回测 fail |
| survivorship | MANIFEST 等级不是 A / C，或证券表无退市记录 | fail，须在预注册里显式豁免 |
| return_basis | 清单声明 `price` / `total`；策略与基准口径不同，或信号用不复权价算收益 | fail |
| timezone | 行情为交易所当地无时区日期且清单写 `tz`；跨市场连接的 `known_at` 必须带时区 | fail |
| last_bar | 末行日期 = 抓取日且抓取时刻早于收盘 + 30 分钟 | fail |
| backfill | 与上一快照比，历史行数值改变或消失 | 有即 warn 并出明细，>0.1% 行 fail |
| revised_after | 公告表 `update_time > ann_date` 占比 | warn，报数 |
| stale | 某列连续 20 个交易日全市场不变或全空 | warn |

不把偏度、峰度、四分位距异常值设为门槛（见 D-Tale 表）。体检只报告，**不自动改数**；更正沿用现有 `PRICE_CORRECTIONS` 一类的显式覆盖（记忆条目所述，本次未读该代码）。

### 锁箱怎样继续由 factorlab 把关

1. labkit 不实现任何截断，只转调 `factorlab.data.load_market`；不暴露 `raw` 参数。
2. `freeze` / `ref_market` 只存引用，不把行情复制进研究目录；要冻结子集时，输入必须来自 `load_prices`，`max(date) < lockbox_start` 否则拒写。
3. 加一条静态测试：**新增**研究脚本里出现 `read_parquet` 且路径含 `factor-data` 或 `market_dir`，或出现 `raw=True`，测试失败；存量脚本进白名单不改。
4. 建议给 `store.read_prices` 加 pyarrow `filters`（`date < 锁箱起点`、`code in ...`），让锁箱行根本不进内存；现在是整文件读入后再切（`store.py:118-126`）。属 factorlab 改动，须由 manager 排期并跑它的护栏测试。
5. 说明边界：这是约定加测试，不是权限隔离；任何脚本仍能直接打开 parquet。

### 最小可用版本与不做的部分

最小版（建议顺序）：① `freeze / open_ref / ref_market / lock / verify`；② `next_session + asof_join`，带「故意前视被拦」的测试；③ `check` 先做 key_dup、px_positive、ohlc、missing、ret_extreme、survivorship、backfill 七项；④ `load_prices` 与静态测试；⑤ `read_prices` 下推。

明确不做：引入 ArcticDB / Flint / Spark / D-Tale / 分布式存储；自建数据库或数据服务；双时间轴通用引擎（只在事件表存 `known_at`）；自动清洗或补值；把 `prices.parquet` 改成一股一文件；改旧研究的读数代码。分区与否按下节：**现在不分区**（推断：单文件加下推已够快，改布局要动 MANIFEST 哈希和所有直读脚本）。

## 3. 实测

环境：macOS 26.4.1，arm64，10 核 24 GB；pandas 2.3.3。导出用 `research-py/.venv`（pyarrow 26.0.1），其余用临时环境（arcticdb 7.4.0、duckdb 2.0.1、pyarrow 27.0.0，均 PyPI 正式包）。数据：经 `factorlab.store.read_prices("cn", start="2010-01-01", end="2023-10-31")` 导出的 10,523,005 行 × 28 列、5,466 只（不含锁箱）。单股 = 600000（3,311 行），一年 = 2019（884,867 行），两列 = 日期、代码加 `close_adj`、`amount`。

**缓存与噪声**：先跑 1 次预热，再跑 3 次取中位数，即热缓存；冷缓存没测。测试期间机器很忙（其他会话在跑），1 分钟负载约 28 至 61、个别到 269，交换区用了 21 至 22 GB，**绝对秒数偏大、抖动大，只看数量级**。

| 秒（中位数） | 全读 | 单股 | 一年 | 两列 | 磁盘 MB |
|---|---|---|---|---|---|
| 现有入口 `store.read_prices`（现有 847 MB 文件，读后截断） | 31.9（首轮 58.7） | 38.5（40.4） | 17.7（23.0） | 17.9（14.4） | 847（含 2005 起全期） |
| parquet 单文件（现有布局，同范围副本）+ pyarrow 下推 | 2.06 | 0.049 | 0.40 | 0.61 | 545 |
| parquet 按年分区 | 1.66 | 0.25 | 0.11 | 0.60 | 561 |
| DuckDB 读单文件 → pandas | 12.9 | 0.023 | 1.43 | 1.56 | 同 545 |
| DuckDB 读分区 → pandas | 12.3 | 0.069 | 0.48 | 0.69 | 同 561 |
| ArcticDB LMDB，单 symbol（日期索引） | 0.27 | 0.17 | 0.037 | 0.09 | 813 |
| ArcticDB LMDB，一股一 symbol | 29.5 | 0.059 | 26.4 | 7.6 | 789 |

写入：按年分区 16 秒，ArcticDB 单 symbol 2.5 秒，一股一 symbol 150 秒。

读法说明：
- ArcticDB 单 symbol 最快；本次核过它读回的 `code / date / close_adj / amount` 与 parquet 逐位一致。它写入前把 `string / boolean` 转成了 numpy 类型，读出也少了这层转换，对它略有利。
- 现有入口慢的主因不是 parquet：同样布局直接读只要 0.05 至 2 秒。入口要读 16M 行全文件、再做日期和锁箱两次布尔切片，且没有代码下推（`store.py:118-127`）；首轮和复测相差近一倍，和内存换页有关（推断）。给它加下推是收益最大、改动最小的一步。
- DuckDB 的全读耗时在转 pandas 上（推断，未拆分）。

命令（临时脚本在会话临时目录，不进仓库；临时库与环境测完已删）：

```bash
uv venv -p 3.12 $TMPDIR/bvenv && VIRTUAL_ENV=$TMPDIR/bvenv uv pip install arcticdb duckdb pyarrow pandas dtale
cd research-py && PYTHONPATH=. .venv/bin/python bench.py export $TMPDIR/bd   # store.read_prices 导出并测现有入口
$TMPDIR/bvenv/bin/python bench.py run $TMPDIR/bd                             # 建四种格式并计时
```

核心调用：`pd.read_parquet(p, filters=[("code","==","600000")])`；`duckdb.execute("select * from 'p' where code='600000'").df()`；`lib.write("daily", df.set_index("date"))`，`lib.read("daily", date_range=..., columns=..., query_builder=q)`；一股一 symbol 用 `write_batch / read_batch`。

## 4. 现有研究里核实过的读数 / 对齐风险

抽看的近期研究：`short-term-{etf-pay, repo-limit, dividend-fifo, fund-return, reit-supply, dividend-frequency, dividend-clock, cb-strike, auction-us, etf}-2026-12-29`（部分只看了读数与哈希相关行）。做得好的：多数结果带输入哈希（如 `short-term-etf-pay-2026-12-29/study396.py:173`），`dividend-fifo` 读数前校验冻结文件哈希（`audit393.py:28-34`）。

1. **锁箱靠每个脚本自己记得。** `docs/research` 下 138 个 `.py` 同时出现 `read_parquet` 和 `prices.parquet`，绕开 `store` 的默认截断，改用各自的日期条件，如 `short-term-ex-cash-2026-12-27/cash294.py:66-80`、`short-term-cb-strike-2026-12-29/prices384.py:22-35`、`short-term-dividend-fifo-2026-12-29/freeze393.py:17-27`。粗扫没发现完全不设限的，但没有逐个人工核过。
2. **行情输入没记版本。** 上述 138 个里只有 2 个提到 `MANIFEST / read_manifest / snapshot_hash`（文本搜索）。`freeze393.py:24-27,62-64` 从会原地覆盖的 `prices.parquet` 抽子集，只哈希了抽出的结果，没记源文件哈希；数据更新后重抽若不同，无法判断是源变了还是代码变了。
3. **原始网页只留哈希、不留内容。** `short-term-etf-pay-2026-12-29/capture396.py:42-45` 抓发行人页面，记 `sha256` 后丢弃原文；页面一改，哈希无法复核，只能比现金分红金额。
4. **公告 PDF 只在未跟踪缓存里。** `short-term-reit-supply-2026-12-29/collect397.py:19-23,43-52` 把 PDF 和抽出文本放 `.working/`（本次看时约 88 MB，未被 `git check-ignore` 忽略，也不是冻结产物），入库的 `sources.json.gz` 只有标识和哈希。清掉缓存或源站撤文后无法复读。
5. **供应商事后修订。** `short-term-fund-return-2026-12-29/source387.py:29` 把 `update_time > ann_date` 记为 `revised`；清洗后 120,625 行里 22,765 行（19%）如此（同目录 `source.json`）。研究用的是现在的版本，不是公告当日版本；`RESULTS.md:76` 已如实披露。属数据源限制，需要靠逐次快照积累。
6. **长期停牌按停牌前价格卖出。** `research-py/factorlab/events.py:151-161`：到期卖不出时最多顺延 20 天，之后不再检查能否成交；开盘价缺失就取持有段最后一个收盘价并记 `delisted=True`。停牌超过 20 个交易日但没退市的股票会按停牌前价成交，复牌补跌被漏掉；一字跌停超过 20 天则按跌停开盘价成交。影响多大没有测。
7. **北交所复权缺段。** 新浪对 920 代码的因子从切换代码日才开始，之前的分红未复权（`docs/research/factorlab/DATA-CN-HK.md:156`）。用 `close_adj` 算北交所长窗口收益会偏低。
8. **现有入口又慢又不下推**（见第 3 节，`store.py:118-127`）。后果是研究脚本倾向于直接读 parquet，反过来加重第 1 条（推断）。
