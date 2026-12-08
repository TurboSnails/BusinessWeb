"""R17 数据体检（只看数据，不碰收益）。用法（research-py 目录）：
    PYTHONPATH=. uv run python ../docs/research/zhuli-footprint-2026-12-08/data_audit.py [sample]
输出：各数据集行数、起止、每年行数、关键字段非空率；sample 时另打印每个数据集随机 5 条（固定种子）供与巨潮公告人工核对。
"""
import sys

import numpy as np
import pandas as pd

from factorlab import store

D = store.market_dir("cn")
RNG = 20261208


def yearly(s: pd.Series) -> str:
    v = s.dropna().dt.year.value_counts().sort_index()
    return " ".join(f"{y}:{n}" for y, n in v.items())


def nonnull(df: pd.DataFrame, cols) -> str:
    return " ".join(f"{c}={df[c].notna().mean():.2f}" for c in cols if c in df)


def show(name, df, date_col, cols, sample_cols):
    print(f"\n## {name}: {len(df)} 行 {df['code'].nunique()} 只 {date_col} {df[date_col].min():%F}~{df[date_col].max():%F}")
    print("每年:", yearly(df[date_col]))
    print("非空:", nonnull(df, cols))
    if "sample" in sys.argv:
        print(df.sample(5, random_state=RNG)[[c for c in sample_cols if c in df]].to_string(index=False))


def main():
    f = D / "jgdy_event.parquet"
    if f.exists():
        ev = pd.read_parquet(f)
        show("机构调研（事件级）", ev, "ann_date", ["survey_start", "n_org", "n_fund", "way"],
             ["code", "name", "survey_start", "ann_date", "ann_lag_days", "n_org", "n_fund", "way"])
        lag = ev["ann_lag_days"]
        print("公告滞后（自然日）分位 10/50/90/99:", lag.quantile([.1, .5, .9, .99]).round(1).tolist(),
              " <0 占比", round(float((lag < 0).mean()), 4))
        ev["mkt"] = np.where(ev["code"].str[0] == "6", "沪", np.where(ev["code"].str[0].isin(["0", "3"]), "深", "其他"))
        print("按市场每年:", ev.groupby([ev["ann_date"].dt.year, "mkt"]).size().unstack(fill_value=0).to_string())
        if "is_source" in ev:
            print("is_source:", ev["is_source"].value_counts().to_dict())
    f = D / "seo.parquet"
    if f.exists():
        s = pd.read_parquet(f)
        show("增发", s, "issue_date", ["listing_date", "issue_price", "lockin_months", "price_vs_base_pct",
                                      "major_holder_ratio", "base_date_type"],
             ["code", "name", "seo_type", "issue_date", "listing_date", "issue_price", "lockin_period", "price_vs_base_pct",
              "major_holder_ratio"])
        print("类型:", s["seo_type"].value_counts().to_dict())
        print("基准日类型:", s.get("base_date_type", pd.Series(dtype=str)).value_counts().head(8).to_dict())
    f = D / "seo_plan.parquet"
    if f.exists():
        p = pd.read_parquet(f)
        show("定增预案（巨潮）", p, "ann_date", ["title"], ["code", "name", "ann_date", "title"])
    f = D / "lift_stage.parquet"
    if f.exists():
        l = pd.read_parquet(f)
        show("限售解禁", l, "free_date", ["free_type", "free_ratio_float"], ["code", "name", "free_date", "free_type", "free_ratio_float"])
        print("类型:", l["free_type"].value_counts().head(10).to_dict())
    f = D / "esop_ann.parquet"
    if f.exists():
        e = pd.read_parquet(f)
        show("员工持股公告", e, "ann_date", ["kind"], ["code", "name", "ann_date", "kind", "title"])
        print("分类:", e["kind"].value_counts().to_dict())
    f = D / "esop_event.parquet"
    if f.exists():
        e = pd.read_parquet(f)
        print("\n## 员工持股事件（正文解析）", len(e), "行；已解析", int(e["text_parsed"].fillna(False).sum()))
        for k in ("complete", "draft", "draft_summary"):
            x = e[e["kind"] == k]
            print(k, len(x), nonnull(x, ["avg_price", "shares", "amount", "lock_months", "stock_source", "fund_source"]))
    f = D / "incentive_ann.parquet"
    if f.exists():
        a = pd.read_parquet(f)
        show("股权激励公告（巨潮）", a, "ann_date", ["kind"], ["code", "name", "ann_date", "kind", "title"])
        print("分类:", a["kind"].value_counts().to_dict())
    f = D / "incentive_plan.parquet"
    if f.exists():
        p = pd.read_parquet(f)
        show("股权激励计划（东财）", p, "latest_ann_date", ["exercise_price", "initial_price", "grant_date", "way"],
             ["code", "name", "latest_ann_date", "grant_date", "way", "initial_price", "exercise_price", "plan_process"])


if __name__ == "__main__":
    main()
