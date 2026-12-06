"""L-137 CLARIFY-4 取数（探索用）：大商所逐合约日线，来源新浪财经 InnerFuturesNewService.getDailyKLine（d 日期、c 收盘、v 成交量、p 持仓量；
不给结算价）。新浪只保留约 2018 年中以后上市的合约，更早的合约返回 null。大商所官网对本机返回 HTTP 412、不绕过。
只取 inputs-futures.json.gz 里已有的月末两天（T−1、T），只取数，不计算任何收益。

    python3 -I fetch_dce_sina.py <原始缓存目录>   → 本目录 inputs-dce-sina.json.gz + inputs-dce-sina-manifest.json
"""
import gzip
import hashlib
import json
import pathlib
import sys
import time
import urllib.request
from datetime import datetime, timezone

HERE = pathlib.Path(__file__).resolve().parent
RAW = pathlib.Path(sys.argv[1])
RAW.mkdir(parents=True, exist_ok=True)
VARS = ["A", "B", "M", "Y", "P", "C", "CS", "JD", "L", "V", "PP", "J", "JM", "I", "EG", "EB", "PG", "RR", "LH", "FB", "BB", "LG", "BZ"]
URL = "https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20x=/InnerFuturesNewService.getDailyKLine?symbol={}"
snap_dates = json.loads(gzip.decompress((HERE / "inputs-futures.json.gz").read_bytes()))["dates"]
want = set(snap_dates)


def get(sym):
    f = RAW / f"{sym}.json"
    if f.exists():
        return json.loads(f.read_text())
    for attempt in range(3):
        try:
            req = urllib.request.Request(URL.format(sym), headers={"User-Agent": "Mozilla/5.0", "Referer": "https://finance.sina.com.cn/"})
            t = urllib.request.urlopen(req, timeout=20).read().decode("utf-8", "replace")
            body = t[t.index("var x=(") + 7: t.rindex(")")]
            data = json.loads(body) if body.strip() != "null" else None
            f.write_text(json.dumps(data))
            time.sleep(0.25)
            return data
        except Exception as e:  # noqa: BLE001
            err = str(e)
            time.sleep(2 + 3 * attempt)
    print("fail", sym, err, flush=True)
    return None


from concurrent.futures import ThreadPoolExecutor

SYMS = [f"{v}{yy:02d}{mm:02d}" for v in VARS for yy in range(17, 28) for mm in range(1, 13)]
with ThreadPoolExecutor(6) as ex:
    FETCHED = dict(zip(SYMS, ex.map(get, SYMS)))
rows_by_date, first_seen, contracts = {}, {}, 0
for v in VARS:
    for yy in range(17, 28):
        for mm in range(1, 13):
            sym = f"{v}{yy:02d}{mm:02d}"
            data = FETCHED[sym]
            if not data:
                continue
            contracts += 1
            first_seen[sym] = data[0]["d"]
            for r in data:
                if r["d"] in want:
                    c, vol, oi = float(r["c"]), float(r["v"]), float(r["p"])
                    # 新浪无结算价：settle 置为收盘价（CLARIFY-4 口径偏离）
                    rows_by_date.setdefault(r["d"], []).append([sym, v, c, c, vol, oi])
    print(v, contracts, flush=True)

payload = {"dates": sorted(rows_by_date), "rows": rows_by_date, "firstSeen": first_seen}
blob = gzip.compress(json.dumps(payload, separators=(",", ":")).encode(), mtime=0)
(HERE / "inputs-dce-sina.json.gz").write_bytes(blob)
man = {"source": URL.format("<合约>"), "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
       "contracts": contracts, "dates": len(rows_by_date), "firstDate": min(rows_by_date) if rows_by_date else None,
       "note": "新浪只保留约 2018 年中以后上市的合约；无结算价，settle = 收盘价", "sha256": hashlib.sha256(blob).hexdigest()}
(HERE / "inputs-dce-sina-manifest.json").write_text(json.dumps(man, ensure_ascii=False, indent=1))
print(man)
