"""Retrieve ChinaAMC's per-date public creation/redemption list for 513520."""
import gzip
import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-qdii-stale-2026-12-29/events.json.gz"
PCF = HERE / "pcf.json.gz"
PAGE = "https://fund.chinaamc.com/jgb/zszq/etfssqd/?fundcode=513520&type=new"
URL = "https://fund.chinaamc.com/front/front/out/etf/tradeList"
STATE = threading.local()


def read(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def request(d):
    import requests
    if not hasattr(STATE, "client"):
        STATE.client = requests.Session()
        STATE.client.headers.update({"User-Agent": "Mozilla/5.0", "Referer": PAGE})
    for pause in (.2, 1, 3):
        time.sleep(pause)
        try:
            res = STATE.client.post(URL, data={"fundCode": "513520", "queryDate": d,
                                                "instType": ""}, timeout=10)
            res.raise_for_status()
            payload = res.json()
            return d, {"sha256": sha256(res.content).hexdigest(), "response": payload}
        except (requests.RequestException, ValueError) as error:
            reason = str(error)
    return d, {"error": reason}


def wanted():
    rows = read(OLD)["513520"]
    return sorted({r["source"] for r in rows} | {r["date"] for r in rows}
                  | {r["entry"] for r in rows})[1:]


if __name__ == "__main__":
    journal = HERE / ".download.jsonl"
    have = read(PCF)["records"] if PCF.exists() else {}
    if journal.exists():
        have.update(dict(json.loads(s) for s in journal.read_text().splitlines()))
    pending = [d for d in wanted() if "response" not in have.get(d, {})]
    print("Requested dates", len(pending), flush=True)
    with ThreadPoolExecutor(3) as pool, journal.open("a") as log:
        for i, pair in enumerate(pool.map(request, pending), 1):
            d, value = pair
            have[d] = value
            print(json.dumps(pair, ensure_ascii=False), file=log, flush=True)
            if i % 100 == 0:
                print(i, d, value.get("response", {}).get("status", value.get("error")), flush=True)
    records = {d: have[d] for d in wanted()}
    raw = json.dumps(dict(url=URL, page=PAGE, records=records), ensure_ascii=False,
                     separators=(",", ":")).encode()
    PCF.write_bytes(gzip.compress(raw, mtime=0))
    journal.unlink()
    print("Completed", len(records), "errors", sum("error" in r for r in records.values()))
