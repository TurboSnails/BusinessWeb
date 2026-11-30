# L-099 文献：动量轮动换一个池还灵不灵？回看期该多长？

日期：2026-11-30。L-092 已整理过社区版本与 A 股相关文献（`etf-rotation-cn-2026-11-30/LITERATURE.md`），本文只补「换池能不能推广」「回看期选择」「为什么短窗口在跨资产上可能有用」三件事。全文读过的标「全文」，只看了出版社 / RePEc 摘要的标「摘要」。

## 一、核心文献

| # | 文献 | 样本 | 核心结论 | 关于回看期 | 发表后 / 样本外 | 已知问题 |
|---|---|---|---|---|---|---|
| 1 | **Moskowitz, Ooi & Pedersen (2012)**，「Time series momentum」，*JFE* 104(2): 228–250（全文） | 58 个期货 / 远期（股指、债券、外汇、商品），1985–2009 | 58 个品种过去 12 个月收益都预测下月收益；约 1 年后部分反转 | 表 2 回看 / 持有 1–48 个月：≤ 12 个月都稳健；全资产最强 k = 12 / h = 1（t 6.61），k = 1 / h = 1 t 4.34；**股指期货 k = 1 / h = 1 只有 t 1.05（不显著，最弱格）**，债券 3.31、外汇 3.16、商品 2.44 | 见 #7 | 单个资产的可预测性被高估（#7） |
| 2 | **Hurst, Ooi & Pedersen (2017)**，「A Century of Evidence on Trend-Following Investing」，*Journal of Portfolio Management* 44(1)（全文；页码据印刷页推断） | 67 个市场，1880–2016 | 1 / 3 / 12 个月 TSMOM 等权、月度调仓、10% 目标波动，**每个十年都为正** | 三种回看各自每个十年都为正；信号晚一个月对短回看伤害最大 | 1880–1984 相对 MOP 是样本外；2008 年末至 2014 年中表现弱，作者归因于各市场相关性升高（「能押的独立趋势变少」），不是回看期问题 | 十年分段数字在图片表里，未能逐格核对 |
| 3 | **Asness, Moskowitz & Pedersen (2013)**，「Value and Momentum Everywhere」，*JF* 68(3): 929–985（全文） | 8 个市场 / 资产类别，约 1972–2011-07 | 价值与动量在各资产类别普遍存在，动量跨类别强相关 | 统一用 12−2（MOM2-12）；作者注明**股指期货与外汇「不跳过最近一个月时动量更强」**——个股以外，最近一个月是有信息的 | 文中未测发表后 | 截面动量，不是「每天挑第 1 名」 |
| 4 | **Novy-Marx (2012)**，「Is momentum really momentum?」，*JFE* 103(3): 429–453（摘要） | 美国个股为主，另测国际股指、商品、外汇 | 12–7 个月前的收益比 6–2 个月更能预测；摘要称在国际股指、商品、外汇上「结果类似」 | 支持中期，不支持最近 1 个月 | **Goyal & Wahal (2015)**，*JFQA* 50(6): 1237–1267：37 个非美国市场没有稳健的「回声」，美国的回声来自第 −2 个月的短期反转 | 与 #3、#6 的「最近一个月有用」相反，说明回看期结论依资产与样本而变 |
| 5 | **Baltas & Kosowski**，「Momentum Strategies in Futures Markets and Trend-Following Funds」（工作论文，EFMA 2012，全文）；「Demystifying Time-Series Momentum Strategies」（SSRN 2140091，2012 / 2019 修订，摘要） | 71 个期货，1974-12–2012-01，月 / 周 / 日三种调仓 | 三种频率之间相关性低，可互相分散；月度 12−1、周度 8−1、**日度 15−1（15 日回看）**证据最强 | 日度短回看在早期极强：1 日 / 1 日策略 1995 年前 t 11.91、夏普 2.63 | **1995 年后日度只剩 t 1.07、夏普 0.37；周、日度变弱，月度反而变强**；2008 年后表现弱归因于相关性升高 | 快信号衰减是最直接的警告 |
| 6 | **Levine & Pedersen (2016)**，「Which Trend Is Your Friend?」，*FAJ* 72(3): 51–66（全文） | 58 个品种，1985–2015-04，日度调仓 | 一般形式下 TSMOM 与均线交叉等价 | 夏普：22 日 0.97、66 日 1.20、260 日 1.45——**1 个月回看跨资产有效，但是三者最弱** | 均线交叉相对 TSMOM 组合无显著 α | — |
| 7 | **Huang, Li, Wang & Zhou (2020)**，「Time series momentum: Is it there?」，*JFE* 135(3): 774–794（摘要） | MOP 同类期货 | 逐个资产 12 → 1 个月几乎没有可预测性；合并 t 值过不了自助法临界值；TSMOM 利润与「按历史均值做多」差不多 | — | — | 好处可能来自「持有了长期上涨的资产」而不是择时——与 L-092 的 O4 / 平移安慰剂同一担心 |
| 8 | **Goulding, Harvey & Mazzoleni (2023)**，「Momentum Turning Points」，*JFE* 149(3): 378–406（2020-12 SSRN 稿全文；已发表版作者无 Garg） | 美国大盘 1969–2018，另测国际股市 | 慢（12 个月）与快（1 个月）信号在拐点处分歧；按状态调速（修正后变慢、反弹后变快）样本外有效 | 夏普：慢 0.41、快 0.34、一半一半 0.51；**2004–2018 慢 0.55、快 0.21**（附录） | 快信号近年变差 | 数字取自工作稿，正式版可能不同 |
| 9 | **Sullivan, Timmermann & White (1999)**，「Data-snooping, technical trading rule performance, and the bootstrap」，*JF* 54(5): 1647–1691（全文） | 道指日线 1897–1996，7,846 条规则 | White 现实检验：1897–1986 最好的规则即使校正挑选仍胜基准；**1987–1996 样本外最好规则「几乎没有价值」** | — | 挑规则后的样本外失效 | 本研究的核心担心：L-092 的规则 + 池是从很多写法里被挑出来的；判断要看「整个家族」 |
| 10 | **Shi & Zhou (2017)**，*Physica A* 483: 309–318（全文）；**Ham, Cho, Kim & Ryu (2019)**，*J. Futures Markets* 39(12): 1515–1528（摘要） | 上证综指、深证成指、沪深 300 1991–2015；中国商品期货 | A 股指数 1–12 个月短期动量、长期反转，作者称 A 股 TSMOM 比标普弱，日 / 周频率可能更重要；中国商品期货最好的是 1 个月回看 / 1 个月持有，动量持续比美国短 | 中国市场的动量周期偏短 | 小样本、单一市场 | 都不是「跨资产每天挑第 1 名」 |

另：**McLean & Pontiff (2016)**，*JF* 71(1): 5–32（发表后衰减约 58%）、**Harvey, Liu & Zhu (2016)**，*RFS* 29(1): 5–68（多重检验门槛），见 L-092 LITERATURE。Moskowitz & Grinblatt (1999) 行业动量 1 个月最强、Grundy & Martin (2001) 滞后一个月后不稳健——只见二手来源，不作证据。

## 二、开源项目 / 社区（补 L-092）

- L-092 列过的 10 个社区版本**资产池几乎都是「沪深 300 + 创业板 + 纳指 + 黄金」**，「10 年 N 倍」样本多从 2014–2020 年开始；唯一换了池的 GitHub JK-Xer/a-share-etf-momentum（12 只宽基 / 红利 / 黄金 / 国债 / 跨境，20 日涨幅、持前 2–3 名）年化约 21–22%，但用信号当日收盘成交（前视）。
- Allocate Smartly 公开描述的跨资产 TAA（GEM、DAA、VAA、ADM 等）几乎都用 1 / 3 / 6 / 12 个月混合、月度调仓；Accelerating Dual Momentum 用 1 / 3 / 6 个月平均，作者明确说偏短是为了更快转向。这些都是**月度、在美国 ETF 上**，没有「25 日、每天」的版本。
- Quantpedia 免费库「Asset Class Trend-Following」「Asset Class Momentum Rotational System」也是 10 个月均线 / 12 个月动量、月度。

## 三、对本研究的含义

1. **回看期**：文献的基准是 12 个月，1 / 3 / 12 混合在实务与长样本上最稳；单独 1 个月在跨资产上为正但最弱，在**股指上不显著**（MOP 表 2）。日度快信号 1995 年后明显衰减（Baltas & Kosowski），美国大盘快信号 2004 年后变差（Goulding 等）。所以 L-092 的「25 日最好」与主流文献相反，更可能是那个池、那段时间的特性——这正是要换池检验的理由。
2. **为什么短窗口在跨资产上「可能」更好**（只作为假说）：(a) 中国市场动量周期偏短（Shi & Zhou、Ham 等）；(b) AMP 注明股指 / 外汇最近一个月有信息；(c) 快信号在拐点处更快转向（Goulding 等），对 A 股这种大起大落的市场可能有用；(d) 不同频率互相分散（Baltas & Kosowski）。反方向：(e) 快信号成本高、近年衰减；(f) 股指上 1 个月 TSMOM 不显著。
3. **换池是最直接的检验**：STW 1999 与 Huang 等 2020 都指向同一问题——规则 / 池被挑过以后，历史好成绩大部分不能延续。L-092 规则一个参数不改，换到**事先写定**的池（美国同构池、A 股机械选池），再看所有可能的 4 只组合里原池排第几，就能区分「规则普遍有效」与「池挑得好」。
4. **对照必须含「持有池子本身」**（等权）：好处若只来自持有了长期上涨的资产，就不是轮动的功劳（Huang 等 2020）。

## 四、打开过的链接（文献核对）

- https://fairmodel.econ.yale.edu/ec439/jpde.pdf （MOP 2012）
- https://fairmodel.econ.yale.edu/ec439/hurst.pdf ；https://www.aqr.com/Insights/Research/Journal-Article/A-Century-of-Evidence-on-Trend-Following-Investing
- https://w4.stern.nyu.edu/facdir/lpederse/papers/ValMomEverywhere.pdf
- https://ideas.repec.org/a/eee/jfinec/v103y2012i3p429-453.html ；https://ideas.repec.org/a/cup/jfinqa/v50y2015i06p1237-1267_00.html
- https://efmaefm.org/0EFMAMEETINGS/EFMA%20ANNUAL%20MEETINGS/2012-Barcelona/papers/BK_MOMF_Full.pdf ；https://spiral.imperial.ac.uk/handle/10044/1/41472
- https://research-api.cbs.dk/ws/files/60084063/lasse_heje_pedersen_et_al_which_trend_is_your_friend_publishersversion.pdf
- https://econpapers.repec.org/RePEc:eee:jfinec:v:135:y:2020:i:3:p:774-794
- https://econpapers.repec.org/RePEc:eee:jfinec:v:149:y:2023:i:3:p:378-406
- https://econpapers.repec.org/RePEc:bla:jfinan:v:54:y:1999:i:5:p:1647-1691
- https://arxiv.org/pdf/1702.07374 （Shi & Zhou 2017）；https://ideas.repec.org/a/wly/jfutmk/v39y2019i12p1515-1528.html
