"""Idempotent exploratory entries for the two predeclared groups."""

import hashlib
import sys

from convert227 import HERE, TERMS, J, m, read

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def main():
    files = sorted(
        x
        for x in HERE.iterdir()
        if x.suffix in {".py", ".csv", ".gz", ".json"}
        or x.name in ["PLAN.md", "COVERAGE.md"]
    )
    files.extend(
        [
            m.SNAP,
            m.NOTICE,
            TERMS,
            J / "events209.py",
            J / "quotes.json.gz",
            J / "fetch209.py",
            J.parent / "short-term-cb-index-2026-12-25/events207.py",
            J.parent / "short-term-newcb-audit-2026-12-25/market196.py",
        ]
    )
    files.extend(
        m.OLD / k
        for k in [
            "calendar.json",
            "later_calendar.json",
            "quotes.json.gz",
            "later_quotes.json.gz",
        ]
    )
    digest = hashlib.sha256()
    for p in files:
        digest.update(p.name.encode())
        digest.update(p.read_bytes())
    results = read(HERE / "results.json")
    assert set(results) == {"U", "O"}
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            x["factor"]: x
            for x in ledger.read("cn")
            if x.get("family") == "L227-conversion-sale"
        }
        for key, z in results.items():
            name = "L227_" + key
            params = {"rule": key}
            cfg = {
                "market": "cn",
                "hold": 1,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            stats = {
                "n": z["n"],
                "net": z["averages"]["net"],
                "bond_diff": z["tests"]["bond"]["mean"],
                "holm": z["holm"],
                "watch": z["watch"],
            }
            if name in prior:
                assert (
                    prior[name]["source_hash"] == digest.hexdigest()
                    and prior[name]["stats"] == stats
                )
                continue
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": "L227-conversion-sale",
                    "motivation": "转股期收盘折价、次开买债转股，再次开卖股，按前收正股涨停分组",
                    "source_hash": digest.hexdigest(),
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-227 两项探索，旧史，正股截至 2023-10。未核实实际申报，覆盖补算不参与判定。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    main()
