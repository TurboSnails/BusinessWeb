"""Register each safe haven rule once as an exploratory trial."""

import hashlib
import sys

from data201 import BASE, BOND, HERE, QUOTES, read
from haven201 import RULES

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = (
        [QUOTES, BOND / "511260.json.gz", BOND / "cash.json.gz"]
        + [
            BASE / n
            for n in [
                "fetch200.py",
                "intraday200.py",
                "stats200.py",
                "bars.json.gz",
                "signals.json.gz",
            ]
        ]
        + [
            HERE / n
            for n in [
                "PLAN.md",
                "CHECKS.md",
                "data201.py",
                "haven201.py",
                "checks201.py",
                "assets.json.gz",
                "events.csv",
                "accounts.json.gz",
                "audit.json",
                "results.json",
                "checks.json",
            ]
        ]
    )
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    results = read(HERE / "results.json")
    assert list(results) == RULES
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r for r in ledger.read("cn") if r.get("family") == "L201-haven"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 0,
                "buy_time": "13:00",
                "sell_time": "14:00",
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L201_" + k.replace("+", "_high").replace("-", "_low")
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
                    "family": "L201-haven",
                    "motivation": "股票早盘下跌后黄金和国债ETF日内避险",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-201 六项日内探索，信号使用已测历史，未动个股锁箱。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
