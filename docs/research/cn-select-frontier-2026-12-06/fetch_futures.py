"""L-137 取数：国内商品期货逐合约日行情，只取每月最后两个交易日（月末 T 与 T−1）。

来源：akshare.futures_daily（交易所官网日行情：上期所 SHFE、郑商所 CZCE、上海国际能源 INE、广期所 GFEX）。
大商所（DCE）官网对程序访问启用反爬虫验证（HTTP 412），取不到，记为数据缺口。
交易日历借 L-092 冻结快照的沪深 300 全收益日历（期货与股票节假日相同）。

用法：python -I fetch_futures.py <原始缓存目录>
输出：本目录 inputs-futures.json.gz（列：symbol, variety, close, settle, volume, oi），manifest 写入 inputs-futures-manifest.json。
只取数，不计算任何收益。
"""
import gzip
import hashlib
import json
import pathlib
import sys
import time
from datetime import datetime, timezone

import akshare as ak

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RAW = pathlib.Path(sys.argv[1])
RAW.mkdir(parents=True, exist_ok=True)

L092 = json.loads(gzip.decompress((ROOT / "docs/research/etf-rotation-cn-2026-11-30/inputs.json.gz").read_bytes()))
cal = sorted(d for d, *_ in L092["csi_H00300"] if d != "2018-06-18")
bymonth = {}
for d in cal:
    bymonth.setdefault(d[:7], []).append(d)
dates = []
for m, ds in sorted(bymonth.items()):
    if m < "2009-12" or m > "2026-11":
        continue
    dates += ds[-2:]

MARKETS = {"SHFE": "2009-12", "CZCE": "2009-12", "INE": "2018-03", "GFEX": "2022-12"}
log = {}
for d in dates:
    for mk, start in MARKETS.items():
        if d[:7] < start:
            continue
        f = RAW / f"{mk}_{d}.json"
        if f.exists():
            continue
        rows, err = None, None
        for attempt in range(3):
            try:
                df = ak.futures_daily(start_date=d.replace("-", ""), end_date=d.replace("-", ""), market=mk)
                rows = [[str(r.symbol), str(r.variety), r.close, r.settle, r.volume, r.open_interest] for r in df.itertuples()]
                break
            except Exception as e:  # noqa: BLE001
                err = str(e)[:200]
                time.sleep(2 + attempt * 3)
        f.write_text(json.dumps({"rows": rows, "err": err if rows is None else None}, default=float))
        print(mk, d, None if rows is None else len(rows), err if rows is None else "", flush=True)
        time.sleep(0.5)

snap = {"dates": dates, "markets": {}}
miss = []
for d in dates:
    for mk, start in MARKETS.items():
        if d[:7] < start:
            continue
        j = json.loads((RAW / f"{mk}_{d}.json").read_text())
        if not j["rows"]:
            miss.append(f"{mk}_{d}")
            continue
        out = []
        for s, v, c, st, vol, oi in j["rows"]:
            def num(x):
                try:
                    x = float(x)
                    return None if x != x else x
                except (TypeError, ValueError):
                    return None
            out.append([s.upper(), v.upper(), num(c), num(st), num(vol), num(oi)])
        snap["markets"].setdefault(mk, {})[d] = out
blob = json.dumps(snap, separators=(",", ":")).encode()
(HERE / "inputs-futures.json.gz").write_bytes(gzip.compress(blob, mtime=0))
(HERE / "inputs-futures-manifest.json").write_text(json.dumps({
    "source": "akshare.futures_daily（交易所官网日行情），akshare " + ak.__version__,
    "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    "dates": len(dates), "first": dates[0], "last": dates[-1],
    "missing": miss, "dce": "大商所官网 HTTP 412 反爬虫，未取得（数据缺口）",
    "sha256": hashlib.sha256(blob).hexdigest(),
}, ensure_ascii=False, indent=1))
print("done", len(dates), "missing", len(miss))
