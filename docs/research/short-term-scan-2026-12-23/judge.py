"""L-161 判定：三条主检验合并 Holm，再逐项过门槛；写 verdicts.json，并把每个格子登记到 cn.jsonl。门槛见 PLAN.md 第三节。"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / "short-term-theme-2026-12-23")]
T_MIN, EDGE, ALPHA = 3.0, 0.0025, 0.05


def pos(s: dict, keys) -> bool:
    return all(s.get(k) is not None and s[k] > 0 for k in keys)


def strong(s: dict, floor=0.0) -> bool:
    return s["mean"] > 0 and s["mean"] >= floor and (s.get("t_hac") or -9) >= T_MIN


def holm(p: dict) -> dict:
    out, alive = {}, True
    for r, k in enumerate(sorted(p, key=p.get)):
        alive = alive and p[k] <= ALPHA / (len(p) - r)
        out[k] = alive
    return out


def gates(st: dict, cb: dict) -> tuple[dict, dict]:
    t, b, c = st["T1"], st["B"], cb["C"]
    val = lambda s: 1.0 if s.get("p_boot") is None else s["p_boot"]
    p = {"T1": max(val(t["near"]), val(t["low"])), "B": max(val(b["save"]), val(b["diff"])), "C": max(val(c["near"]), val(c["mid"]))}
    h = holm(p)
    same = ("slip2", "no2015", "before", "after", "no_top1", "exp", "val", "pooled")
    spans = ("2010–2016", "2017 起", "2018-08-20 起", "探索代码", "验证代码")
    g = {
        "T1": {"主对照：净差 ≥ 0.25 且 t ≥ 3": strong(t["near"], EDGE), "第二对照：净差 ≥ 0.25 且 t ≥ 3": strong(t["low"], EDGE), "自己扣费后 > 0": t["net"] > 0,
               "主对照各切面同号": pos(t["near"], same), "第二对照各切面同号": pos(t["low"], same), "同一批日子上主对照 > 0": t["near_on_low_days"]["mean"] > 0, "Holm": h["T1"]},
        "B": {"省下的 t ≥ 3": strong(b["save"]), "比上涨股多省 t ≥ 3": strong(b["diff"]), "省下的各段同号": all(b[k]["save"] > 0 for k in spans), "多省的各段同号": all(b[k]["diff"] > 0 for k in spans), "Holm": h["B"]},
        "C": {"主对照 t ≥ 3": strong(c["near"]), "第二对照 t ≥ 3": strong(c["mid"]), "自己扣费后 > 0": c["net"] > 0,
              "主对照各切面同号": pos(c["near"], ("before", "after", "exp", "val", "pooled")), "第二对照各切面同号": pos(c["mid"], ("before", "after", "exp", "val", "pooled")), "Holm": h["C"]},
    }
    return p, g


def verdict(k: str, g: dict, b: dict) -> str:
    """b：B 的结果。只有省下的够稳、上涨股等开盘也便宜、且两者差别测不出时，才说「哪天都该等开盘」。"""
    if all(g.values()):
        return "通过探索筛选"
    if k == "B" and g["省下的 t ≥ 3"] and g["省下的各段同号"] and b["save"]["p_boot"] <= ALPHA / 3 and (b["diff"].get("t_hac") or 0) < T_MIN and b["control"] > 0:
        return "只过第一项：哪天都该等开盘，没看出跌后更该等"
    return "不通过"


def register(st: dict, cb: dict) -> int:
    from common_scan import CODE, ROOT
    from factorlab.guard import TrialLedger, stable_hash
    src = hashlib.sha256("".join((ROOT / c).read_text() for c in CODE if c.endswith(".py")).encode()).hexdigest()
    rows = [(k, v, "primary") for k, v in (("T1", st["T1"]), ("B", st["B"]), ("C", cb["C"]))] + [(k, v, "report") for r in (st, cb) for k, v in r["report"].items()]
    for name, v, which in rows:
        pr, cfg = {"rule": name, "which": which}, {"engine": "L-159 engine.py / cb_signal.py", "control": "五特征最近邻加回归；转债为价格档 × 溢价档", "plan": "docs/research/short-term-scan-2026-12-23/PLAN.md"}
        TrialLedger().append("cn", {"event": "evaluate", "mode": "explore", "factor": f"L161_{name}", "family": "L161-scan", "motivation": "用户点名 2026-12-23：多研究短线策略", "source_hash": src, "params": pr, "params_hash": stable_hash(pr, 64),
                                    "config": cfg, "config_hash": stable_hash(cfg, 64), "trial_id": f"L161_{name}-{stable_hash([pr, cfg])}", "stats": json.loads(json.dumps(v, default=float)), "note": "docs/research/short-term-scan-2026-12-23/PLAN.md；全部为探索"})
    return len(rows)


def main() -> None:
    st, cb = (json.loads((HERE / f"results-{n}.json").read_text()) for n in ("stock", "cb"))
    assert st["tag"] == cb["tag"] != "BLIND"
    p, g = gates(st, cb)
    out = {k: {"p": p[k], "gates": g[k], "verdict": verdict(k, g[k], st["B"])} for k in g}
    (HERE / "verdicts.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
    for k, v in out.items():
        print(k, v["verdict"], f"p={v['p']:.4f}", "没过：", [a for a, b in v["gates"].items() if not b])
    if "--register" in sys.argv:
        print("已登记", register(st, cb), "格")


if __name__ == "__main__":
    main()
