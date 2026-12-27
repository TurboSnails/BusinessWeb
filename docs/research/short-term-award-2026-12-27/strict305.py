"""Restricted issuer annual revenue diagnostic. No stock returns or price fields."""

import re

from titles305 import clean


def strict_ratio(text):
    s = clean(text)
    values = set()
    pattern = r"占(?:到|了)?(?:本公司|公司|上市公司|本上市公司)([^%,。;!?]{0,30}?)营业总?收入(?:金额|总额|合计|比例|比重|的|为|约|达|到|占比|是|:|,|\(|\)){0,10}([0-9]{1,3}(?:\.[0-9]{1,6})?)%"
    for match in re.finditer(pattern, s):
        term = match[1]
        if not re.search(
            r"20[0-9]{2}年|上年|上一年|上年度|上一个|最近一年|最近一期|经审计|去年",
            term,
        ):
            continue
        if re.search(
            "业务|产品|分部|子公司|同类|未经|季度|半年|同期|当年|累计|个月|行业|电网|境内|境外",
            term,
        ):
            continue
        context = re.split("[。;!?]", s[max(0, match.start() - 60) : match.start()])[-1]
        if not re.search("元|金额|中标|总价", context):
            continue
        if re.search(
            "累计|历年|历次|过往|往年|历史|去年中标|上次|上年度中标|过去|已签订",
            context,
        ):
            continue
        values.add(float(match[2]))
    return next(iter(values)) if len(values) == 1 else None
