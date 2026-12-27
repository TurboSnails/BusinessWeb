"""Append the six explorations once. No holdout evaluations."""

from run324 import HERE, PREV, RULES

# isort: split
from panel184 import OLD, ROOT, guard, hashlib, json


def register():
    results = json.loads((HERE / "results.json").read_text())["results"]
    paths = [
        HERE / p
        for p in [
            "PLAN.md",
            "fetch324.py",
            "alerts.json.gz",
            "titles324.py",
            "run324.py",
        ]
    ]
    paths.extend(
        PREV / p
        for p in [
            "hkex.json.gz",
            "panel184.py",
            "account184.py",
            "run184.py",
            "events.csv",
        ]
    )
    paths.extend([OLD / "engine.py", ROOT / "research-py/factorlab/backtest.py"])
    source = hashlib.sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()
    cfg = {
        "market": "hk",
        "hold": 10,
        "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
    }
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("hk")
            if r.get("family") == "L324-hk-alerts"
        }
        for k in RULES:
            name = "L324_" + k
            params = {"rule": k}
            row = results[k]
            stats = {
                t: row[t]
                for t in [
                    "n",
                    "days",
                    "matched",
                    "matched_days",
                    "t",
                    "p",
                    "holm",
                    "watch",
                ]
            }
            stats.update(main=row["avg"]["main"], net=row["full"]["net0"])
            if name in prior:
                assert (
                    prior[name]["stats"] == stats
                    and prior[name]["source_hash"] == source
                )
                continue
            ledger.append(
                "hk",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": "L324-hk-alerts",
                    "motivation": "港股盈喜和盈利预警后的延续或反弹",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-324 旧史探索，港股幸存者偏差 B，六条均未达到观察条件。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
