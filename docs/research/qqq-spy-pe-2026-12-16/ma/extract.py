"""从父目录原始文件提取 daily.csv / rf.csv（仅需运行一次；回测只读这两张表）。
用法: python3 -I ma/extract.py <父目录>
"""
import csv, io, json, os, sys, zipfile, datetime as dt

src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
out = os.path.dirname(os.path.abspath(__file__))

# --- SPY 日线 ---
r = json.load(open(os.path.join(src, "spy.json")))["chart"]["result"][0]
assert r["meta"]["symbol"] == "SPY" and r["meta"]["dataGranularity"] == "1d"
ny = dt.timezone(dt.timedelta(seconds=r["meta"]["gmtoffset"]))  # 开盘 09:30/10:30 本地，日期不受夏令时影响
ts = r["timestamp"]; q = r["indicators"]["quote"][0]; adj = r["indicators"]["adjclose"][0]["adjclose"]
rows = []
for t, c, a in zip(ts, q["close"], adj):
    assert c is not None and a is not None and c > 0 and a > 0
    rows.append((dt.datetime.fromtimestamp(t, ny).date().isoformat(), repr(float(c)), repr(float(a))))
dates = [x[0] for x in rows]
assert len(set(dates)) == len(dates) and dates == sorted(dates)
assert dates[0] == "1993-01-29" and dates[-1] == "2026-11-30", (dates[0], dates[-1])
with open(os.path.join(out, "daily.csv"), "w", newline="") as f:
    w = csv.writer(f); w.writerow(["date", "close", "adjclose"]); w.writerows(rows)

# --- 月度 RF（小数）---
txt = zipfile.ZipFile(os.path.join(src, "ff.zip")).read("F-F_Research_Data_Factors.csv").decode("latin-1")
rf = {}
for line in txt.splitlines():
    if "Annual" in line:
        break  # 只取月度段
    p = [x.strip() for x in line.split(",")]
    if len(p) == 5 and p[0].isdigit() and len(p[0]) == 6:
        rf[f"{p[0][:4]}-{p[0][4:]}"] = float(p[4]) / 100.0
assert "2026-10" in rf and "2026-11" not in rf
pr = list(csv.DictReader(open(os.path.join(src, "prices.csv"))))
assert pr[-2]["date"].startswith("2026-10") and pr[-1]["date"].startswith("2026-11")
rf["2026-11"] = float(pr[-1]["bil_adj"]) / float(pr[-2]["bil_adj"]) - 1.0
with open(os.path.join(out, "rf.csv"), "w", newline="") as f:
    w = csv.writer(f); w.writerow(["month", "rf"])
    for m in sorted(rf):
        if "1994-01" <= m <= "2026-11":
            w.writerow([m, repr(rf[m])])
print(f"daily.csv {len(rows)} 行 {dates[0]}..{dates[-1]}; rf.csv 1994-01..2026-11, 2026-11 RF={rf['2026-11']:.6f}")
