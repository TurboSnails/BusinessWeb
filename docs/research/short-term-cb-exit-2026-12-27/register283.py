"""Register exactly six exploratory trades using factorlab's local ledger."""

import hashlib
import json
import sys

from exit283 import EVENT, HERE, L282, RULES, m

ROOT = HERE.parents[2]
L209 = HERE.parent / "short-term-cb-decisions-2026-12-25"

sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def main():
    files = [
        HERE / x
        for x in [
            "PLAN.md",
            "CHECK.md",
            "exit283.py",
            "stats283.py",
            "events.json.gz",
            "books.json.gz",
            "results.json",
            "audit.json",
            "cross.json",
            "audit283.py",
            "vendor283.py",
            "vendor.json.gz",
        ]
    ]
    files += [
        EVENT,
        L282 / "limit282.py",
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
    results = json.loads((HERE / "results.json").read_text())
    assert set(results) == set(RULES)
    ledger = guard.TrialLedger()
    family = "L283-cb-exit"
    with ledger.locked():
        old = {r["factor"]: r for r in ledger.read("cn") if r.get("family") == family}
        for key, z in results.items():
            label = "L283_" + key
            options = {"rule": key}
            cfg = {
                "market": "cn",
                "hold": 0,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            stats = {
                "n": z["n"],
                "annual_increment": z["annual"],
                "peer_diff": z["stress"]["peer"],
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
                    "motivation": "月度转债持仓正股封板后暂卖，尾盘补回",
                    "source_hash": digest.hexdigest(),
                    "params": options,
                    "params_hash": guard.stable_hash(options, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": label + "-" + guard.stable_hash([options, cfg]),
                    "stats": stats,
                    "note": "L-283 六个探索。固定月度本金增益，截止 2023-10，无独立留出。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    main()
