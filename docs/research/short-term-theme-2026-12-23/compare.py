"""主实现对独立复算：净差 > 0.15 个百分点或 t 差 > 0.5 要查清。用法：python compare.py"""
import json
from common import HERE

R = json.loads((HERE / "replication/results.json").read_text())["results"]
for part, ids in (("short", ["S1", "S2", "S3", "S4", "S5"]), ("mid", ["M1", "M2"])):
    for mode in ("explore", "validate"):
        a = json.loads((HERE / f"results-{part}-{mode}-main.json").read_text())
        for k in ids:
            x, y = a[k], R[k][mode]
            d, t = (y["difference"] - x["mean"]) * 100, y["hac_t"] - x["t_hac"]
            print(f"{k} {mode:8s} 主 n{x['n']:6d} 天{x['n_days']:5d} 净 {x['net']*100:+.2f} 对照 {x['ctrl']*100:+.2f} 差 {x['mean']*100:+.2f} t {x['t_hac']:+.2f} | "
                  f"复算 n{y['participating']:6d} 天{y['signal_days']:5d} 净 {y['net']*100:+.2f} 对照 {y['control']*100:+.2f} 差 {y['difference']*100:+.2f} t {y['hac_t']:+.2f} | "
                  f"差距 {d:+.2f} / t {t:+.2f} {'要查' if abs(d) > .15 or abs(t) > .5 else 'ok'}")
