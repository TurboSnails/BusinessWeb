"""L-088 数据核对（预注册前运行）：只数行数、日期、缺口、与其他来源 / 旧快照的收盘不一致天数，不算任何收益。
用法：python3 -I data_check.py <本目录>  → data-check.json"""
import json, gzip, sys, os

D = sys.argv[1]
inp = json.load(gzip.open(os.path.join(D, "inputs.json.gz")))
old = json.load(open(os.path.join(D, "../etf-volume-2026-11-25/inputs.json")))
FAKE = {"2004-01-01", "2008-01-01", "2012-01-01", "2016-01-01", "2020-01-01", "2024-01-01"}
out = {}
cal = {r[0] for r in inp["csi_H00300"]}
for k, rows in inp.items():
    ds = [r[0] for r in rows]
    assert ds == sorted(set(ds)), k
    s = set(ds)
    lo = ds[0]
    out[k] = {"rows": len(rows), "first": ds[0], "last": ds[-1],
              "missing_vs_H00300": len([d for d in cal if d >= lo and d not in s]),
              "extra_vs_H00300": len([d for d in s if d not in cal and d >= "2004-12-31"])}


def cmp(a, b, tol):
    A = {r[0]: r[1] for r in a}
    B = {r[0]: r[1] for r in b}
    common = sorted(set(A) & set(B))
    bad = [d for d in common if abs(A[d] / B[d] - 1) > tol]
    return {"common": len(common), "mismatch_days": len(bad), "first_mismatches": bad[:5],
            "max_rel_diff": max(abs(A[d] / B[d] - 1) for d in common)}


out["cmp_399606_cnindex_vs_eastmoney"] = cmp(inp["cni_399606"], inp["em_399606"], 1e-4)
for code in ["000300", "000922"]:
    out[f"cmp_{code}_vs_L018"] = cmp([r for r in inp["csi_" + code] if r[0] >= "2004-12-31"],
                                     [r for r in old["timing"][code]["rows"] if r[0] not in FAKE], 1e-9)
for code in ["H00300", "H00905", "H00852", "H00993"]:
    out[f"cmp_{code}_vs_L018"] = cmp(inp["csi_" + code],
                                     [r for r in old["targets"][code]["rows"] if r[0] not in FAKE], 1e-9)
json.dump(out, open(os.path.join(D, "data-check.json"), "w"), ensure_ascii=False, indent=1)
print(json.dumps(out, ensure_ascii=False, indent=1))
