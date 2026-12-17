# 指数比较、ETF关系与数据质量说明

入口仍为 `/monitor?tab=valuation`。本次基于现有 React 模块实现，不引入朋友独立HTML应用或数据包。

## 可以做什么

- 搜索、收藏已有指数，勾选2–4只，按共同月份比较归一化价格；按1/3/5/10年或全部区间查看。
- 表格列出月线起止标签和每只最新行情日。部分Yahoo序列以月初timestamp作月份标签，不能视为标签当天成交价；腾讯可能以末交易日标签。缺失月份按真实日历定位，不插值。
- 展开指数，可看到价格、PE、成分估值各自日期、频率/样本范围、来源与缺失解释；参考PE明确标TTM或Forward。
- 官方材料核验的少量ETF可以预填复盘或网格工具，打开链接不创建交易或覆盖笔记。直接跟踪和相关主题使用不同关系；未知不能解释为市场无产品。

价格比较不含分红，也未把不同币种换算成统一投资回报。PE分位不输出交易指令。长期PE位置至少24个真实月份，周频或更密序列先取每月最后一个真实观测，缺月不插值；插值仅可辅助画图，不能增加真实样本。价格十年分位要求以最新行情月份为终点之前120个完整月，缺月或未完成月不凑足门槛。

## 新增行业及缺数行为

`server/indexes.mjs` 为同一月线更新管线新增全指医药卫生000991、中证银行399986、证券公司399975、主要消费000932。只采真实指数，尚未取得的显示“待采集”，可先查看已核验ETF关系；没有PE就留缺失，不拿ETF净值或近似行业代替。

本次环境直接HTTP接口不可达，未生成这些行业历史，也未覆盖既有 `public/data/index-history.json`。有网络的维护环境运行：

```sh
node scripts/index-snapshot.mjs
```

现有每周六 `.github/workflows/macro-snapshot.yml` 已调用该脚本，所以以后自动纳入。脚本更新时先验证结构、真实日期/截止日、价格有序有限、旧历史不缩水且中间观测未被静默改写，再原子写入；失败保留旧文件。人工换来源或改历史仍走明确导入流程，允许有意识修订，但同样必须通过结构与日期门禁，不自动混拼。

## 官方关系目录维护

- 一手证据事实登记：`data-raw/index-catalog/etf-evidence.json`。
- 站内身份注册：`src/features/index-catalog/registry.json`，同时供TS和Node校验 key→代码/编制机构。
- 生成：`node scripts/index-etf-catalog.mjs` → `public/data/index-etf-catalog.json`。
- 目录按代表产品收录，非全市场挂牌状态扫描或产品推荐。生成器只做身份/结构/官方域/日期检查，不会把执行日期改成新核验日期。重新核验需人工阅读原始资料、修改事实登记中的核验日与实际披露日。

| 指数 | ETF | 一手证据 | 内容资料日期 |
|---|---|---|---|
| 沪深300 000300 | 510300 | [上交所基金概况：相关指数](https://www.sse.com.cn/assortment/fund/list/etfinfo/basic/index.shtml?FUNDID=510300) | 2026-11-13（PCF公告） |
| 中证500 000905 | 510500 | [上交所产品资料概要](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-02-25/510500_20260225_QHSZ.pdf) | 2026-02-25 |
| 创业板 399006 | 159915 | [深交所产品资料概要](https://disc.static.szse.cn/download/disc/disk03/finalpage/2026-08-11/52fd60bf-a827-4ebb-a46e-c7249227855e.PDF) | 2026-08-11 |
| 全指医药卫生 000991 | 159938 | [广发PCF：基金代码与标的指数代码](https://www.gffunds.com.cn/proxy/pcflist/159938?_time=20261023) | 2026-10-29（内容最新公告，非URL_time） |
| 中证银行 399986 | 512800 | [上交所披露基金材料](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2025-07-05/512800_20250705_C0UK.pdf) | 2025-07-05 |
| 证券公司 399975 | 512880 | [上交所产品资料概要](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-03-19/512880_20260319_0VC8.pdf) | 2026-03-19 |
| 主要消费 000932 | 159928 | [汇添富基金概况：基准指数代码](https://www.99fund.com/main/products/pofund/159928/fundgk.shtml) | 2026-09-30（页面内容日期） |

首批 7 只的核验日为 2026-11-16。动态页面部分字段由web搜索缓存阅读，不能据此宣称官网实时接口可用。指数代码亦由中证官方factsheet、深交所/基金公司材料交叉核对，未从产品名字模糊推断。例如512010跟踪沪深300医药卫生，不能放入000991直接关系。

2026-12-17 增补的产品见下表。上证综指使用 000001，未合并跟踪上证综合全收益指数的产品。每只基金在同一时点只允许有一个直接跟踪标的。

| 指数 | ETF | 一手证据 | 资料披露日 |
|---|---|---|---|
| 上证综合指数 000001 | 510210 上证指数ETF富国 | [上交所 · 基金产品资料概要](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-11-12/510210_20261112_0HB5.pdf) | 2026-11-12 |
| 上证综合指数 000001 | 510760 上证指数ETF国泰 | [上交所 · 基金产品资料概要](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-01-30/510760_20260130_R8GC.pdf) | 2026-01-30 |
| 沪深300指数 000300 | 510310 沪深300ETF易方达 | [上交所 · 基金产品资料概要](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-05-19/510310_20260519_8PKW.pdf) | 2026-05-19 |
| 沪深300指数 000300 | 510330 沪深300ETF华夏 | [上交所 · 基金产品资料概要](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-05-29/510330_20260529_EGHO.pdf) | 2026-05-29 |
| 中证500指数 000905 | 510510 中证500ETF广发 | [上交所 · 基金产品资料概要](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-01-06/510510_20260106_H0MU.pdf) | 2026-01-06 |
| 中证500指数 000905 | 510580 中证500ETF易方达 | [上交所 · 基金产品资料概要](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-11-18/510580_20261118_GPZ7.pdf) | 2026-11-18 |
| 创业板指数 399006 | 159952 创业板ETF广发 | [广发基金 · 基金产品资料概要](https://www.gffunds.com.cn/jjgg/flwj/202606/P020260605331888632091.pdf) | 2026-06-05 |
| 创业板指数 399006 | 159977 创业板ETF天弘 | [深交所 · 2025 年年度报告](https://disc.static.szse.cn/download/disc/disk03/finalpage/2026-03-31/dd853fc0-6230-40bf-be8d-062167325238.PDF) | 2026-03-31 |
| 中证全指证券公司指数 399975 | 512000 券商ETF华宝 | [上交所 · 基金产品资料概要](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-03-25/512000_20260325_2Z02.pdf) | 2026-03-25 |
| 中证全指证券公司指数 399975 | 512900 证券ETF南方 | [上交所 · 2026 年第 3 季度报告](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-10-27/512900_20261027_KS40.pdf) | 2026-10-27 |
| 中证银行指数 399986 | 512700 银行ETF南方 | [上交所 · 基金产品资料概要](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-06-25/512700_20260625_3O6H.pdf) | 2026-06-25 |
| 中证银行指数 399986 | 515020 银行ETF华夏 | [上交所 · 基金产品资料概要](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-01-12/515020_20260112_V1PV.pdf) | 2026-01-12 |
| 中证主要消费指数 000932 | 512600 消费ETF嘉实 | [上交所 · 2026 年中期报告](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-08-31/512600_20260831_06WI.pdf) | 2026-08-31 |

前端目录加载失败或格式不合法显示错误且可重试；空行、伪造indexKey/指数代码、非官方域、重复条目、虚构日期拒收，不静默降为“没有ETF”。
