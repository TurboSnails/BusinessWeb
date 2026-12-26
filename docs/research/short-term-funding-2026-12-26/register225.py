"""Register the four L-225 exploratory rules, with fixed source hashes."""

import hashlib
import json
import sys

from attribution225 import HOUR
from events225 import FUNDS, HERE, C, D, R, X

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = sorted(
        p
        for p in HERE.iterdir()
        if p.suffix in {".json", ".gz", ".csv", ".py"} or p.name == "PLAN.md"
    )
    files.extend(
        [
            HERE / "CHECK.md",
            HERE / "PLACEBO.md",
            R / "rates.json.gz",
            R / "overnight.csv.gz",
            D / "cash.json.gz",
            X / "book223.py",
            C / "cash224.py",
            C / "overlay224.py",
            C / "balances.csv.gz",
            HOUR,
        ]
    )
    files.extend(D / (k + ".json.gz") for k in FUNDS)
    files.extend(
        HERE.parent / "short-term-newcb-2026-12-25" / f
        for f in ("quotes.json.gz", "later_quotes.json.gz")
    )
    files.extend(
        [
            HERE.parent / "short-term-newcb-audit-2026-12-25/trades.json.gz",
            HERE.parent / "short-term-cb-index-2026-12-25/orders.json.gz",
            HERE.parent / "short-term-cb-index-2026-12-25/events.csv",
            HERE.parent / "short-term-cb-book-2026-12-25/511380.csv",
        ]
    )
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    results = json.loads((HERE / "tests.json").read_text())["tests"]
    assert list(results) == [x + k for k in FUNDS for x in "SR"]
    books = json.loads((HERE / "accounts.json").read_text())["joint"]
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L225-funding-bond"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 5,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L225_" + k
            stats = {
                "n": r["base"]["n"],
                "net": r["base"]["net"],
                "cash_diff": r["base"]["A"]["mean"],
                "calendar_diff": r["base"]["B"]["mean"],
                "holm": r["base"]["holm"],
                "watch": books[k]["base"]["watch"],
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
                    "family": "L225-funding-bond",
                    "motivation": "交易所两市回购期限倒挂信号能否捕捉国债短线收益并减轻转债回撤",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-225 四项国债 ETF 五日探索，非独立验证。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
