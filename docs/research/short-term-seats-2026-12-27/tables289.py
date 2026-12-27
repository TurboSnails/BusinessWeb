"""Offline, regenerate all supplementary tables from summary and reconciliations."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def load(k):
    return json.loads((ROOT / (k + ".json")).read_text())


def pp(x):
    return f"{x * 100:+.2f}".replace("-", "−")


def tables():
    r = load("results")
    a = load("audit")
    u = load("detail-audit")["stats"]
    lines = [
        "# L-289｜匹配、交易与对账明细",
        "",
        "[返回研究报告](RESULTS.md) · [切换形态和对照](viewer.html)",
        "",
        "## 哪些样本在比较？",
        "",
    ]
    for k, v in r["directions"].items():
        name = "昨阴缩量，今阳放量" if k == "P0" else "十日阴缩阳放"
        lines.extend(
            [
                f"### {name}",
                "",
                f"在符合基本阴阳结构的 {v['base']:,} 个股票日中，{v['hit']:,} 个命中。匹配前命中组、未命中组的机构净买占比分别为 {v['raw'][1]['inst']:.2%}、{v['raw'][0]['inst']:.2%}。主匹配用了 {v['main']['uniquePeers']:,} 个不同的未命中股票日，允许复用。",
                "",
                "|条件|匹配数|机构净买率|对照|差值|95% 区间|总榜净买率差|总榜买且机构卖占比差|",
                "|---|---:|---:|---:|---:|---:|---:|---:|",
            ]
        )
        for label, typ in [
            ("全部", "main"),
            ("沪市", "SH"),
            ("深市", "SZ"),
            ("2017 年前", "before"),
            ("2017 年起", "after"),
            ("再匹配总榜方向", "sameBoard"),
            ("形态截至前日", "previous"),
        ]:
            z = v[typ]
            p = z["inst"]
            l, h = p["ci"]
            lines.append(
                f"|{label}|{z['n']:,}|{p['hit']:.2%}|{p['control']:.2%}|{pp(p['delta'])}|{pp(l)} 至 {pp(h)}|{pp(z['board']['delta'])}|{pp(z['diverge']['delta'])}|"
            )
        lines.extend(
            [
                "",
                f"另排除本地成交额与总榜成交额相差超过 1% 的股票日并重配，匹配 {a[k]['n']:,} 次，机构净买率差 {pp(a[k]['delta'])} 个百分点。",
                "",
            ]
        )
    lines.extend(
        [
            "差值和区间单位为百分点。区间按命中月份为组有放回抽 4,999 次。重复对照、跨月的共同行情未完全控制，未对这些描述做多重检验。形态截至前日一行仍按上榜当天条件匹配。",
            "",
            "## 四组榜单交易",
            "",
            "第一位 P 代表总榜净买，N 代表总榜净卖，第二位是机构方向。未根据 K 线筛选。",
            "",
            "|组别|信号笔数|三对照完整|信号日数|未买到|超期估值|日等权毛均|日等权净均|成交笔胜率|Holm p|",
            "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
        ]
    )
    for k, z in r["results"].items():
        lines.append(
            f"|{k}|{z['signals']:,}|{z['n']:,}|{z['days']:,}|{z['no_fill']}|{z['stuck']}|{z['gross']:+.3%}|{z['net']:+.3%}|{z['win']:.2%}|{z['holm']:.4f}|"
        )
    lines.extend(
        [
            "",
            "净均减同日对照毛均，单位为百分点。前后段以 2017 年为界。去十日指按各对照去掉差值最高的十天。代码两组均已见历史。",
            "",
            "|组别|对照|主差|HAC t|前段|后段|去十日|双滑点|延后|等笔|代码两组|超期全损|",
            "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
        ]
    )
    for k, z in r["results"].items():
        for tag, ref in [
            ("市值与动量", "style"),
            ("行业", "industry"),
            ("涨幅与成交额", "tape"),
        ]:
            t = z[ref]
            lines.append(
                f"|{k}|{tag}|{pp(t['mean'])}|{t['t_hac']:.2f}|{pp(t['before'])}|{pp(t['after'])}|{pp(t['skip10'])}|{pp(t['double'])}|{pp(t['late'])}|{pp(t['weighted'])}|{pp(t['explore'])}／{pp(t['validate'])}|{pp(t['lost'])}|"
            )
    lines.extend(
        [
            "",
            "同一天同一总榜方向下，只取两类机构方向都出现且有三个完整对照的日子。先按各自股票等权，再按日等权，核查顺着机构买比买机构净卖股票是否表现更好。",
            "",
        ]
    )
    for k, name in [("P", "总榜净买"), ("N", "总榜净卖")]:
        t = a[k]
        lines.append(
            f"- {name}共 {t['common']:,} 天。机构净买组净均 {t['buy']:+.3%}，机构净卖组 {t['sell']:+.3%}，相差 {pp(t['diff'])} 个百分点。"
        )
    lines.extend(
        [
            "",
            "## 百万账户的执行损耗",
            "",
            "金额单位为元。每笔最多净值的 2%，不递补未成交单，不重复持有同一股票。账户按全部信号模拟，与上表匹配样本有别。",
            "",
            "|组别|委托|买入|期末持仓数|平均仓位|累计净利|年化|最大回撤|双滑点净利|延迟净利|",
            "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
        ]
    )
    for k, z in r["results"].items():
        t = z["account"]
        lines.append(
            f"|{k}|{t['counts']['orders']:,}|{t['counts']['buys']:,}|{t['end_positions']}|{t['mean_exposure']:.2%}|{t['net_profit']:+,.0f}|{t['cagr']:+.2%}|{t['maxdd']:.2%}|{z['doubleAccount']['net_profit']:+,.0f}|{z['lateAccount']['net_profit']:+,.0f}|"
        )
    lines.extend(
        [
            "",
            "## 席位明细和两张汇总表能否对得上？",
            "",
            f"每年六月首个交易日共 {u['lines']:,} 条原始明细，其中 {u['missing_side']:,} 条至少一侧为空，仅在明细对账时按零记，买减卖与净额不一致超过两分共 {u['invalid_net']} 条。按两表金额条件得到 {u['possible']} 个股票日，其中 {u['compared']} 个有双边明细。{u['withBoth']} 个股票日出现买卖榜疑似相同行，{u['withOrgBoth']} 个涉及机构专用。",
            "",
            "|汇总表|复原方法|金额误差超过两分|方向不同|",
            "|---|---|---:|---:|",
        ]
    )
    for side, name in [("board", "总榜"), ("org", "机构")]:
        for method, text in [
            ("union", "相同行合并"),
            ("direct", "两榜净额直接相加"),
            ("top", "买榜买入减卖榜卖出"),
        ]:
            prefix = side + "_" + method
            lines.append(
                f"|{name}|{text}|{u[prefix + '_mismatch']}|{u[prefix + '_direction']}|"
            )
    lines.extend(
        [
            "",
            "同一营业部标识、机构属性和买卖金额相同的记录，取两个榜出现次数中的较大值。相同金额不保证相同账户。明细与汇总来自同一供应商，抽查不能验证全部历史。",
            "",
        ]
    )
    return "\n".join(lines)


if __name__ == "__main__":
    (ROOT / "TABLES.md").write_text(tables())
