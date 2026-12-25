"""Register each intraday rule once as an exploratory trial."""

import hashlib
import sys

from fetch200 import HERE, QUOTES, read
from intraday200 import RULES

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [QUOTES] + [
        HERE / n
        for n in [
            "PLAN.md",
            "CHECKS.md",
            "fetch200.py",
            "intraday200.py",
            "stats200.py",
            "checks200.py",
            "bars.json.gz",
            "books.json.gz",
            "signals.json.gz",
            "events.csv",
            "audit.json",
            "results.json",
            "checks.json",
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
            if r.get("family") == "L200-intraday"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 1,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L200_" + k.replace("+", "_high").replace("-", "_low")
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
                    "family": "L200-intraday",
                    "motivation": "五只宽基ETF首小时量价、午后买入与次日上午卖出",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-200 六项分时探索，历史时段已经使用，未动个股锁箱。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
