"""七条主结果合起来做 Holm，并按 PLAN 的门槛判定。用法：python holm.py"""
import json
from common import HERE

IDS = ["S1", "S2", "S3", "S4", "S5", "M1", "M2"]


def load(mode):
    d = {}
    for part in ("short", "mid"):
        f = HERE / f"results-{part}-{mode}-main.json"
        d |= {k: v for k, v in json.loads(f.read_text()).items() if k in IDS} if f.exists() else {}
    return d


def main():
    ex, va = load("explore"), load("validate")
    p = {k: (ex[k].get("p_boot") if ex[k].get("p_boot") is not None else 1.0) for k in IDS}
    order, passed, alive = sorted(IDS, key=lambda k: p[k]), {}, True
    for r, k in enumerate(order):
        alive = alive and p[k] <= 0.05 / (len(IDS) - r)
        passed[k] = alive
    out = {}
    for k in IDS:
        s, v = ex[k], va.get(k, {})
        time_split = k in ("S3", "S5")
        seg = s.get("days_2seg", [0, 0])
        enough = s.get("n_days", 0) >= 30 and (time_split or min(seg) >= 10) and s.get("t_hac") is not None
        g = {"样本": enough, "主读数>0": s.get("mean", -1) > 0, "双倍滑点>0": s.get("ex2", -1) > 0, "t≥2.25": (s.get("t_hac") or -9) >= 2.25, "Holm": passed[k]}
        if not time_split:
            g["两段都>0"] = s.get("before2017", -1) > 0 and s.get("from2017", -1) > 0
        if k == "M1":
            g["对同仓位静态>0"] = s.get("ex_same", -1) > 0
        val = (v.get("t_hac") or -9) >= 2 and v.get("mean", -1) > 0 and (not time_split or v.get("n_days", 0) >= 10)
        verdict = "证据不足" if not enough else "通过探索筛选" if all(g.values()) and val else "探索过、验证没过" if all(g.values()) else "不通过"
        out[k] = {"p": p[k], "gates": g, "validate_ok": bool(val), "verdict": verdict}
        print(k, verdict, "没过:", [a for a, b in g.items() if not b], "验证", val)
    (HERE / "verdicts.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
