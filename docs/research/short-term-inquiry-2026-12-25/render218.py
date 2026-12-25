"""Build a standalone local viewer from audited titles and reaction dates."""

import pandas as pd

from audit218 import events
from fetch218 import HERE
from study218 import RULES


def render():
    df = events().merge(
        pd.read_csv(HERE / "timing.csv", dtype={"id": str, "code": str}),
        on=["code", "id", "date", "day"],
        validate="1:1",
    )
    df["diff"] = df.net - df.peer_net
    assert df.path.str.fullmatch(
        r"finalpage/[0-9-]+/(?:[0-9]+\.PDF|cninfo[0-9]+\.js)"
    ).all()
    payload = (
        df[
            [
                *RULES,
                *[
                    "code",
                    "date",
                    "clock",
                    "label",
                    "external",
                    "day",
                    "buy",
                    "gap",
                    "ret",
                    "net",
                    "diff",
                    "status",
                    "path",
                    "title",
                ],
            ]
        ]
        .to_json(orient="records", double_precision=15, force_ascii=False)
        .replace("<", r"\u003c")
    )
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template").read_text().replace("DATASET", payload)
    )


if __name__ == "__main__":
    render()
