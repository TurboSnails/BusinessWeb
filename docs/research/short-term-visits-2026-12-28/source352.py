"""Export just the dated activity records, excluding annual summaries."""

import gzip
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
END = pd.Timestamp("2023-08-01")


def export():
    z = pd.read_parquet(
        HERE.parents[2] / "research-py/factor-data/cn/jgdy_event.parquet",
        columns=["code", "survey_start", "survey_end", "ann_date", "way", "is_source"],
        filters=[
            ("ann_date", "<", END),
            ("ann_date", ">=", pd.Timestamp("2014-01-01")),
            ("survey_start", "<", END),
            ("is_source", "==", "1"),
        ],
    )
    z = z[z.way.str.contains("业绩说明会", na=False)].sort_values(
        ["ann_date", "code", "survey_start", "way", "survey_end"]
    )
    (HERE / "briefings.csv.gz").write_bytes(
        gzip.compress(z.to_csv(index=False).encode(), mtime=0)
    )


if __name__ == "__main__":
    export()
