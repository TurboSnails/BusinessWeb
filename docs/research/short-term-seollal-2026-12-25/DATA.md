# L-202 计算前的数据核对和口径

- 两只韩国基金均从 Naver 未复权日行情取 541 个一季度交易日。Yahoo 少 2022-01-03，另有六天价格缺失，不能用缺失补零。中盘 16 天无成交，按原计划记完整性。Naver 图表只核对日期和成交量。2025-01-27 为[临时休市](https://www.samsungpop.com/ux/kor/customer/notice/notice/noticeViewContent.do?MenuSeqNo=21925)。[069500](https://finance.koreacharts.com/etf/069500.html) 2020–2026 年一月分配每份 50、50、60、75、95、110、80 韩元，对照分配基准日前一个交易日的 Yahoo 除息记录。[277650](https://finance.koreacharts.com/etf/277650.html)一季度未见分配。
- 美国两只 ETF 各 1,592 日。Yahoo 缺 2016 年一季度 IVV 分配。按[贝莱德公布的美元金额](https://announcements.asx.com.au/asxpdf/20160323/pdf/4361846cl82gd3.pdf)及[美股除息日](https://twelvedata.com/markets/168808/etf/nyse/ivv/historical-data/dividends)，补 2016-03-23 每份 1.118233 美元。它只影响普通日期对照，另报不补时差异。美国价格和现金分配均用已统一拆分单位的数据。2024 年拆分前后另查相邻报价。
- 主表沿用 L-187，入口现金除息前不可得，出口除息可得，计入应收。均先卖再买，卖出款按同价立即可用估算，不把资金到账与收盘队列当成已验证。盈亏平衡费用为每笔同费时净差等于零的费率。非完整年度，另报仅要求进出日有量的结果。任一端点失效则当年保持基准，换仓差记零，此为事后覆盖诊断，不能预知出场日有无成交。分段样本按各自原口径。三段毛差不直接相加。
