#!/usr/bin/env python3
"""L-149 → src/features/strategy-lab/data/dividend-lowvol.json（研究卡片 DividendLowvolStudy.tsx 读）。数字全部来自 results.json。"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
d = json.loads((HERE / "results.json").read_text())
P = lambda x: round(x * 100, 2)  # noqa: E731


def s(x):
    return {"cagr": P(x["cagr"]), "mdd": P(x["mdd"])}


out = {
    "ledger": "L-149", "asOf": d["asOf"], "end": d["end"],
    "windows": [{"name": w["name"], "from": w["d0"], "to": w["d1"], "LV": s(w["LV"]), "H": s(w["H"]), "DIV": s(w["DIV"]),
                 "dCagr": round(w["vsH"]["dCagr"], 2), "dMdd": round(w["vsH"]["dMdd"], 2), "pass": w["vsH"]["pass"]} for w in d["windows"]],
    "recon053": d["recon053"],
    "concentration": {k: {kk: P(vv) for kk, vv in v.items()} for k, v in d["concentration"].items()},
    "rolling": {k: {"n": v["n"], "beatCagr": round(v["beatCagr"] * 100), "shallowerMdd": round(v["shallowerMdd"] * 100),
                    "worst": {"from": v["worst"]["from"], "to": v["worst"]["to"], "lv": P(v["worst"]["lv"]), "h": P(v["worst"]["h"])}}
                for k, v in d["rolling"].items()},
    "segments": [{"name": x["name"], "from": x["from"], "to": x["to"], **{k: round(x[k] * 100, 1) for k in ("LV", "H", "DIV")}} for x in d["segments"]],
    "episodes": [{"peak": e["peak"], "trough": e["trough"], "recover": e["recover"], "dd": P(e["dd"])} for e in d["episodes"]],
    "yearly": [{"year": y["year"], "partial": y["partial"], **{k: round(y[k] * 100, 1) for k in ("LV", "H", "DIV")}} for y in d["yearly"]],
    "etf": {"from": d["etf"]["ETF"]["from"], "to": d["etf"]["ETF"]["to"], "ETF": s(d["etf"]["ETF"]), "LV": s(d["etf"]["LV"]), "H": s(d["etf"]["H"]),
            "gap": round(d["etf"]["gapPerYear"], 2), "gap2022": round(d["etf"]["since2022"]["gapPerYear"], 2),
            "yearly": [{"year": y["year"], "ETF": round(y["ETF"] * 100, 1), "LV": round(y["LV"] * 100, 1), "diff": round((y["ETF"] - y["LV"]) * 100, 2)} for y in d["etf"]["yearly"]]},
}
assert all(w["pass"] for w in out["windows"])
assert out["concentration"]["指数发布后"]["lvSwapped"] < out["concentration"]["指数发布后"]["h"]
p = ROOT / "src/features/strategy-lab/data/dividend-lowvol.json"
p.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(p, p.stat().st_size)
