"""L-092 冻结前数据检查：只做计数（行数、起止、在 A 股日历上缺失的天数、时差对齐的滞后天数分布），不算任何收益。
用法：python3 -I datacheck.py  → 打印 Markdown，写入 DATA-CHECK.md"""
import json, gzip, os, bisect, collections

HERE = os.path.dirname(os.path.abspath(__file__))
d = json.loads(gzip.open(os.path.join(HERE, "inputs.json.gz")).read())
man = json.load(open(os.path.join(HERE, "inputs-manifest.json")))
cal = [r[0] for r in d["csi_H00300"] if r[0] >= "2005-01-04"]
lines = ["# L-092 数据检查（冻结前，只计数）", "", "A 股日历 = H00300 交易日 %s 至 %s，共 %d 天。" % (cal[0], cal[-1], len(cal)), "",
         "| 键 | 行数 | 起 | 止 | 窗口内（2006-02 起）A 股交易日缺失天数（需沿用前值） |", "|---|---:|---|---|---:|"]
win = [x for x in cal if x >= "2006-02-01"]
for k, m in man.items():
    if k.startswith("_"):
        continue
    dates = set(r[0] for r in d[k])
    miss = "—"
    if k.startswith(("csi_", "em_")) and not k.startswith("em_nav"):
        first = min(dates)
        miss = sum(1 for x in win if x >= first and x not in dates)
    lines.append("| %s | %d | %s | %s | %s |" % (k, m["rows"], m["first"], m["last"], miss))
# 纳指时差：北京日期 d 对应的美国日期（严格早于 d 的最后一个美国交易日）落后几个日历日
us = sorted(r[0] for r in d["yahoo_ndx"])
import datetime as dt
lag = collections.Counter()
for x in win:
    j = bisect.bisect_left(us, x) - 1
    lag[(dt.date.fromisoformat(x) - dt.date.fromisoformat(us[j])).days] += 1
lines += ["", "纳指时差对齐：北京日期减去所用美国收盘日期的日历天数分布（窗口内）：" + "、".join("%d 天 %d 次" % kv for kv in sorted(lag.items())), ""]
open(os.path.join(HERE, "DATA-CHECK.md"), "w").write("\n".join(lines) + "\n")
print("\n".join(lines))
