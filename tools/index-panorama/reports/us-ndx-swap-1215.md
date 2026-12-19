# 指数全景 纳斯达克综指换成纳斯达克100（2026-12-15）

## 1. 起因与范围

用户要求：「纳斯达克综指可以改成纳斯达克100，美股的指数品种按投资数据网来设置」，确认选「综指换成纳斯达克100」（美股 3 只：标普500、纳斯达克100、道琼斯工业）。指数总数仍为 111。

换的理由（2026-12-15 核实）：
- 综指（IXIC.US）在本项目没有任何估值：蛋卷估值表与 WSJ peyields 都只有纳斯达克100，没有综指；
- 两所 ETF 清单里没有跟踪综指的产品，「纳指ETF」登记的基准都是 NDX；
- 纳斯达克100 腾讯 `us.NDX` 日K自 2000-01-03 起，蛋卷有 NDX 的 PB/ROE 周频历史。

## 2. 逐项来源（数据包 asOf 2026-12-14）

| 字段 | 来源 | 覆盖 |
|---|---|---|
| 点位 | 腾讯证券 `us.NDX` 日K（无本地缓存） | store 2004-01-08 起，数据包按 SINCE 2005-01-03~2026-12-14（5512） |
| PE / 股息率 | WSJ peyields `RIXF`（NASDAQ 100 Index），trailing 12 个月 as-reported | 已有 raw 5 期（2026-11-13~12-11，周频快照），逐次累积；最新 PE 27.65、股息率 0.72% |
| PB / ROE | 蛋卷 `index_eva/{pb,roe}_history/NDX` | 514 期周频（2016-12-14~2026-12-14），最新 PB 7.60、ROE 31.1% |
| 成分数 | Nasdaq 官方 `Index/Overview/NDX` Quick Facts | 101（2026-12-14） |
| EPS | 原站名册无 NDX.GI | 保持缺失，不替代 |

与标普500 同一配法：`domestic.py` 的 OVERSEAS_PLAN 只让蛋卷补 PB/ROE，不碰 WSJ 的官方 PE/DY。

## 3. 代码改动

- `fetch_data.py`：IXIC.US 条目原位换成 NDX.US（tsym `us.NDX`，cache 无，floor 1985-01-31 基日）。
- `providers/domestic.py`：OVERSEAS_DJ_SYM 加 `NDX.US → NDX`；OVERSEAS_PLAN `NDX.US: {pb, roe}`；删 IXIC 的缺失说明。
- `providers/supplemental.py`：WSJ_MAP `NDX.US → RIXF`；NASDAQ_MAP `NDX.US → NDX`。
- `providers/original_eps.py`、`original_eps_capture.js`：删 IXIC 映射（原站该指数 eps 全空，旧 raw 无非空 EPS，夜间抓取门禁不会报“旧 raw 有 EPS 本次缺失”）。
- `etf_catalog.py`：`_t("NDX.US", "纳斯达克100", csi=False)`；删 IXIC 的 RELATED/NOTES。
- `home.js`：首页「风格与跨境」IXIC.US → NDX.US。
- 测试：`test_supplemental.py`（NDX 取 RIXF、成分数 101，Nasdaq 页面假数据按实测结构）、`test_domestic.py`（NDX 计划 pb/roe、dj_sym=NDX）。

## 4. 采集过程（隔离）

1. 生产目录整份复制到 scratch staging；`fetch_data.py --only NDX.US --no-csi --providers ""` 取点位，删 `price_IXIC_US.csv`。
2. domestic 只对 NDX.US 调 `domestic.collect`；supplemental 只联网取 Nasdaq Overview/NDX（`supplemental_raw/nasdaq/NDX_2026-12-14.json`），WSJ 用已有 raw，离线解析出 NDX 条目。
3. 三份 provider JSON（domestic/supplemental/original_eps）在 IXIC.US 原位置换成 NDX.US，其余条目与生产逐键相同（110/110、110/110、102/102），顶层字段不变。
4. `fetch_data.py --enrich-only`：与生产包比，107 只逐键相同；3 只（000001/399001/000016）仅 eps 裁剪说明里的日期文字由 12-14 变 12-15（生成日），数据不变；IXIC 消失、NDX 新增。
5. 门禁：bundle_gate 只有预期的「指数减少：['IXIC.US']」，0 修订；三份 provider_gate 均 ok；manager_audit passed（111 只）。
6. `index-panorama-sync.mjs publish --allow-regression`（被拦的只有 IXIC 消失这一条）；数据包 21.3 MB。
7. ETF 目录全量重建（71 只）：NDX.US 直接跟踪 12 只（513100、513110、513300、513390、513870、159501、159513、159632、159659、159660、159696、159941）；中证A500 多 1 只新上市的 560430，其余不变。
8. 网格详情页 ETF→指数对照 `src/data/etfIndexLinks.json` 重新生成（`node scripts/etf-index-links.mjs`）：576 → 707 条，新增纳斯达克100 12 只与 12-14 新增 8 只宽基的 ETF，无删除。
9. 测试（CI 方式还原数据包后）：Python 219 OK（skipped=1）、node 182/182、同步与对照脚本 20/20。

## 5. 已知限制

- 纳斯达克100 的 PE/股息率只有 WSJ 单期快照（与标普500、道琼斯相同），榜单 PE 分位显示「历史样本不足」，要靠逐日累积；PB 分位有 10 年周频。
- 线上数据包已无 IXIC；浏览器里收藏过纳斯达克综指的，侧栏按代码找不到该指数，会自动略过（不报错），需要的话重新收藏纳斯达克100。
