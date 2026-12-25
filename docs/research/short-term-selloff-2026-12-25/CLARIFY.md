# 熔断边界修正

在看到原始模拟后核查 W 唯一缺失的 E 日。2016-01-04 [上交所第一次公告](https://www.sse.com.cn/disclosure/announcement/general/c/c_20160104_4031711.shtml)为 13:12 起至 13:27 暂停，[第二次公告](https://www.sse.com.cn/disclosure/announcement/general/c/c_20160104_4031718.shtml)为 13:33 起不再交易。[新华社](https://finance.sina.com.cn/roll/2016-01-04/doc-ifxneept3655176.shtml)报道三家交易所均暂停至收盘。分钟档案却在 13:13（沪市还有 13:14）仍记正量。标签含义与实际可成交秒数未经核实，不能由上交所公告确定深圳精确停市秒数。

统一对三只当天可选基金保守剔除 13:12 起至 13:25 的买入记录，连边界分钟也不计。午后卖窗当天已全部为零。本次仅会改变 E 及其同日对照，保留未截断的三只基金四种订单明细 raw_halt.json。未改信号、对照日、退出和门槛。
