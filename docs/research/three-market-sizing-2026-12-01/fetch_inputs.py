"""L-117 取数：只新增亿牛网恒生指数 PE 全历史（1973-05 起，月度后转日度），用于港股估值票。
其余输入全部复用其他研究已冻结的快照（见 SPEC 第 1 节，run.py 逐个核对 sha256）。
用法：/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I fetch_inputs.py
"""
import gzip, hashlib, json, os, sys, urllib.request, datetime as dt

HERE = os.path.dirname(os.path.abspath(__file__))
URL = "https://eniu.com/chart/peindex/hkhsi/t/all"


def main():
    if len(sys.argv) > 1:  # 本机 Python 证书链缺失时：先 curl -o 下载 URL，再把文件路径传进来
        body = json.load(open(sys.argv[1]))
    else:
        req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0 (research-client)"})
        body = json.loads(urllib.request.urlopen(req, timeout=180).read().decode())
    assert len(body["date"]) == len(body["pe"]) == len(body["close"])
    rows = [[d, p, c] for d, p, c in zip(body["date"], body["pe"], body["close"]) if p is not None]
    data = {"eniu_hsi_pe": rows}
    blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    with open(os.path.join(HERE, "inputs.json.gz"), "wb") as fh:
        fh.write(gzip.compress(blob, mtime=0))
    man = {
        "eniu_hsi_pe": {"url": URL, "fetched_at": dt.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
                        "rows": len(rows), "first": rows[0][0], "last": rows[-1][0],
                        "note": "列：日期, 恒指 PE（亿牛，口径未公开；站内 market-cycle-hk-pe-history.mjs 已核对与恒生月报 PE 多个日期一致）, 恒指收盘；月末取当月最后一个有值日"},
        "_file": {"inputs.json.gz_sha256_uncompressed": hashlib.sha256(blob).hexdigest()},
    }
    json.dump(man, open(os.path.join(HERE, "inputs-manifest.json"), "w"), ensure_ascii=False, indent=1)
    print(man["eniu_hsi_pe"])


if __name__ == "__main__":
    main()
