"""Register exactly six exploratory trades using factorlab's local ledger."""

import hashlib
import json
import sys

from limit282 import HERE, L209, ROOT, RULES, m

sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def main():
    files = [
        HERE / x
        for x in [
            "PLAN.md",
            "CHECK.md",
            "limit282.py",
            "stats282.py",
            "events.csv.gz",
            "results.json",
            "validation.json",
        ]
    ]
    files += [
        m.SNAP,
        m.NOTICE,
        L209 / "events209.py",
        L209 / "quotes.json.gz",
        HERE.parent / "short-term-cb-index-2026-12-25/events207.py",
        m.HERE / "market196.py",
    ]
    files += [
        m.OLD / (p + q)
        for p in ("", "later_")
        for q in ("quotes.json.gz", "calendar.json")
    ]
    digest = hashlib.sha256()
    for path in files:
        digest.update(path.name.encode())
        digest.update(path.read_bytes())
    results = json.loads((HERE / "results.json").read_text())["tests"]
    assert set(results) == set(RULES)
    ledger = guard.TrialLedger()
    family = "L282-cb-limit"
    with ledger.locked():
        old = {r["factor"]: r for r in ledger.read("cn") if r.get("family") == family}
        for key, z in results.items():
            label = "L282_" + key
            options = {"rule": key}
            cfg = {
                "market": "cn",
                "hold": int(key[1] == "O"),
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            stats = {
                "n": z["n"],
                "net": z["main"][0],
                "peer_diff": z["main"][1],
                "holm": z["holm"],
                "watch": z["observe"],
            }
            if label in old:
                assert (
                    old[label]["source_hash"] == digest.hexdigest()
                    and old[label]["stats"] == stats
                )
                continue
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": label,
                    "family": family,
                    "motivation": "正股封涨停时转股溢价变动、次开买债当日收或再次开卖",
                    "source_hash": digest.hexdigest(),
                    "params": options,
                    "params_hash": guard.stable_hash(options, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": label + "-" + guard.stable_hash([options, cfg]),
                    "stats": stats,
                    "note": "L-282 六个探索。正股及平仓截止 2023-10，季度预测只作归因，无独立留出。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    main()
