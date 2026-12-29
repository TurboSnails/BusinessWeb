"""Keep anonymous identifiers for exact within-stock fund name matches."""

import gzip
import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def clean(a):
    z = a[
        a.code.str.startswith(("00", "30", "60", "68"))
        & a.way.str.contains("特定对象调研|现场参观|实地调研|现场调研", na=False)
        & ~a.way.str.contains("电话|业绩说明会|线上|网络|视频", na=False)
    ].copy()
    z["name"] = z.org_name.str.strip().fillna("")
    z["end"] = z.survey_end.fillna(z.survey_start)
    z = z[
        ~z.name.isin(["", "--", "-", "未知", "其他", "无", "不详", "基金管理公司"])
        & z.end.between(z.survey_start, z.ann_date)
        & (z.ann_date - z.survey_start).dt.days.between(0, 5)
    ].copy()
    z = z.sort_values(
        ["ann_date", "code", "survey_start", "end", "name", "way"], kind="stable"
    )
    z["fund"] = pd.factorize(z.name)[0]
    z["revised"] = z.update_time.dt.normalize() > z.ann_date
    z["partial"] = z.fetch_mode.eq("num1+fund")
    return z[
        ["code", "survey_start", "end", "ann_date", "fund", "revised", "partial"]
    ].drop_duplicates()


def export():
    path = HERE.parents[2] / "research-py/factor-data/cn/jgdy_detail.parquet"
    raw = pd.read_parquet(
        path,
        columns=[
            "code",
            "survey_start",
            "survey_end",
            "ann_date",
            "way",
            "org_name",
            "update_time",
            "fetch_mode",
        ],
        filters=[
            ("is_source", "==", "1"),
            ("org_type", "==", "基金管理公司"),
            ("ann_date", ">=", pd.Timestamp("2014-01-01")),
            ("ann_date", "<", pd.Timestamp("2023-08-01")),
            ("survey_start", "<", pd.Timestamp("2023-08-01")),
        ],
    )
    z = clean(raw)
    (HERE / "visits.csv.gz").write_bytes(
        gzip.compress(z.to_csv(index=False).encode(), mtime=0)
    )
    stats = {
        "raw": len(raw),
        "clean": len(z),
        "names": z.fund.nunique(),
        "revised": int(z.revised.sum()),
        "partial": int(z.partial.sum()),
    }
    (HERE / "source.json").write_text(json.dumps(stats, indent=2) + "\n")
    print(stats)


if __name__ == "__main__":
    export()
