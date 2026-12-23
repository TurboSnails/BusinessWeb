"""盘点本机短线数据：只看行数、字段、日期范围、缺失率。日期统计只取 2023-11-01 之前；分钟线只读 date 列。"""
import glob, os
import pandas as pd, pyarrow.parquet as pq

ROOT = "research-py/factor-data/cn"
CUT = pd.Timestamp("2023-11-01")
for f in sorted(glob.glob(f"{ROOT}/*.parquet")):
    s = pq.read_schema(f)
    print("\n##", os.path.basename(f), pq.ParquetFile(f).metadata.num_rows, s.names)
    dc = [c for c in s.names if "date" in c.lower()]
    if dc and not f.endswith("prices.parquet"):
        d = pd.to_datetime(pd.read_parquet(f, columns=dc[:1])[dc[0]], errors="coerce")
        pre = d[d < CUT]
        print("  ", dc[0], "锁箱前", pre.min(), pre.max(), "行", len(pre), "缺失", int(d.isna().sum()))

rows, yrs = [], {}
for f in sorted(glob.glob(f"{ROOT}/min5/*.parquet")):
    d = pd.to_datetime(pq.read_table(f, columns=["date"]).to_pandas()["date"])
    d = d[d < CUT]
    if len(d):
        rows.append((os.path.basename(f)[:6], d.min(), d.max(), d.nunique(), len(d)))
        for y in d.dt.year.unique():
            yrs[int(y)] = yrs.get(int(y), 0) + 1
m = pd.DataFrame(rows, columns=["code", "first", "last", "days", "bars"])
print("\n## min5: 文件", len(glob.glob(f"{ROOT}/min5/*.parquet")), "空标记", len(glob.glob(f"{ROOT}/min5/*.empty")), "锁箱前有数据", len(m))
print(m[["first", "last", "days", "bars"]].describe().to_string())
print("bars/日中位", (m.bars / m.days).median(), "逐年只数", dict(sorted(yrs.items())))
board = m.code.map(lambda x: "创业板" if x[:3] in ("300", "301") else "科创" if x[:3] in ("688", "689") else "沪主" if x[0] == "6" else "深主" if x[0] == "0" else "其他")
print("板块", board.value_counts().to_dict(), "末日早于 2023-10 的只数", int((m["last"] < "2023-10-01").sum()))
sec = pd.read_parquet(f"{ROOT}/securities.parquet")
print(sec.columns.tolist())
dl = [c for c in sec.columns if "delist" in c]
if dl:
    x = sec[sec.code.astype(str).isin(m.code)]
    print("min5 覆盖中后来退市的", int(x[dl[0]].notna().sum()), "/ 全表退市", int(sec[dl[0]].notna().sum()))
