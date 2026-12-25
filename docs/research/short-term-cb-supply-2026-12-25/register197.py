"""Register the four fixed choices once. Mechanism slopes are descriptive."""

import hashlib
import json
import sys

from fetch197 import HERE, SNAP
from sibling197 import AUDIT, BOND, RULES

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    paths = [
        SNAP,
        AUDIT / "trades.json.gz",
        AUDIT / "account196.py",
        AUDIT / "market196.py",
    ]
    paths.extend(
        BOND / (pre + file)
        for pre in ["", "later_"]
        for file in ["calendar.json", "quotes.json.gz"]
    )
    paths.extend(
        sorted(
            p
            for p in HERE.iterdir()
            if p.is_file()
            and p.name not in {"RESULTS.md", "register197.py"}
            and p.suffix in {".py", ".gz", ".json", ".csv", ".md"}
        )
    )
    source = hashlib.sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()
    rows = json.loads((HERE / "results.json").read_text())["rules"]
    assert list(rows) == RULES
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L197-supply"
        }
        for key, row in rows.items():
            name = "L197_" + key
            stats = {s: row[s] for s in ["days", "fills", "holm", "watch"]}
            stats["net"] = row["avg"]["net"]
            stats["diff_siblings"] = row["siblings"]["mean"]
            stats["diff_size"] = row["size"]["mean"]
            if name in prior:
                assert (
                    prior[name]["stats"] == stats
                    and prior[name]["source_hash"] == source
                )
                continue
            cfg = {
                "market": "cn",
                "hold": 10,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            params = {"rule": key}
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": "L197-supply",
                    "motivation": "同日上市转债，按实际配售或包销择一，与同批其余券和最小发行额比较",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-197 四项历史探索，与 L-195、196 样本重合。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
