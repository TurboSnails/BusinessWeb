"""Register the six L-212 exploratory rules, with fixed source hashes."""

import hashlib
import sys

from events212 import HERE, RULES, m, read
from news212 import R

# isort: split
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
        R / f
        for f in [
            "quotes209.py",
            "events209.py",
            "stats209.py",
            "trade209.py",
            "fetch209.py",
            "quotes.json.gz",
        ]
    ]
    files += sorted(
        p
        for p in HERE.iterdir()
        if p.suffix in {".json", ".gz", ".csv", ".py"}
        or p.name in {"PLAN.md", "CHECK.md"}
    )
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    results = read(HERE / "results.json")
    assert list(results) == RULES
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L212-cb-convert"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": 5,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L212_" + k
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
                    "family": "L212-cb-convert",
                    "motivation": "转股起始日前后五日，转股权可用和折价收窄能否带来转债净收益",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-212 六项转股起始日探索，历史已用。转债收盘模拟、相似券对照、负溢价和高平价子组。无独立留出。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
