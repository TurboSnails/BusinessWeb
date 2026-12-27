# L-279 行情检查补记

在第一次收益计算前，源文件校验发现两处例外。

- [道富分配表](https://www.ssga.com/library-content/products/fund-data/etfs/us/spdr-etf-historical-distributions.xlsx)中 XLE 于 2002-12-20 除息，到账年份误列 2002，早于除息。按相同记录日的其余八只推定 2003-01-31，保留现金应收，列明涉及账户。XLF 在 2016-09-19 以[发行人税表](https://www.ssga.com/library-content/products/fund-docs/etfs/us/tax-documents/US-Form-8937-XLF-Signed-New.pdf#page=3)的总分配 4.5292 美元替换表内 0.139146，按等值现金模拟。此前报价按 [1.231 比例](https://www.splithistory.com/xlf/)还原。2025-12-05 起[五只行业 ETF 拆分](https://www.ssga.com/library-content/products/fund-docs/etfs/us/information-schedules/select-sector-spdr-fund-share-splits-faq.pdf#page=1)，XLB、XLE、XLK、XLU、XLY 数量翻倍，价格还原到交易日口径。
- 2001-09 仅 15 个实际交易日，French 的提前对照 C 缺一天，不向前跨月。2023-10 后续两天超出允许使用的区间，R 留空。P 全列，差值只用共同月。行业 ETF 起于 2002 年，不受影响。
