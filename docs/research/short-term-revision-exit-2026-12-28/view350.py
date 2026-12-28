"""Render every account decision, including the attempts without fills."""

import json
import re
from pathlib import Path

import pandas as pd

P = Path(__file__).resolve().parent


def main():
    tests = json.loads((P / "results.json").read_text())["tests"]
    cases = {k: v["cases"] for k, v in tests.items()}
    paths = (
        pd.read_csv(P / "eligibility.csv.gz", dtype={"id": str}).set_index("id").path
    )
    z = pd.read_csv(P / "orders.csv.gz", dtype={"code": str, "id": str})
    records = []
    for r in z[z["rank"] == 0].itertuples():
        link = paths.loc[r.id]
        assert re.fullmatch(r"finalpage/[0-9-]+/\d+\.[pP][dD][fF]", link)
        records.append(
            {
                "year": str(r.year),
                "code": r.code,
                "signal": r.day,
                "mode": r.mode,
                "url": "https://static.cninfo.com.cn/" + link,
                "C": r.increment,
                "E": r.increment + r.fundPnL,
                "sold": r.sold,
                "sellDate": r.sDate,
                "end": r.rebuyDate if r.sold else None,
                "status": "未能卖出"
                if not r.sold
                else "到期估值"
                if r.unrestored
                else "顺延买回"
                if r.rebuy > r.b
                else "按期买回",
            }
        )
    tpl = (P / "viewer.tpl").read_text()
    for key, data in [("DATA", cases), ("TRADES", records)]:
        assert tpl.count("__" + key + "__") == 1
        tpl = tpl.replace(
            "__" + key + "__",
            json.dumps(
                data, separators=(",", ":"), allow_nan=False, ensure_ascii=False
            ),
        )
    (P / "viewer.html").write_text(tpl)


if __name__ == "__main__":
    main()
