"""取数（L-135 探索格用）：东财中国 10 年国债收益率（日）、乐咕沪深 300 滚动市盈率（月末），经 AkShare 1.20.70。
用法（仓库根目录）：research-py/.venv/bin/python -I docs/research/cn-timing-frontier-2026-12-06/fetch_ak.py
只保留日期与数值，不保存乐咕返回的指数点位。"""
import json
import pathlib

import akshare as ak

OUT = pathlib.Path(__file__).resolve().parent / "inputs"

b = ak.bond_zh_us_yield_em(start_date="20050101")[["日期", "中国国债收益率10年"]].dropna()
json.dump([[str(d)[:10], float(v)] for d, v in b.values], open(OUT / "em-cgb10y.json", "w"))
p = ak.stock_index_pe_lg(symbol="沪深300")[["日期", "滚动市盈率"]]
json.dump([[str(d)[:10], float(v)] for d, v in p.values], open(OUT / "lg-pe-csi300.json", "w"))
