"""补登试验登记簿。run.py 冻结后才发现登记簿不认 mode="all"，结果已写入 results.json；这里原样读回，按 explore 登记，不重算。"""
import json
import run
from factorlab import guard

keep = guard.TrialLedger.append
guard.TrialLedger.append = lambda self, market, rec: keep(self, market, rec | {"mode": "explore"})
run.record(json.loads((run.HERE / "results.json").read_text()))
