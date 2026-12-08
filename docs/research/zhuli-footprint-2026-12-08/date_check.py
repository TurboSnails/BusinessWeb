"""R17 公告日核对：每个数据集随机 5 条（固定种子），到巨潮公告检索里找对应公告，比日期。只看日期，不碰收益。
用法（research-py 目录）：PYTHONPATH=. uv run python ../docs/research/zhuli-footprint-2026-12-08/date_check.py <seo|jgdy>
"""
import sys
from datetime import timedelta

import pandas as pd

from factorlab import store
from factorlab.sources.cn_disclose import Log, cninfo_query

D = store.market_dir("cn")
LOG = Log("date-check")


def find(code: str, key: str, d0, d1):
    out = []
    for page in range(1, 6):
        j = cninfo_query(key, f"{d0:%F}", f"{d1:%F}", page, LOG)
        anns = j.get("announcements") or []
        out += [a for a in anns if str(a.get("secCode")) == code]
        if len(anns) < 30:
            break
    return [(pd.to_datetime(a["announcementTime"], unit="ms") + pd.Timedelta(8, "h")).date().isoformat() + " " +
            a["announcementTitle"].replace("<em>", "").replace("</em>", "")[:50] for a in out]


def main():
    what = sys.argv[1]
    if what == "seo":
        s = pd.read_parquet(D / "seo.parquet")
        s = s[(s["seo_type"] == "定向增发") & (s["issue_date"] < "2023-10-01")].sample(5, random_state=20261208)
        for r in s.itertuples():
            print(f"\n{r.code} {r.name} 发行日 {r.issue_date:%F} 上市日 {r.listing_date:%F} 锁定期 {r.lockin_period}")
            for k in ("上市公告书", "发行情况报告书"):
                for x in find(r.code, k, r.listing_date - timedelta(days=20), r.listing_date + timedelta(days=5)):
                    print("   ", x)
    else:
        ev = pd.read_parquet(D / "jgdy_event.parquet")
        ev = ev[ev["code"].str[:2].isin(["00", "30"]) & (ev["ann_date"] < "2023-10-01")].sample(5, random_state=20261208)
        for r in ev.itertuples():
            print(f"\n{r.code} {r.name} 调研 {r.survey_start:%F} 公告 {r.ann_date:%F} 方式 {r.way} 机构 {r.n_org}")
            for x in find(r.code, "投资者关系活动记录表", r.survey_start - timedelta(days=1), r.ann_date + timedelta(days=10)):
                print("   ", x)


if __name__ == "__main__":
    main()
