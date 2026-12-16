"""L-154：用 L-095 已审计的分红、份额折算表处理 L-088 不复权开收盘价。"""
import numpy as np
from run import build_P, etf_events


def prices(raw, code):
    bars = raw[code + '_fqt0']
    dates = [x[0] for x in bars]
    assert dates == sorted(set(dates))
    op, close = np.array([x[1:] for x in bars]).T
    divs, splits = etf_events(code, dates, op, close)
    # 数据只有开收盘，最高最低价不参与这两列的计算。
    ao, _, _, ac, _, _ = build_P(op, close, close, close, divs, splits)
    if code == '510500' and '2022-08-29' in dates:
        i = dates.index('2022-08-29')
        for adjusted, raw_px in [(ao, op), (ac, close)]:
            np.testing.assert_allclose(adjusted[i]/ac[i-1], raw_px[i]*1.1454/close[i-1], rtol=1e-10)
    return dates, ao, ac
