"""Register the six L-209 exploratory rules, with fixed source hashes."""

import hashlib
import sys

from events209 import HERE, RULES, m, read
from quotes209 import SRC

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [
        m.SNAP,
        m.NOTICE,
        SRC / "events207.py",
        SRC / "pcf207.py",
        SRC.parent / "short-term-newcb-audit-2026-12-25/market196.py",
        SRC.parent / "short-term-cb-supply-2026-12-25/fetch197.py",
        SRC.parent / "short-term-gap-audit-2026-12-25/notices183.py",
    ]
    files += [
        m.OLD / f
        for f in [
            "calendar.json",
            "quotes.json.gz",
            "later_quotes.json.gz",
            "later_calendar.json",
        ]
    ]
    files += [
        HERE / f
        for f in [
            "PLAN.md",
            "MATCH.md",
            "TIMING.md",
            "PRICE.md",
            "quotes209.py",
            "fetch209.py",
            "events209.py",
            "audit209.py",
            "unique209.py",
            "trade209.py",
            "stats209.py",
            "tails209.py",
            "time209.py",
            "diagnose209.py",
            "prices_check209.py",
            "quotes.json.gz",
            "notices.json.gz",
            "data.json",
            "audit.json",
            "unique.json",
            "selection.csv",
            "orders.json.gz",
            "accounts.json.gz",
            "events.csv",
            "results.json",
            "index.json.gz",
            "timing.csv",
            "tails.json",
            "path.csv",
            "diagnosis.json",
            "prices.json",
            "check.csv",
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
            if r.get("family") == "L209-cb-decisions"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": int(k[-1]),
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L209_" + k
            stats = {
                "n": r["n"],
                "net": r["net"],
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
                    "family": "L209-cb-decisions",
                    "motivation": "转债不提前赎回、提议下修与不下修公告后开盘至隔日或五日",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-209 六项转债公告探索，历史已用。开盘跳空不计入收益，另查时间、延误和盈利集中度。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
