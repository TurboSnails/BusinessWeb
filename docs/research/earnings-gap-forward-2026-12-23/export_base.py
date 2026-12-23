"""导出前推用的归母净利润底表：每只股票每个报告期的首次披露值（年初累计口径）。只读财务数值，不读行情、不算信号。
用法（research-py 目录，需要本机 factor-data）：.venv/bin/python ../docs/research/earnings-gap-forward-2026-12-23/export_base.py"""
import gzip
import hashlib
import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[3]
SRC, OUT = ROOT / "research-py/factor-data/cn/fin_pit.parquet", ROOT / "data-raw/earnings-gap-forward/base-net-income.json.gz"
FROM = "2021-03-31"

sha = hashlib.sha256(SRC.read_bytes()).hexdigest()
assert sha == json.loads(SRC.with_name("fin_pit.meta.json").read_text())["sha256"], "财报库与登记的校验码不同"
f = pd.read_parquet(SRC, filters=[("item", "==", "net_income_parent")])
for k in ("report_period", "avail_date"):
    f[k] = pd.to_datetime(f[k])
# 与 L-161 run_stock.py earnings() 相同：季末报告期，按生效日、版本取第一个
f = f[f.report_period.dt.is_quarter_end].sort_values(["code", "report_period", "avail_date", "version"]).drop_duplicates(["code", "report_period"])
f = f[f.report_period >= FROM]
w = f.pivot(index="code", columns="report_period", values="value").sort_index()
body = {"source": "巨潮（当前上市股）/ 新浪（退市股），factorlab fin_pit", "fin_pit_sha256": sha, "unit": "元，年初累计", "periods": [str(c.date()) for c in w.columns],
        "values": {c: [None if pd.isna(v) else round(float(v)) for v in r] for c, r in zip(w.index, w.to_numpy())}}
OUT.write_bytes(gzip.compress(json.dumps(body, separators=(",", ":"), ensure_ascii=False).encode(), mtime=0))
print(len(w), "只", len(w.columns), "期", OUT.stat().st_size, "字节；各期家数", w.notna().sum().tolist())
