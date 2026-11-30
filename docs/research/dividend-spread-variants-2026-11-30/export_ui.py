"""把 L-109 结果整理成页面用的精简 JSON（只搬数字，不重算）。"""
import json
from pathlib import Path
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
e = json.loads((HERE / "erp-channel-results.json").read_text())
f = json.loads((HERE / "fuse-results.json").read_text())
lv = json.loads((HERE / "lv-fuse-results.json").read_text())
rp = json.loads((HERE / "lv-replay.json").read_text())
pick = lambda m: {"annual": m["annual"], "mdd": m.get("mdd", m.get("maxDrawdown"))}
S = ["HOLD", "MIX50", "TIMING", "S0", "S1", "S2", "S3", "S4", "S5"]
W = ["full", "from2011", "from2015", "from2020", "half1", "half2"]
out = {
    "study": "L-109", "forward": "L-110", "start": r["start"], "end": r["end"],
    "ds": {s: {w: pick(r["strategies"][s][w]) for w in W} for s in S},
    "dsCrash": {s: {k: v["total"] for k, v in r["crashes"][s].items()} for s in S},
    "robust": {s: {k: r["robust"][s][k] for k in ["user_goal", "D1", "D2", "D3", "beatsMIX50", "R1", "R2", "R3", "R3_p", "R5", "R6", "allDescriptive"]} for s in ["S0", "S1", "S2", "S3", "S4", "S5"]},
    "erp": {name: {w: pick(v[w]) for w in ["2011 起", "2015 起", "2020 起"]} for name, v in e["windows"].items()},
    "erpEvents": e["events"], "erpBase": e["baseRate"],
    "fuse": {name: {w: pick(v[w]) for w in ["2011 起", "2015 起", "2020 起", "2023 起"]} for name, v in f["windows"].items()},
    "lv": {name: {w: pick(v[w]) for w in ["2014 起", "2020 起", "2023 起", "前半 2014-01～2020-06", "后半 2020-07 起"]} for name, v in lv["windows"].items() if "年费" not in name and "成本" not in name},
    "lvCrash": {name: v for name, v in lv["crashes"].items()},
    "replay": rp["summary"],
}
dst = ROOT / "src/features/strategy-lab/data/dividend-spread-variants.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("写入", dst, dst.stat().st_size)
