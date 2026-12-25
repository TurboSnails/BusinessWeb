"""Register each intraday rule once as an exploratory trial."""

import hashlib
import sys

from data205 import HERE, PREV, RULES, data204, read

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [
        data204.data203.DAILY,
        data204.PREV / "data203.py",
        data204.STATS / "stats200.py",
        data204.TAPE,
    ]
    files += [PREV / f for f in ("data204.py", "trade204.py", "stats204.py")]
    files += [
        HERE / n
        for n in [
            "PLAN.md",
            "CHECKS.md",
            "PATH.md",
            "CLARIFY.md",
            "data205.py",
            "trade205.py",
            "stats205.py",
            "shuffle205.py",
            "path205.py",
            "verify205.py",
            "early.npz",
            "panel.csv.gz",
            "signals.json.gz",
            "events.csv.gz",
            "orders.json.gz",
            "accounts.json.gz",
            "raw_halt.json",
            "results.json",
            "attribution.json",
            "amounts.json.gz",
            "shuffle.json",
            "parts.json",
        ]
    ]
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    results = read(HERE / "results.json")
    assert list(results) == RULES
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L205-selloff"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 1,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L205_" + k
            stats = {
                "n": r["n"],
                "net": r["avg"]["net"],
                "diff_a": r["A"]["diff"],
                "diff_b": r["B"]["diff"],
                "holm": r["holm"],
                "watch": r["watch"],
            }
            if name in prior:
                assert (
                    prior[name]["source_hash"] == source
                    and prior[name]["stats"] == stats
                )
                continue
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": "L205-selloff",
                    "motivation": "宽基早盘相对急跌后的午后等待、回升和下跌成交占比",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-205 六项分钟探索，历史时段已经使用，未动个股锁箱。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
