"""Register each intraday rule once as an exploratory trial."""

import hashlib
import sys

from data206 import HERE, ORDERS, SIGNALS, md, read

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [
        SIGNALS,
        ORDERS,
        md.TAPE,
        md.data203.DAILY,
        md.PREV / "data203.py",
        md.STATS / "stats200.py",
    ]
    files += [md.HERE / f for f in ("data204.py", "trade204.py", "stats204.py")]
    files += [
        HERE / f
        for f in (
            "PLAN.md",
            "CHECKS.md",
            "DELAY.md",
            "QUEUE.md",
            "data206.py",
            "verify206.py",
            "execution206.py",
            "stats206.py",
            "checks206.py",
            "delay206.py",
            "queue206.py",
            "windows.npz",
            "core.json.gz",
            "orders.json.gz",
            "events.csv",
            "accounts.json.gz",
            "results.json",
            "checks.json",
            "quantity.csv",
            "delay.json",
            "queue.json",
        )
    ]
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    results = read(HERE / "results.json")
    assert results["n"] == 107
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L206-inventory"
        }
        for k, r in [("inventory", results)]:
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 0,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L206_" + k
            stats = {
                "n": r["n"],
                "net": r["avg"]["net"],
                "diff_a": r["A"]["diff"],
                "diff_b": r["B"]["diff"],
                "extra": r["accounts"]["base"]["extra"],
                "day_mark": read(HERE / "delay.json")["base"]["dollars"]["mark"],
                "watch": False,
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
                    "family": "L206-inventory",
                    "motivation": "宽基底仓做 T 能否兑现次日盘中反弹",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-206 一项底仓探索，已见 L-205 分段，历史时段已经使用，未动个股锁箱。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
