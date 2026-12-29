"""Report the paired loss and concentration checks from the labkit trade table."""
import csv
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def summarize(rows):
    loss = sum(r["loss_cents"] for r in rows)
    out = dict(count=len(rows), holdLoss=loss/100)
    for field, key in (("saved_cents","original"), ("stress_saved_cents","stress")):
        saved = [r[field] for r in rows]
        out[key] = dict(
            reduced=sum(v > 0 for v in saved), unchanged=saved.count(0),
            worse=sum(v < 0 for v in saved), saved=sum(saved)/100,
            fraction=sum(saved)/loss if loss else None,
            excludingBest=(sum(saved)-max(saved))/100 if saved else None,
        )
    return out


def report(path):
    with path.open(encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    for r in rows:
        for key in ("peak_cents","loss_cents","saved_cents","stress_saved_cents"):
            r[key] = int(r[key])
        assert abs(r["saved_cents"]/r["peak_cents"] - float(r["net_ret"])) < 1e-12
    return dict(all=summarize(rows),
                deep=summarize([r for r in rows if r["loss_cents"]*100 >= r["peak_cents"]*3]),
                recent=summarize([r for r in rows if r["entry_date"] >= "2022-08-01"]),
                deepest=sorted(rows, key=lambda r: -r["loss_cents"]/r["peak_cents"])[:5],
                last=rows[-1])


if __name__ == "__main__":
    n = json.loads((HERE/"verdict.json").read_text())["run"]
    source = HERE/"runs"/str(n)/"trades.csv"
    (HERE/"summary.json").write_text(json.dumps(report(source), indent=2, allow_nan=False)+"\n")
