# 指数全景刷新报告

- 结果：**部分成功：验证通过并已发布，但有来源沿用旧缓存或未联网（见下表），不代表全部最新**（退出码 10）
- 模式：online；开始 2026-12-08T02:32:26Z（北京 2026-12-08T10:32:26+08:00），结束 2026-12-08T02:53:43Z
- 数据包 asOf：2026-12-08（上一版 2026-12-04）。**生成时间不等于数据时间**，各字段日期见下表
- 已发布：是；备份：data/refresh-backups/20261208T023226Z；失败现场：data/refresh-work/20261208T023226Z

## 各步骤

| 步骤 | 状态 | 说明 | 秒 |
|---|---|---|---|
| 行情/中证 fetch_data | 失败→沿用旧缓存 | 31 处失败已保留旧数据；丢弃生产中不存在的新中证 store ['data/store/indicator_930606_CSI.csv', 'data/store/indicator_930651_CSI.csv', 'data/store/indicator_930653_CSI.csv', 'data/store/indicator_930697_CSI.csv', 'data/store/indicator_930713_CSI.csv', 'data/store/indicator_930743_CSI.csv', 'data/store/indicator_931066_CSI.csv', 'data/store/indicator_931079_CSI.csv', 'data/store/indicator_931151_CSI.csv', 'data/store/indicator_931152_CSI.csv', 'data/store/indicator_931160_CSI.csv', 'data/store/indicator_931719_CSI.csv', 'data/store/indicator_931775_CSI.csv', 'data/store/indicator_932000_CSI.csv', 'data/store/indicator_990001_CSI.csv', 'data/store/indicator_H30184_CSI.csv', 'data/store/indicator_H30199_CSI.csv', 'data/store/indicator_H30202_CSI.csv', 'data/store/indicator_H30269_CSI.csv', 'data/store/indicator_H30590_CSI.csv']（保持既有选源） | 678.7 |
| provider domestic | 失败→沿用旧缓存 | 新结果不合格，staging 已恢复为生产旧缓存 | 339.6 |
| provider supplemental | 部分成功 | 修订 0 个旧观测值；新字段 9；20 个请求错误（这些接口沿用上一份有效 raw） | 61.6 |
| 原站 EPS | 成功 | 抓取 2026-12-08T02:50:35.247Z，原站面板日 20261207，修订 0 个旧值 | 92.2 |
| provider constituent_fin | 成功 | 修订 0 个旧观测值；新字段 0；0 个请求错误（这些接口沿用上一份有效 raw） | 23.6 |
| 最终数据包 enrich-only | 成功 | 四个 provider 缓存统一生成 | 7.5 |
| 数据包门禁 | 成功 | 结构/观测/末日/选源/EPS 一一对应通过；manager_audit 通过；修订 10 个旧值 | 73.3 |
| 发布 | 成功 | 原子替换 198 个文件；备份 data/refresh-backups/20261208T023226Z | 0.3 |

## 问题明细（前 40 条）

- 行情/中证 fetch_data: s1_tencent 801010.SI: 申万更新失败，保留已有数据：https://www.swsresearch.com/institute-sw/api/index_publish/trend/?swindexcode=801010&period=DAY -> TimeoutError: The read operation timed out
- 行情/中证 fetch_data: s1_tencent 801030.SI: 申万更新失败，保留已有数据：https://www.swsresearch.com/institute-sw/api/index_publish/trend/?swindexcode=801030&period=DAY -> TimeoutError: The read operation timed out
- 行情/中证 fetch_data: s1_tencent 801040.SI: 申万更新失败，保留已有数据：https://www.swsresearch.com/institute-sw/api/index_publish/trend/?swindexcode=801040&period=DAY -> TimeoutError: The read operation timed out
- 行情/中证 fetch_data: s1_tencent 801050.SI: 申万更新失败，保留已有数据：https://www.swsresearch.com/institute-sw/api/index_publish/trend/?swindexcode=801050&period=DAY -> TimeoutError: The read operation timed out
- 行情/中证 fetch_data: s1_tencent 801080.SI: 申万更新失败，保留已有数据：https://www.swsresearch.com/institute-sw/api/index_publish/trend/?swindexcode=801080&period=DAY -> TimeoutError: The read operation timed out
- 行情/中证 fetch_data: s1_tencent 801110.SI: 申万更新失败，保留已有数据：https://www.swsresearch.com/institute-sw/api/index_publish/trend/?swindexcode=801110&period=DAY -> TimeoutError: The read operation timed out
- 行情/中证 fetch_data: s1_tencent 801120.SI: 申万更新失败，保留已有数据：https://www.swsresearch.com/institute-sw/api/index_publish/trend/?swindexcode=801120&period=DAY -> TimeoutError: The read operation timed out
- 行情/中证 fetch_data: s1_tencent 801130.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801140.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801150.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801160.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801170.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801180.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801200.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801210.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801230.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801710.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801720.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801730.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801740.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801750.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801760.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801770.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801780.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801790.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801880.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801890.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801950.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801960.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- 行情/中证 fetch_data: s1_tencent 801970.SI: 申万更新失败，保留已有数据：www.swsresearch.com 连续失败4次，本轮跳过
- provider domestic: 000001.SH.pb: 区间内丢失 8 个旧观测（如 ['2026-11-19', '2026-11-20', '2026-11-23']）
- provider domestic: 399001.SZ.dy: 区间内丢失 8 个旧观测（如 ['2026-11-19', '2026-11-20', '2026-11-23']）
- provider domestic: 399006.SZ.dy: 区间内丢失 8 个旧观测（如 ['2026-11-19', '2026-11-20', '2026-11-23']）
- provider domestic: 399303.SZ.pe: 区间内丢失 7 个旧观测（如 ['2026-11-19', '2026-11-23', '2026-11-24']）
- provider domestic: 399303.SZ.pb: 区间内丢失 7 个旧观测（如 ['2026-11-19', '2026-11-23', '2026-11-24']）
- provider domestic: HSTECH.HK.dy: 区间内丢失 8 个旧观测（如 ['2026-11-19', '2026-11-20', '2026-11-23']）

## 各指数字段真实最新日期（样本数·来源）

| 代码 | 名称 | 价格 | PE | PB | 股息率 | EPS | ROE |
|---|---|---|---|---|---|---|---|
| 000001.SH | 上证指数 | 2026-12-08（5326·cache+tencent） | 2026-12-04（3683·domestic） | 2026-12-04（14·domestic） | 2026-12-04（37·domestic） | 2026-12-07（1065·original_eps） | — |
| 399001.SZ | 深证成指 | 2026-12-08（5326·tencent） | 2026-12-04（516·domestic） | 2026-12-04（516·domestic） | 2026-12-04（13·domestic） | 2026-12-07（1065·original_eps） | 2026-12-04（367·domestic） |
| 399006.SZ | 创业板指 | 2026-12-08（4012·cache+tencent） | 2026-12-04（516·domestic） | 2026-12-04（516·domestic） | 2026-12-04（13·domestic） | 2026-12-07（803·original_eps） | 2026-12-04（367·domestic） |
| 000688.SH | 科创50 | 2026-12-08（1680·cache+tencent） | 2026-12-04（1558·domestic） | 2026-12-04（358·domestic） | 2026-12-04（37·domestic） | 2026-12-07（310·original_eps） | 2026-12-04（358·domestic） |
| 000016.SH | 上证50 | 2026-12-08（5326·cache+tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-07（1065·original_eps） | 2026-12-04（368·domestic） |
| 000300.SH | 沪深300 | 2026-12-08（5326·cache+tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-07（1053·original_eps） | 2026-12-04（365·domestic） |
| 000905.SH | 中证500 | 2026-12-08（5326·cache+tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-07（967·original_eps） | 2026-12-04（367·domestic） |
| 000852.SH | 中证1000 | 2026-12-08（5326·cache+tencent） | 2026-12-04（3505·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-07（591·original_eps） | 2026-12-04（367·domestic） |
| 000903.SH | 中证A100 | 2026-12-08（5326·cache+tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-07（999·original_eps） | 2026-12-04（368·domestic） |
| 000906.SH | 中证800 | 2026-12-08（5326·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | 2026-12-07（967·original_eps） | — |
| 000985.SH | 中证全指 | 2026-12-08（5326·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | — | — |
| 399303.SZ | 国证2000 | 2026-12-08（3087·tencent） | 2026-12-03（11·domestic） | 2026-12-03（11·domestic） | — | — | — |
| 932000.CSI | 中证2000 | 2026-12-07（3144·csi） | 2026-12-07（845·csi） | — | 2026-12-04（37·domestic） | — | — |
| 000010.SH | 上证180 | 2026-12-08（5326·tencent） | 2026-12-07（3686·csi） | — | 2026-12-07（21·csi_indicator） | — | — |
| 000009.SH | 上证380 | 2026-12-08（3894·tencent） | 2026-12-07（3685·csi） | — | 2026-12-07（21·csi_indicator） | — | — |
| 399004.SZ | 深证100R | 2026-12-08（5326·tencent） | — | — | — | — | — |
| 399005.SZ | 中小100 | 2026-12-08（4950·tencent） | — | — | — | — | — |
| 399106.SZ | 深证综指 | 2026-12-08（5326·tencent） | — | — | — | — | — |
| 399330.SZ | 深证100 | 2026-12-08（5070·tencent） | — | — | — | — | — |
| 000002.SH | 上证A指 | 2026-12-08（5326·tencent） | 2026-12-07（3684·csi） | — | 2026-12-07（21·csi_indicator） | — | — |
| 000003.SH | 上证B指 | 2026-12-08（5326·tencent） | 2026-12-07（3680·csi） | — | 2026-12-07（21·csi_indicator） | — | — |
| 399101.SZ | 中小综指 | 2026-12-08（5227·tencent） | — | — | — | — | — |
| 000922.CSI | 中证红利 | 2026-12-08（5326·tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-07（901·original_eps） | 2026-12-04（368·domestic） |
| 000932.SH | 中证消费 | 2026-12-08（4235·tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | — | 2026-12-04（367·domestic） |
| 399967.SZ | 中证军工 | 2026-12-08（2751·tencent） | 2026-12-04（3083·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-07（630·original_eps） | 2026-12-04（367·domestic） |
| 399975.SZ | 证券公司 | 2026-12-08（2751·tencent） | 2026-12-04（2809·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-07（652·original_eps） | 2026-12-04（367·domestic） |
| 399986.SZ | 中证银行 | 2026-12-08（2751·tencent） | 2026-12-04（2809·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-07（652·original_eps） | 2026-12-04（368·domestic） |
| 399971.SZ | 中证传媒 | 2026-12-08（2751·tencent） | 2026-12-04（2937·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | — | 2026-12-04（368·domestic） |
| 000827.SH | 中证环保 | 2026-12-08（3625·tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | 2026-12-07（690·original_eps） | 2026-12-04（367·domestic） |
| 000986.SH | 全指能源 | 2026-12-08（4111·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | — | — |
| 000987.SH | 全指材料 | 2026-12-08（4111·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | — | — |
| 000988.SH | 全指工业 | 2026-12-08（5326·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | — | — |
| 000989.SH | 全指可选 | 2026-12-08（4111·cache+tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | — | 2026-12-04（368·domestic） |
| 000990.SH | 全指消费 | 2026-12-08（5326·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | — | — |
| 000991.SH | 全指医药 | 2026-12-08（4111·cache+tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | — | 2026-12-04（367·domestic） |
| 000992.SH | 全指金融 | 2026-12-08（4111·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | — | — |
| 000993.SH | 全指信息 | 2026-12-08（4111·cache+tencent） | 2026-12-04（3685·domestic） | 2026-12-04（516·domestic） | 2026-12-04（37·domestic） | — | 2026-12-04（387·domestic） |
| 000994.SH | 全指通信 | 2026-12-08（5326·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | — | — |
| 000995.SH | 全指公用 | 2026-12-08（5326·cache+tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（37·domestic） | — | — |
| H30184.CSI | 全指半导体 | 2026-12-07（5323·csi） | 2026-12-07（3268·csi） | — | 2026-12-04（35·domestic） | — | — |
| H30202.CSI | 全指软件 | 2026-12-07（5323·csi） | 2026-12-07（3268·csi） | — | 2026-12-04（35·domestic） | — | — |
| 931160.CSI | 全指通信设备 | 2026-12-07（1892·csi） | 2026-12-07（1891·csi） | — | 2026-12-04（35·domestic） | — | — |
| 931775.CSI | 全指房地产 | 2026-12-07（5325·csi） | 2026-12-07（1279·csi） | — | 2026-12-04（35·domestic） | — | — |
| 930697.CSI | 全指家电 | 2026-12-07（5325·csi） | 2026-12-07（2787·csi） | — | 2026-12-04（35·domestic） | — | — |
| H30199.CSI | 全指电力 | 2026-12-07（5323·csi） | 2026-12-07（3268·csi） | — | 2026-12-04（35·domestic） | — | — |
| 990001.CSI | 半导体芯片 | 2026-12-07（1645·csi） | 2026-12-07（1645·csi） | — | 2026-12-04（35·domestic） | — | — |
| 930651.CSI | 中证计算机 | 2026-12-07（5325·csi） | 2026-12-07（2808·csi） | — | 2026-12-04（35·domestic） | — | — |
| 930713.CSI | 人工智能 | 2026-12-07（3507·csi） | 2026-12-07（2768·csi） | — | 2026-12-04（35·domestic） | — | — |
| H30590.CSI | 机器人 | 2026-12-07（3868·csi） | 2026-12-07（2886·csi） | — | 2026-12-04（35·domestic） | — | — |
| 931079.CSI | 5G通信 | 2026-12-07（2655·csi） | 2026-12-07（1853·csi） | 2026-12-04（393·domestic） | 2026-12-04（35·domestic） | — | 2026-12-04（393·domestic） |
| 931151.CSI | 光伏产业 | 2026-12-07（3382·csi） | 2026-12-07（1856·csi） | — | 2026-12-04（35·domestic） | — | — |
| 399976.SZ | 新能源车 | 2026-12-08（2756·tencent） | 2026-12-07（2810·csi） | — | 2026-12-04（35·domestic） | — | — |
| 931719.CSI | 电池 | 2026-12-07（2899·csi） | 2026-12-07（1365·csi） | — | 2026-12-04（35·domestic） | — | 2026-09-30（24·constituent_fin） |
| 399989.SZ | 中证医疗 | 2026-12-08（2756·tencent） | 2026-12-07（2810·csi） | 2026-12-04（516·domestic） | 2026-12-04（35·domestic） | — | 2026-12-04（516·domestic） |
| 931152.CSI | 创新药 | 2026-12-07（2899·csi） | 2026-12-07（1856·csi） | — | 2026-12-04（35·domestic） | — | — |
| 930743.CSI | 生物科技 | 2026-12-07（3624·csi） | 2026-12-07（2751·csi） | — | 2026-12-04（35·domestic） | — | — |
| 399997.SZ | 中证白酒 | 2026-12-08（2790·tencent） | 2026-12-07（2789·csi） | 2026-12-04（516·domestic） | 2026-12-04（35·domestic） | — | 2026-12-04（368·domestic） |
| 930653.CSI | 食品饮料 | 2026-12-07（5325·csi） | 2026-12-07（2808·csi） | — | 2026-12-04（35·domestic） | — | — |
| 399998.SZ | 中证煤炭 | 2026-12-08（2790·tencent） | 2026-12-04（2788·domestic） | 2026-12-04（516·domestic） | 2026-12-04（35·domestic） | — | 2026-12-04（368·domestic） |
| 000819.SH | 有色金属 | 2026-12-08（5326·tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（35·domestic） | — | — |
| 930606.CSI | 中证钢铁 | 2026-12-07（4354·csi） | 2026-12-07（2855·csi） | — | 2026-12-04（35·domestic） | — | — |
| 000949.SH | 中证农业 | 2026-12-08（5326·tencent） | 2026-12-04（3685·domestic） | — | 2026-12-04（35·domestic） | — | — |
| 399973.SZ | 中证国防 | 2026-12-08（2751·tencent） | 2026-12-04（2937·domestic） | — | 2026-12-04（35·domestic） | — | — |
| 931066.CSI | 军工龙头 | 2026-12-07（3382·csi） | 2026-12-07（2156·csi） | — | 2026-12-04（35·domestic） | — | — |
| H30269.CSI | 红利低波 | 2026-12-07（5083·csi） | 2026-12-07（3162·csi） | 2026-12-04（516·domestic） | 2026-12-04（35·domestic） | — | 2026-12-04（368·domestic） |
| 399809.SZ | 保险主题 | 2026-12-08（2761·tencent） | 2026-12-04（2772·domestic） | — | 2026-12-04（35·domestic） | — | — |
| HSI.HK | 恒生指数 | 2026-12-08（5406·cache+tencent） | 2026-12-07（46·supplemental） | 2026-12-03（516·domestic） | 2026-12-07（46·supplemental） | — | 2026-12-03（367·domestic） |
| HSTECH.HK | 恒生科技 | 2026-12-08（1569·cache+tencent） | 2026-12-04（329·domestic） | 2026-12-04（329·domestic） | 2026-12-04（13·domestic） | — | 2026-12-04（329·domestic） |
| HSCEI.HK | 恒生国企 | 2026-12-08（5404·cache+tencent） | 2026-12-07（46·supplemental） | 2026-12-03（516·domestic） | 2026-12-07（46·supplemental） | — | 2026-12-03（368·domestic） |
| SPX.US | 标普500 | 2026-12-07（5520·cache+tencent） | 2026-12-04（4·supplemental） | 2026-12-03（516·domestic） | 2026-12-04（4·supplemental） | — | 2026-12-03（418·domestic） |
| IXIC.US | 纳斯达克综指 | 2026-12-07（5518·cache+tencent） | — | — | — | — | — |
| DJI.US | 道琼斯工业 | 2026-12-07（5521·cache+tencent） | 2026-12-07（12·supplemental） | — | 2026-12-07（12·supplemental） | — | — |
| 801010.SI | 农林牧渔 | 2026-12-04（5302·swsresearch） | 2026-12-04（5294·swsresearch） | 2026-12-04（5296·swsresearch） | 2026-12-04（5283·swsresearch） | — | — |
| 801030.SI | 基础化工 | 2026-12-04（5302·swsresearch） | 2026-12-04（5294·swsresearch） | 2026-12-04（5296·swsresearch） | 2026-12-04（5283·swsresearch） | — | — |
| 801040.SI | 钢铁 | 2026-12-04（5302·swsresearch） | 2026-12-04（5293·swsresearch） | 2026-12-04（5295·swsresearch） | 2026-12-04（5281·swsresearch） | — | — |
| 801050.SI | 有色金属 | 2026-12-04（5302·swsresearch） | 2026-12-04（5294·swsresearch） | 2026-12-04（5296·swsresearch） | 2026-12-04（5283·swsresearch） | — | — |
| 801080.SI | 电子 | 2026-12-04（5302·swsresearch） | 2026-12-04（5293·swsresearch） | 2026-12-04（5295·swsresearch） | 2026-12-04（5282·swsresearch） | — | — |
| 801110.SI | 家用电器 | 2026-12-04（5302·swsresearch） | 2026-12-04（5294·swsresearch） | 2026-12-04（5296·swsresearch） | 2026-12-04（5283·swsresearch） | — | — |
| 801120.SI | 食品饮料 | 2026-12-04（5302·swsresearch） | 2026-12-04（5294·swsresearch） | 2026-12-04（5296·swsresearch） | 2026-12-04（5283·swsresearch） | — | — |
| 801130.SI | 纺织服饰 | 2026-12-04（5302·swsresearch） | 2026-12-04（5294·swsresearch） | 2026-12-04（5296·swsresearch） | 2026-12-04（5283·swsresearch） | — | — |
| 801140.SI | 轻工制造 | 2026-12-04（5302·swsresearch） | 2026-12-04（5293·swsresearch） | 2026-12-04（5295·swsresearch） | 2026-12-04（5282·swsresearch） | — | — |
| 801150.SI | 医药生物 | 2026-12-04（5302·swsresearch） | 2026-12-04（5293·swsresearch） | 2026-12-04（5295·swsresearch） | 2026-12-04（5282·swsresearch） | — | — |
| 801160.SI | 公用事业 | 2026-12-04（5302·swsresearch） | 2026-12-04（5294·swsresearch） | 2026-12-04（5296·swsresearch） | 2026-12-04（5283·swsresearch） | — | — |
| 801170.SI | 交通运输 | 2026-12-04（5302·swsresearch） | 2026-12-04（5293·swsresearch） | 2026-12-04（5295·swsresearch） | 2026-12-04（5282·swsresearch） | — | — |
| 801180.SI | 房地产 | 2026-12-04（5302·swsresearch） | 2026-12-04（5294·swsresearch） | 2026-12-04（5296·swsresearch） | 2026-12-04（5283·swsresearch） | — | — |
| 801200.SI | 商贸零售 | 2026-12-04（5302·swsresearch） | 2026-12-04（5294·swsresearch） | 2026-12-04（5296·swsresearch） | 2026-12-04（5283·swsresearch） | — | — |
| 801210.SI | 社会服务 | 2026-12-04（5302·swsresearch） | 2026-12-04（5294·swsresearch） | 2026-12-04（5296·swsresearch） | 2026-12-04（5283·swsresearch） | — | — |
| 801230.SI | 综合 | 2026-12-04（5302·swsresearch） | 2026-12-04（5294·swsresearch） | 2026-12-04（5296·swsresearch） | 2026-12-04（5283·swsresearch） | — | — |
| 801710.SI | 建筑材料 | 2026-12-04（3089·swsresearch） | 2026-12-04（3086·swsresearch） | 2026-12-04（3088·swsresearch） | 2026-12-04（3079·swsresearch） | — | — |
| 801720.SI | 建筑装饰 | 2026-12-04（3089·swsresearch） | 2026-12-04（3086·swsresearch） | 2026-12-04（3088·swsresearch） | 2026-12-04（3079·swsresearch） | — | — |
| 801730.SI | 电力设备 | 2026-12-04（3089·swsresearch） | 2026-12-04（3087·swsresearch） | 2026-12-04（3089·swsresearch） | 2026-12-04（3080·swsresearch） | — | — |
| 801740.SI | 国防军工 | 2026-12-04（3089·swsresearch） | 2026-12-04（3087·swsresearch） | 2026-12-04（3089·swsresearch） | 2026-12-04（3080·swsresearch） | — | — |
| 801750.SI | 计算机 | 2026-12-04（3089·swsresearch） | 2026-12-04（3087·swsresearch） | 2026-12-04（3089·swsresearch） | 2026-12-04（3080·swsresearch） | — | — |
| 801760.SI | 传媒 | 2026-12-04（3089·swsresearch） | 2026-12-04（3087·swsresearch） | 2026-12-04（3089·swsresearch） | 2026-12-04（3080·swsresearch） | — | — |
| 801770.SI | 通信 | 2026-12-04（3089·swsresearch） | 2026-12-04（3087·swsresearch） | 2026-12-04（3089·swsresearch） | 2026-12-04（3080·swsresearch） | — | — |
| 801780.SI | 银行 | 2026-12-04（3089·swsresearch） | 2026-12-04（3087·swsresearch） | 2026-12-04（3089·swsresearch） | 2026-12-04（3080·swsresearch） | — | — |
| 801790.SI | 非银金融 | 2026-12-04（3089·swsresearch） | 2026-12-04（3087·swsresearch） | 2026-12-04（3089·swsresearch） | 2026-12-04（3080·swsresearch） | — | — |
| 801880.SI | 汽车 | 2026-12-04（3089·swsresearch） | 2026-12-04（3086·swsresearch） | 2026-12-04（3088·swsresearch） | 2026-12-04（3079·swsresearch） | — | — |
| 801890.SI | 机械设备 | 2026-12-04（3089·swsresearch） | 2026-12-04（3086·swsresearch） | 2026-12-04（3088·swsresearch） | 2026-12-04（3079·swsresearch） | — | — |
| 801950.SI | 煤炭 | 2026-12-04（2383·swsresearch） | 2026-12-04（1195·swsresearch） | 2026-12-04（1195·swsresearch） | 2026-12-04（1193·swsresearch） | — | — |
| 801960.SI | 石油石化 | 2026-12-04（1195·swsresearch） | 2026-12-04（1195·swsresearch） | 2026-12-04（1195·swsresearch） | 2026-12-04（1193·swsresearch） | — | — |
| 801970.SI | 环保 | 2026-12-04（1195·swsresearch） | 2026-12-04（1195·swsresearch） | 2026-12-04（1195·swsresearch） | 2026-12-04（1193·swsresearch） | — | — |
| 801980.SI | 美容护理 | 2026-12-04（1195·swsresearch） | 2026-12-04（1195·swsresearch） | 2026-12-04（1195·swsresearch） | 2026-12-04（1193·swsresearch） | — | — |

## 历史修订（上游改了旧日期的值；不拒收，只列出）

- 399001.SZ.turn: 5 处，如 [('2026-11-30', 2.1841, 2.1844), ('2026-12-01', 1.7443, 1.7439)]
- 399006.SZ.turn: 5 处，如 [('2026-11-30', 4.0458, 4.0454), ('2026-12-01', 3.1084, 3.108)]

## 最早端裁剪（上游滚动窗口，新样本≥原 90%）

- H30184.CSI.pe 最早端裁掉 1 个（2013-06-28~2013-06-28）
- H30202.CSI.pe 最早端裁掉 1 个（2013-06-28~2013-06-28）
- 931160.CSI.pe 最早端裁掉 1 个（2019-02-21~2019-02-21）
- H30199.CSI.pe 最早端裁掉 1 个（2013-06-28~2013-06-28）
- 990001.CSI.pe 最早端裁掉 1 个（2020-02-26~2020-02-26）

## 来源切换（新来源上一版已是合格候选，逐日比较通过）

- H30184.CSI.pe: domestic → csi
- H30202.CSI.pe: domestic → csi
- 931160.CSI.pe: domestic → csi
- H30199.CSI.pe: domestic → csi
- 990001.CSI.pe: domestic → csi

口径：EPS 唯一来源为李神奇数据网（计算口径未核实，元/每股，每 5 个交易日取 1 点）；与 PE 来源不同、不可互相换算。
