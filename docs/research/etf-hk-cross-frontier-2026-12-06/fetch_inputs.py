"""L-136 取数：不联网，只从本仓库已冻结的输入快照里抽取本研究要用的序列，写成本目录 inputs.json.gz + inputs-manifest.json。
来源快照（均已入库、各自有 sha256 校验）：
  hk-timing-2026-11-30（L-083）：Yahoo ^HSI 日线、盈富 2800 不复权 / 后复权（推分红）、HKMA 1 个月 HIBOR 月末、FRED TB3MS
  cn-us-allocation-2026-11-30（L-102）：中证 H00300、Yahoo ^SP500TR、FRED DEXCHUS、FRED 中国 3 个月银行间利率
  rotation-generalize-2026-11-30（L-099）：上证国债 000012、上金所 Au99.99、Yahoo ^NDX、QQQ 收盘与分红、东财创业板R 399606
  trend-offense-cn-2026-11-30（L-088）：中证 000300、000922（朋友规则择时分母）
  ah-rotation-2026-11-30（L-100）：FRED DEXHKUS
用法：research-py/.venv/bin/python -I fetch_inputs.py"""
import gzip, hashlib, json, os

HERE = os.path.dirname(os.path.abspath(__file__))
R = os.path.dirname(HERE)


def load(d):
    blob = gzip.open(os.path.join(R, d, "inputs.json.gz")).read()
    man = json.load(open(os.path.join(R, d, "inputs-manifest.json")))
    exp = man.get("_file", {}).get("inputs.json.gz_sha256_uncompressed")
    if exp:
        assert hashlib.sha256(blob).hexdigest() == exp, f"{d} 快照校验失败"
    return json.loads(blob), exp


PICK = {
    "hk-timing-2026-11-30": {"yahoo_hsi_daily": "hsi", "em_2800_fqt0": "p2800_fqt0", "em_2800_fqt2": "p2800_fqt2",
                             "hkma_hibor_month_end": "hibor_me", "fred_tb3ms": "tb3ms"},
    "cn-us-allocation-2026-11-30": {"csi_h00300": "h00300", "yh_sp500tr": "sp500tr", "fred_dexchus": "dexchus",
                                    "fred_ir3tib01cnm156n": "cn3m"},
    "rotation-generalize-2026-11-30": {"em_000012": "bond000012", "em_au9999": "au9999", "yahoo_ndx": "ndx",
                                       "yahoo_qqq_close": "qqq_close", "yahoo_qqq_div": "qqq_div", "em_399606": "cyb399606"},
    "trend-offense-cn-2026-11-30": {"csi_000300": "i000300", "csi_000922": "i000922"},
    "ah-rotation-2026-11-30": {"fred_dexhkus": "dexhkus"},
}

if __name__ == "__main__":
    out, man = {}, {}
    for d, keys in PICK.items():
        j, sha = load(d)
        for k, new in keys.items():
            rows = j[k]
            out[new] = rows
            man[new] = {"from": f"docs/research/{d}/inputs.json.gz", "key": k, "source_sha256": sha, "rows": len(rows),
                        "first": rows[0][0], "last": rows[-1][0],
                        "sha256_rows": hashlib.sha256(json.dumps(rows, separators=(",", ":")).encode()).hexdigest()}
    blob = json.dumps(out, separators=(",", ":"), ensure_ascii=False).encode()
    with gzip.GzipFile(os.path.join(HERE, "inputs.json.gz"), "wb", mtime=0) as f:
        f.write(blob)
    man["_file"] = {"inputs.json.gz_sha256_uncompressed": hashlib.sha256(blob).hexdigest()}
    json.dump(man, open(os.path.join(HERE, "inputs-manifest.json"), "w"), ensure_ascii=False, indent=1)
    for k, v in man.items():
        if k != "_file":
            print(k, v["rows"], v["first"], v["last"], v["source_sha256"] is not None)
    print("ok", man["_file"])
