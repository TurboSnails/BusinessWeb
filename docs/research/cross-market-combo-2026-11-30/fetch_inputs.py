"""L-106 取数：只新增 FRED DEXHKUS（港元 / 美元，日度），用于把港元序列换成人民币
（HKDCNY = DEXCHUS ÷ DEXHKUS）。其余输入全部复用其他研究已冻结的快照（见 SPEC 第 1 节）。
用法：/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/research-py/.venv/bin/python -I fetch_inputs.py
"""
import csv, gzip, hashlib, io, json, os, urllib.request, datetime as dt

HERE = os.path.dirname(os.path.abspath(__file__))
URL = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXHKUS"


def main():
    req = urllib.request.Request(URL, headers={"User-Agent": "research-client/1.0"})
    raw = urllib.request.urlopen(req, timeout=60).read().decode()
    rows = []
    for r in csv.DictReader(io.StringIO(raw)):
        k = [x for x in r if x != "observation_date" and x != "DATE"][0]
        d = r.get("observation_date") or r.get("DATE")
        v = r[k]
        if v in ("", "."):
            continue
        rows.append([d, float(v)])
    data = {"fred_dexhkus": rows}
    blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    with open(os.path.join(HERE, "inputs.json.gz"), "wb") as fh:
        fh.write(gzip.compress(blob, mtime=0))
    man = {
        "fred_dexhkus": {"url": URL, "fetched_at": dt.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
                          "rows": len(rows), "first": rows[0][0], "last": rows[-1][0],
                          "note": "港元 / 美元日度；月末取当月最后一个有值日；HKDCNY = DEXCHUS / DEXHKUS"},
        "_file": {"inputs.json.gz_sha256_uncompressed": hashlib.sha256(blob).hexdigest()},
    }
    json.dump(man, open(os.path.join(HERE, "inputs-manifest.json"), "w"), ensure_ascii=False, indent=1)
    print(man["fred_dexhkus"])


if __name__ == "__main__":
    main()
