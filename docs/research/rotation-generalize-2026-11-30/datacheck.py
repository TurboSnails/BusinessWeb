"""L-099 数据计数（冻结前）：只数行数、起止、窗口内缺失日与对齐计数，不算任何收益。"""
import json, gzip, os
HERE = os.path.dirname(os.path.abspath(__file__))
d = json.loads(gzip.open(os.path.join(HERE, "inputs.json.gz")).read())
cal = [r[0] for r in d["csi_H00300"] if "2006-01-01" <= r[0] <= "2026-11-27"]
us = [r[0] for r in d["yahoo_SPY"] if "2006-01-01" <= r[0] <= "2026-11-27"]
out = ["| 键 | 行数 | 起 | 止 | A 股日历 2006-01-01..2026-11-27 缺失日 | 美国日历缺失日 | 复权收盘空值 |", "|---|---:|---|---|---:|---:|---:|"]
for k, v in d.items():
    if not v or not isinstance(v[0], list):
        continue
    ds = set(r[0] for r in v)
    miss_cn = sum(1 for x in cal if x not in ds)
    miss_us = sum(1 for x in us if x not in ds)
    nulladj = sum(1 for r in v if len(r) > 2 and r[2] is None) if k.startswith("yahoo_") and len(v[0]) == 3 else "—"
    out.append("| %s | %d | %s | %s | %d | %d | %s |" % (k, len(v), v[0][0], v[-1][0], miss_cn, miss_us, nulladj))
out.append("")
out.append("A 股日历（H00300）2006-01-01..2026-11-27 共 %d 日；美国日历（SPY）共 %d 日。" % (len(cal), len(us)))
open(os.path.join(HERE, "DATA-CHECK.md"), "w").write("# L-099 数据计数（冻结前，只计数，未算任何收益）\n\n" + "\n".join(out) + "\n")
print("\n".join(out))
