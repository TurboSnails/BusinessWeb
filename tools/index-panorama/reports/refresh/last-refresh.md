# 指数全景刷新报告

- 结果：**部分成功：验证通过并已发布，但有来源沿用旧缓存或未联网（见下表），不代表全部最新**（退出码 10）
- 模式：online；开始 2026-12-18T17:53:16Z（北京 2026-12-19T01:53:16+08:00），结束 2026-12-18T18:05:09Z
- 数据包 asOf：2026-12-18（上一版 2026-12-17）。**生成时间不等于数据时间**，各字段日期见下表
- 已发布：是；备份：data/refresh-backups/20261218T175316Z；失败现场：data/refresh-work/20261218T175316Z

## 各步骤

| 步骤 | 状态 | 说明 | 秒 |
|---|---|---|---|
| 行情/中证 fetch_data | 成功 | 腾讯和申万行情在线刷新；中证仅刷新生产已有中证 store 的指数；丢弃生产中不存在的新中证 store ['data/store/indicator_930606_CSI.csv', 'data/store/indicator_930651_CSI.csv', 'data/store/indicator_930653_CSI.csv', 'data/store/indicator_930697_CSI.csv', 'data/store/indicator_930713_CSI.csv', 'data/store/indicator_930743_CSI.csv', 'data/store/indicator_931066_CSI.csv', 'data/store/indicator_931079_CSI.csv', 'data/store/indicator_931151_CSI.csv', 'data/store/indicator_931152_CSI.csv', 'data/store/indicator_931160_CSI.csv', 'data/store/indicator_931719_CSI.csv', 'data/store/indicator_931775_CSI.csv', 'data/store/indicator_932000_CSI.csv', 'data/store/indicator_990001_CSI.csv', 'data/store/indicator_H30184_CSI.csv', 'data/store/indicator_H30199_CSI.csv', 'data/store/indicator_H30202_CSI.csv', 'data/store/indicator_H30269_CSI.csv', 'data/store/indicator_H30590_CSI.csv']（保持既有选源） | 192.9 |
| provider domestic | 失败→沿用旧缓存 | 新结果不合格，staging 已恢复为生产旧缓存 | 325.3 |
| provider supplemental | 部分成功 | 修订 0 个旧观测值；新字段 0；20 个请求错误（这些接口沿用上一份有效 raw） | 65.9 |
| 原站 EPS | 失败→沿用旧缓存 | 抓取失败，保留旧 raw：Error: Page.evaluate: Error: index panel unavailable
    at https://lishenqi.vip/:25979:21
    at async eval (eval at evaluate (:291:30), <anonymous>:9:13)
    at async <anonymous>:317:30 | 4.3 |
| provider constituent_fin | 成功 | 修订 0 个旧观测值；新字段 0；0 个请求错误（这些接口沿用上一份有效 raw） | 21.0 |
| 最终数据包 enrich-only | 成功 | 四个 provider 缓存统一生成 | 9.4 |
| 数据包门禁 | 成功 | 结构/观测/末日/选源/EPS 一一对应通过；manager_audit 通过；修订 13 个旧值 | 93.5 |
| 发布 | 成功 | 原子替换 236 个文件；备份 data/refresh-backups/20261218T175316Z | 0.3 |

## 问题明细（前 40 条）

- provider domestic: 000001.SH.pb: 区间内丢失 8 个旧观测（如 ['2026-11-19', '2026-11-20', '2026-11-23']）
- provider domestic: 399001.SZ.dy: 区间内丢失 8 个旧观测（如 ['2026-11-19', '2026-11-20', '2026-11-23']）
- provider domestic: 399006.SZ.dy: 区间内丢失 8 个旧观测（如 ['2026-11-19', '2026-11-20', '2026-11-23']）
- provider domestic: 399303.SZ.pe: 区间内丢失 7 个旧观测（如 ['2026-11-19', '2026-11-23', '2026-11-24']）
- provider domestic: 399303.SZ.pb: 区间内丢失 7 个旧观测（如 ['2026-11-19', '2026-11-23', '2026-11-24']）
- provider domestic: HSTECH.HK.dy: 区间内丢失 8 个旧观测（如 ['2026-11-19', '2026-11-20', '2026-11-23']）

## 各指数字段真实最新日期（样本数·来源）

| 代码 | 名称 | 价格 | PE | PB | 股息率 | EPS | ROE |
|---|---|---|---|---|---|---|---|
| 000001.SH | 上证指数 | 2026-12-18（5334·cache+tencent） | 2026-12-04（3683·domestic） | 2026-12-04（14·domestic） | 2026-12-04（37·domestic） | 2026-12-15（1067·original_eps） | — |
| 399001.SZ | 深证成指 | 2026-12-18（5334·tencent） | 2026-12-04（516·domestic） | 2026-12-04（516·domestic） | 2026-12-04（13·domestic） | 2026-12-15（1067·original_eps） | 2026-12-04（367·domestic） |
| 399006.SZ | 创业板指 | 2026-12-18（4020·cache+tencent） | 2026-12-04（516·domestic） | 2026-12-04（516·domestic） | 2026-12-04（13·domestic） | 2026-12-15（804·original_eps） | 2026-12-04（367·domestic） |
| 000688.SH | 科创50 | 2026-12-18（1688·cache+tencent） | 2026-12-04（1558·domestic） | 2026-12-04（358·domestic） | 2026-12-04（37·domestic） | 2026-12-15（311·original_eps） | 2026-12-04（358·domestic） |
| 000016.SH | 上证50 | 2026-12-18（5334·cache+tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-15（1067·original_eps） | 2026-12-04（368·domestic） |
| 000300.SH | 沪深300 | 2026-12-18（5334·cache+tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-15（1054·original_eps） | 2026-12-04（365·domestic） |
| 000905.SH | 中证500 | 2026-12-18（5334·cache+tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-15（969·original_eps） | 2026-12-04（367·domestic） |
| 000852.SH | 中证1000 | 2026-12-18（5334·cache+tencent） | 2026-12-04（3505·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-15（592·original_eps） | 2026-12-04（367·domestic） |
| 000903.SH | 中证A100 | 2026-12-18（5334·cache+tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-15（1000·original_eps） | 2026-12-04（368·domestic） |
| 000906.SH | 中证800 | 2026-12-18（5334·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | 2026-12-15（969·original_eps） | — |
| 000985.SH | 中证全指 | 2026-12-18（5334·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | — | — |
| 399303.SZ | 国证2000 | 2026-12-18（3095·tencent） | 2026-12-03（11·domestic） | 2026-12-03（11·domestic） | — | — | — |
| 932000.CSI | 中证2000 | 2026-12-18（3153·csi） | 2026-12-18（854·csi） | — | 2026-12-04（37·domestic） | — | — |
| 000010.SH | 上证180 | 2026-12-18（5334·tencent） | 2026-12-18（3695·csi） | — | 2026-12-18（30·csi_indicator） | — | — |
| 000009.SH | 上证380 | 2026-12-18（3902·tencent） | 2026-12-18（3694·csi） | — | 2026-12-18（30·csi_indicator） | — | — |
| 399004.SZ | 深证100R | 2026-12-18（5334·tencent） | — | — | — | — | — |
| 399005.SZ | 中小100 | 2026-12-18（4958·tencent） | — | — | — | — | — |
| 399106.SZ | 深证综指 | 2026-12-18（5334·tencent） | — | — | — | — | — |
| 399330.SZ | 深证100 | 2026-12-18（5078·tencent） | — | — | — | — | — |
| 000002.SH | 上证A指 | 2026-12-18（5334·tencent） | 2026-12-18（3693·csi） | — | 2026-12-18（30·csi_indicator） | — | — |
| 000003.SH | 上证B指 | 2026-12-18（5334·tencent） | 2026-12-18（3689·csi） | — | 2026-12-18（30·csi_indicator） | — | — |
| 399101.SZ | 中小综指 | 2026-12-18（5235·tencent） | — | — | — | — | — |
| 000922.CSI | 中证红利 | 2026-12-18（5334·tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-15（903·original_eps） | 2026-12-04（368·domestic） |
| 000932.SH | 中证消费 | 2026-12-18（4243·tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | — | 2026-12-04（367·domestic） |
| 399967.SZ | 中证军工 | 2026-12-18（2759·tencent） | 2026-12-04（3083·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-15（631·original_eps） | 2026-12-04（367·domestic） |
| 399975.SZ | 证券公司 | 2026-12-18（2759·tencent） | 2026-12-04（2809·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-15（653·original_eps） | 2026-12-04（367·domestic） |
| 399986.SZ | 中证银行 | 2026-12-18（2759·tencent） | 2026-12-04（2809·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-15（653·original_eps） | 2026-12-04（368·domestic） |
| 399971.SZ | 中证传媒 | 2026-12-18（2759·tencent） | 2026-12-04（2937·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | — | 2026-12-04（368·domestic） |
| 000827.SH | 中证环保 | 2026-12-18（3633·tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-15（691·original_eps） | 2026-12-04（367·domestic） |
| 000986.SH | 全指能源 | 2026-12-18（4119·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | — | — |
| 000987.SH | 全指材料 | 2026-12-18（4119·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | — | — |
| 000988.SH | 全指工业 | 2026-12-18（5334·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | — | — |
| 000989.SH | 全指可选 | 2026-12-18（4119·cache+tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | — | 2026-12-04（368·domestic） |
| 000990.SH | 全指消费 | 2026-12-18（5334·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | — | — |
| 000991.SH | 全指医药 | 2026-12-18（4119·cache+tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | — | 2026-12-04（367·domestic） |
| 000992.SH | 全指金融 | 2026-12-18（4119·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | — | — |
| 000993.SH | 全指信息 | 2026-12-18（4119·cache+tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | — | 2026-12-04（387·domestic） |
| 000994.SH | 全指通信 | 2026-12-18（5334·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | — | — |
| 000995.SH | 全指公用 | 2026-12-18（5334·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | — | — |
| H30184.CSI | 全指半导体 | 2026-12-18（5332·csi） | 2026-12-18（3277·csi） | — | 2026-12-04（35·domestic） | — | — |
| H30202.CSI | 全指软件 | 2026-12-18（5332·csi） | 2026-12-18（3277·csi） | — | 2026-12-04（35·domestic） | — | — |
| 931160.CSI | 全指通信设备 | 2026-12-18（1901·csi） | 2026-12-18（1900·csi） | — | 2026-12-04（35·domestic） | — | — |
| 931775.CSI | 全指房地产 | 2026-12-18（5334·csi） | 2026-12-18（1288·csi） | — | 2026-12-04（35·domestic） | — | — |
| 930697.CSI | 全指家电 | 2026-12-18（5334·csi） | 2026-12-18（2796·csi） | — | 2026-12-04（35·domestic） | — | — |
| H30199.CSI | 全指电力 | 2026-12-18（5332·csi） | 2026-12-18（3277·csi） | — | 2026-12-04（35·domestic） | — | — |
| 990001.CSI | 半导体芯片 | 2026-12-18（1654·csi） | 2026-12-18（1654·csi） | — | 2026-12-04（35·domestic） | — | — |
| 930651.CSI | 中证计算机 | 2026-12-18（5334·csi） | 2026-12-18（2817·csi） | — | 2026-12-04（35·domestic） | — | — |
| 930713.CSI | 人工智能 | 2026-12-18（3516·csi） | 2026-12-18（2777·csi） | — | 2026-12-04（35·domestic） | — | — |
| H30590.CSI | 机器人 | 2026-12-18（3877·csi） | 2026-12-18（2895·csi） | — | 2026-12-04（35·domestic） | — | — |
| 931079.CSI | 5G通信 | 2026-12-18（2664·csi） | 2026-12-18（1862·csi） | 2026-12-04（393·domestic） | 2026-12-04（35·domestic） | — | 2026-12-04（393·domestic） |
| 931151.CSI | 光伏产业 | 2026-12-18（3391·csi） | 2026-12-18（1865·csi） | — | 2026-12-04（35·domestic） | — | — |
| 399976.SZ | 新能源车 | 2026-12-18（2764·tencent） | 2026-12-18（2819·csi） | — | 2026-12-04（35·domestic） | — | — |
| 931719.CSI | 电池 | 2026-12-18（2908·csi） | 2026-12-18（1374·csi） | — | 2026-12-04（35·domestic） | — | 2026-09-30（24·constituent_fin） |
| 399989.SZ | 中证医疗 | 2026-12-18（2764·tencent） | 2026-12-18（2819·csi） | 2026-12-04（516·domestic） | 2026-12-04（35·domestic） | — | 2026-12-04（516·domestic） |
| 931152.CSI | 创新药 | 2026-12-18（2908·csi） | 2026-12-18（1865·csi） | — | 2026-12-04（35·domestic） | — | — |
| 930743.CSI | 生物科技 | 2026-12-18（3633·csi） | 2026-12-18（2760·csi） | — | 2026-12-04（35·domestic） | — | — |
| 399997.SZ | 中证白酒 | 2026-12-18（2798·tencent） | 2026-12-18（2798·csi） | 2026-12-04（516·domestic） | 2026-12-04（35·domestic） | — | 2026-12-04（368·domestic） |
| 930653.CSI | 食品饮料 | 2026-12-18（5334·csi） | 2026-12-18（2817·csi） | — | 2026-12-04（35·domestic） | — | — |
| 399998.SZ | 中证煤炭 | 2026-12-18（2798·tencent） | 2026-12-04（2788·domestic） | 2026-12-04（516·domestic） | 2026-12-04（35·domestic） | — | 2026-12-04（368·domestic） |
| 000819.SH | 有色金属 | 2026-12-18（5334·tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（35·domestic） | — | — |
| 930606.CSI | 中证钢铁 | 2026-12-18（4363·csi） | 2026-12-18（2864·csi） | — | 2026-12-04（35·domestic） | — | — |
| 000949.SH | 中证农业 | 2026-12-18（5334·tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（35·domestic） | — | — |
| 399973.SZ | 中证国防 | 2026-12-18（2759·tencent） | 2026-12-04（2937·domestic） | — | 2026-12-04（35·domestic） | — | — |
| 931066.CSI | 军工龙头 | 2026-12-18（3391·csi） | 2026-12-18（2165·csi） | — | 2026-12-04（35·domestic） | — | — |
| H30269.CSI | 红利低波 | 2026-12-18（5092·csi） | 2026-12-18（3171·csi） | 2026-12-04（516·domestic） | 2026-12-04（35·domestic） | — | 2026-12-04（368·domestic） |
| 399809.SZ | 保险主题 | 2026-12-18（2769·tencent） | 2026-12-04（2772·domestic） | — | 2026-12-04（35·domestic） | — | — |
| HSI.HK | 恒生指数 | 2026-12-18（5414·cache+tencent） | 2026-12-18（55·supplemental） | 2026-12-03（516·domestic） | 2026-12-18（55·supplemental） | — | 2026-12-03（367·domestic） |
| HSTECH.HK | 恒生科技 | 2026-12-18（1577·cache+tencent） | 2026-12-04（329·domestic） | 2026-12-04（329·domestic） | 2026-12-04（13·domestic） | — | 2026-12-04（329·domestic） |
| HSCEI.HK | 恒生国企 | 2026-12-18（5412·cache+tencent） | 2026-12-18（55·supplemental） | 2026-12-03（516·domestic） | 2026-12-18（55·supplemental） | — | 2026-12-03（368·domestic） |
| SPX.US | 标普500 | 2026-12-18（5529·cache+tencent） | 2026-12-11（5·supplemental） | 2026-12-03（516·domestic） | 2026-12-11（5·supplemental） | — | 2026-12-03（418·domestic） |
| IXIC.US | 纳斯达克综指 | 2026-12-18（5527·cache+tencent） | — | — | — | — | — |
| DJI.US | 道琼斯工业 | 2026-12-18（5530·cache+tencent） | 2026-12-17（20·supplemental） | — | 2026-12-17（20·supplemental） | — | — |
| 801010.SI | 农林牧渔 | 2026-12-18（5312·swsresearch） | 2026-12-18（5304·swsresearch） | 2026-12-18（5306·swsresearch） | 2026-12-18（5293·swsresearch） | — | — |
| 801030.SI | 基础化工 | 2026-12-18（5312·swsresearch） | 2026-12-18（5304·swsresearch） | 2026-12-18（5306·swsresearch） | 2026-12-18（5293·swsresearch） | — | — |
| 801040.SI | 钢铁 | 2026-12-18（5312·swsresearch） | 2026-12-18（5303·swsresearch） | 2026-12-18（5305·swsresearch） | 2026-12-18（5291·swsresearch） | — | — |
| 801050.SI | 有色金属 | 2026-12-18（5312·swsresearch） | 2026-12-18（5304·swsresearch） | 2026-12-18（5306·swsresearch） | 2026-12-18（5293·swsresearch） | — | — |
| 801080.SI | 电子 | 2026-12-18（5312·swsresearch） | 2026-12-18（5303·swsresearch） | 2026-12-18（5305·swsresearch） | 2026-12-18（5292·swsresearch） | — | — |
| 801110.SI | 家用电器 | 2026-12-18（5312·swsresearch） | 2026-12-18（5304·swsresearch） | 2026-12-18（5306·swsresearch） | 2026-12-18（5293·swsresearch） | — | — |
| 801120.SI | 食品饮料 | 2026-12-18（5312·swsresearch） | 2026-12-18（5304·swsresearch） | 2026-12-18（5306·swsresearch） | 2026-12-18（5293·swsresearch） | — | — |
| 801130.SI | 纺织服饰 | 2026-12-18（5312·swsresearch） | 2026-12-18（5304·swsresearch） | 2026-12-18（5306·swsresearch） | 2026-12-18（5293·swsresearch） | — | — |
| 801140.SI | 轻工制造 | 2026-12-18（5312·swsresearch） | 2026-12-18（5303·swsresearch） | 2026-12-18（5305·swsresearch） | 2026-12-18（5292·swsresearch） | — | — |
| 801150.SI | 医药生物 | 2026-12-18（5312·swsresearch） | 2026-12-18（5303·swsresearch） | 2026-12-18（5305·swsresearch） | 2026-12-18（5292·swsresearch） | — | — |
| 801160.SI | 公用事业 | 2026-12-18（5312·swsresearch） | 2026-12-18（5304·swsresearch） | 2026-12-18（5306·swsresearch） | 2026-12-18（5293·swsresearch） | — | — |
| 801170.SI | 交通运输 | 2026-12-18（5312·swsresearch） | 2026-12-18（5303·swsresearch） | 2026-12-18（5305·swsresearch） | 2026-12-18（5292·swsresearch） | — | — |
| 801180.SI | 房地产 | 2026-12-18（5312·swsresearch） | 2026-12-18（5304·swsresearch） | 2026-12-18（5306·swsresearch） | 2026-12-18（5293·swsresearch） | — | — |
| 801200.SI | 商贸零售 | 2026-12-18（5312·swsresearch） | 2026-12-18（5304·swsresearch） | 2026-12-18（5306·swsresearch） | 2026-12-18（5293·swsresearch） | — | — |
| 801210.SI | 社会服务 | 2026-12-18（5312·swsresearch） | 2026-12-18（5304·swsresearch） | 2026-12-18（5306·swsresearch） | 2026-12-18（5293·swsresearch） | — | — |
| 801230.SI | 综合 | 2026-12-18（5312·swsresearch） | 2026-12-18（5304·swsresearch） | 2026-12-18（5306·swsresearch） | 2026-12-18（5293·swsresearch） | — | — |
| 801710.SI | 建筑材料 | 2026-12-18（3099·swsresearch） | 2026-12-18（3096·swsresearch） | 2026-12-18（3098·swsresearch） | 2026-12-18（3089·swsresearch） | — | — |
| 801720.SI | 建筑装饰 | 2026-12-18（3099·swsresearch） | 2026-12-18（3096·swsresearch） | 2026-12-18（3098·swsresearch） | 2026-12-18（3089·swsresearch） | — | — |
| 801730.SI | 电力设备 | 2026-12-18（3099·swsresearch） | 2026-12-18（3097·swsresearch） | 2026-12-18（3099·swsresearch） | 2026-12-18（3090·swsresearch） | — | — |
| 801740.SI | 国防军工 | 2026-12-18（3099·swsresearch） | 2026-12-18（3097·swsresearch） | 2026-12-18（3099·swsresearch） | 2026-12-18（3090·swsresearch） | — | — |
| 801750.SI | 计算机 | 2026-12-18（3099·swsresearch） | 2026-12-18（3097·swsresearch） | 2026-12-18（3099·swsresearch） | 2026-12-18（3090·swsresearch） | — | — |
| 801760.SI | 传媒 | 2026-12-18（3099·swsresearch） | 2026-12-18（3097·swsresearch） | 2026-12-18（3099·swsresearch） | 2026-12-18（3090·swsresearch） | — | — |
| 801770.SI | 通信 | 2026-12-18（3099·swsresearch） | 2026-12-18（3097·swsresearch） | 2026-12-18（3099·swsresearch） | 2026-12-18（3090·swsresearch） | — | — |
| 801780.SI | 银行 | 2026-12-18（3099·swsresearch） | 2026-12-18（3097·swsresearch） | 2026-12-18（3099·swsresearch） | 2026-12-18（3090·swsresearch） | — | — |
| 801790.SI | 非银金融 | 2026-12-18（3099·swsresearch） | 2026-12-18（3097·swsresearch） | 2026-12-18（3099·swsresearch） | 2026-12-18（3090·swsresearch） | — | — |
| 801880.SI | 汽车 | 2026-12-18（3099·swsresearch） | 2026-12-18（3096·swsresearch） | 2026-12-18（3098·swsresearch） | 2026-12-18（3089·swsresearch） | — | — |
| 801890.SI | 机械设备 | 2026-12-18（3099·swsresearch） | 2026-12-18（3096·swsresearch） | 2026-12-18（3098·swsresearch） | 2026-12-18（3089·swsresearch） | — | — |
| 801950.SI | 煤炭 | 2026-12-18（2393·swsresearch） | 2026-12-18（1205·swsresearch） | 2026-12-18（1205·swsresearch） | 2026-12-18（1203·swsresearch） | — | — |
| 801960.SI | 石油石化 | 2026-12-18（1205·swsresearch） | 2026-12-18（1205·swsresearch） | 2026-12-18（1205·swsresearch） | 2026-12-18（1203·swsresearch） | — | — |
| 801970.SI | 环保 | 2026-12-18（1205·swsresearch） | 2026-12-18（1205·swsresearch） | 2026-12-18（1205·swsresearch） | 2026-12-18（1203·swsresearch） | — | — |
| 801980.SI | 美容护理 | 2026-12-18（1205·swsresearch） | 2026-12-18（1205·swsresearch） | 2026-12-18（1205·swsresearch） | 2026-12-18（1203·swsresearch） | — | — |

## 历史修订（上游改了旧日期的值；不拒收，只列出）

- 399001.SZ.turn: 3 处，如 [('2026-12-14', 1.5314, 1.5313), ('2026-12-15', 1.2954, 1.2958)]
- 399006.SZ.turn: 4 处，如 [('2026-12-14', 2.1055, 2.1057), ('2026-12-15', 1.8722, 1.8724)]
- SPX.US.price: 1 处，如 [('2026-12-17', 7179.37, 7196.6)]
- SPX.US.chg: 1 处，如 [('2026-12-17', 2.94, 3.19)]
- IXIC.US.price: 1 处，如 [('2026-12-17', 24352.23, 24420.18)]
- IXIC.US.chg: 1 处，如 [('2026-12-17', 3.85, 4.14)]
- DJI.US.price: 1 处，如 [('2026-12-17', 48904.25, 48973.79)]
- DJI.US.chg: 1 处，如 [('2026-12-17', 2.06, 2.21)]

口径：EPS 唯一来源为李神奇数据网（计算口径未核实，元/每股，每 5 个交易日取 1 点）；与 PE 来源不同、不可互相换算。
