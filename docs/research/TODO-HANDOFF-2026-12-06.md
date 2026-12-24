# 交接待办（2026-12-06，换电脑前写）

## 1. 本轮已完成并上线

- 前沿文献与开源项目复查轮 L-130–L-137（8 个策略族、65 项研究逐项检索），全部接入「研究中」；没有改法达到「通过」。超出 2026-12 规则 7 名额的候选统一按探索。
- 前推记录 L-138（湍流减半放管理期货，美股月度）、L-139（转债模型价 + 双低，月度名单 + 逐日记账）、L-140（沪深 300 ERP + RSRS，逐日）已上线，GitHub Actions 自动记账。
  - **2026-12-31 后要看一次 L-139 的第一次 Actions 日志**（东财 push2his 交易日历接口本机连不上，Actions 上 L-093 一直能用）。
- L-137：C1 按修正后的转股价重算（CLARIFY-3，仍不通过）；C2 补大商所探索（CLARIFY-4，新浪 2019-07 起，门槛读数全过但不能采用，等级不变）。正式重测要等大商所官网年度历史行情（国内网络手动下载，2010 年起含结算价）。
- **港股锁箱 2026Q4-hk 已解封并确认（L-045）**：hk_vqs52 等权超额 +0.641%/月（门槛 0.268%），NW t 2.05、单边 p 0.020 → 通过（等级 B，只进研究中）。LEDGER 已写；页面还没更新（见 3.4）。

> 2026-12-24 更新：第 2 节和第 3 节 1、2、4 已做完，结果见 `factorlab-confirm-2026Q4/RESULTS-cn.md`；第 3 节 3（前推第一行）等 2027 年 1 月初。

## 2. A 股锁箱 2026Q4-cn 确认（L-038 + L-043，已完成）

**必须在原机器（家里这台）或它打的数据包上做**：PREREG 冻结了 `factor-data/cn/fin_pit.parquet`、`shares_pit.parquet` 的 sha256，别的电脑重新下载的数据字节不同，`datapack status` 会报 MISMATCH，那时**不能解封**。

### 2.1 现状（2026-12-06 14:30 左右）

- 已核对：`datapack status` 全部 OK；`forward status --market cn` 哈希 OK；预注册后引擎只改过 e5615ba96（加 rebalance 参数，默认按月路径与冻结配置哈希不变，386 个 factorlab 测试通过）。
- 正在跑（家里电脑上，后台）：`cn_update --until 2026-12-01 --resume --rps 2`，进度约 2900 / 5586；另一个只预热缓存的进程 `cn_warm_cache.py`（6 线程，从名单末尾往前）。两者都只写下载缓存 `factor-data/cn/raw/kline/update/checkpoints/2026-12-01/`，`prices.parquet` 只在 cn_update 跑完时一次性写回。
- 电脑睡眠或关机会中断，**缓存保留**，回来用同一条命令加 `--resume` 接着跑即可。

### 2.2 回到家里这台电脑后（推荐）

```bash
cd research-py
# 若 cn_update 被中断：先开预热，再开主进程（两个终端）
PYTHONPATH=$(pwd) uv run python ../docs/research/factorlab-confirm-2026Q4/cn_warm_cache.py
uv run python -m factorlab.sources.cn_update --until 2026-12-01 --resume --rps 2
# 完成后
uv run python -m factorlab.datapack status        # fin_pit / shares_pit 仍 OK，价格覆盖到 2026-12-01
uv run python -m factorlab.forward status --market cn
```

然后按 `docs/research/factorlab-confirm-2026Q4/RUNBOOK.md` 第 4–7 步：

```bash
uv run python -m factorlab.cli unseal --market cn --batch 2026Q4-cn --prereg 001087bd --prereg 24ce2039 \
  --candidate cn_sue --candidate cn_sur --candidate turnover_vol_20d --candidate cn_multi4 --execution open
for f in cn_sue cn_sur turnover_vol_20d cn_multi4; do
  uv run python -m factorlab.cli eval --market cn --factor $f --mode confirm --batch 2026Q4-cn \
    --json ../docs/research/factorlab-confirm-2026Q4/confirm-$f.json
done
uv run python -m factorlab.forward holm --market cn --batch 2026Q4-cn --json ../docs/research/factorlab-confirm-2026Q4/holm.json
```

判定：K1 cn_sue、K2 cn_sur 用 `tmu_cap`，K3 turnover_vol_20d、K4 cn_multi4 用 `tmu_ew`（Holm 时 K3 / K4 用等权 NW t 转单边 p，手动覆盖，见 RUNBOOK 第 6 步）。门槛 ½·m*：K1 0.00137、K2 0.00153、K3 0.00226、K4 0.00305。K1–K3 批内 3 个做 Holm，K4 按 4 个做 Holm。三档：均值 ≥ 门槛且 Holm p < 0.05 → 通过；均值 ≥ 门槛不显著 → 方向一致、证据不足；否则不通过。

### 2.3 如果要在公司电脑上做

在家里这台先打包（cn_update 跑完以后打，否则到公司还要再补约 2 小时行情）：

```bash
cd research-py && uv run python -m factorlab.datapack pack --out /path/factor-data-2026-12-06.tar
```

公司电脑：`uv run python -m factorlab.datapack unpack /path/factor-data-2026-12-06.tar --force`，再 `datapack status` 必须全部 OK，然后同 2.2。包约 10 GB（cn 8.6 GB + hk 3.2 GB，不含 raw 缓存）。

## 3. A 股解封之后接着做

1. **L-047 留出期只读一次**：`cd research-py && uv run python ../docs/research/liquidity-defense-2026-11-28/holdout.py` → `holdout.json`（脚本已在解封前提交 538eb5863，会断言 2026Q4-cn 已解封）。只报告，不改判定；写进 LEDGER L-047 行与卡片。
2. **LEDGER**：L-038、L-043 结论列写三档结果与关键数字（均值、NW t、Holm p）。
3. **前推**：2026-12 月末之后（2027-01 初）跑 `forward run --market cn` 与 `--market hk`（港股要先 `hk fetch --refresh --source tencent` + `hk build`，不重建 fin_pit）。
4. **页面**：`uv run python -m factorlab.export_site`（更新 `public/data/factorlab.json`，不要把锁箱期收益序列放到网站）；通过的 A 股因子按「通过检验」页规则放 `/invest/verified`（写「为什么不进综合策略」）；港股 L-045 是等级 B，只进研究中。siteUpdates 加一条。
5. 推送前跑 CI 全套（`npm test -- run`、`npm run typecheck`、`npm run lint`、`npm run test:scripts`、`npm run test:valuation-server`、`npm run build:pages`），推送后 `gh workflow run deploy-branch.yml -f force=true` 发布，`git ls-remote origin main deploy` 两个 SHA 相同即同步。

## 4. 之后的研究方向（2027Q1 名额重置后）

- L-044 美国 R9 文献因子锁箱确认（2027-01 预注册、解封 us_kf 2027Q1）。
- 大商所官网年度历史行情到手后，L-137 C2 正式重测。
- 前沿复查轮里值得继续的线索（只能前推）：湍流 + 管理期货（已建 L-138）、转债模型价 + 双低（L-139）、ERP + RSRS（L-140）。
