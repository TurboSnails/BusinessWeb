import os
D = os.path.dirname(os.path.abspath(__file__))

def scene(sun=True, birds=True, inline_sun=False):
    """卷首的山水：贴底的一条横幅（高度由 CSS 定），远山三层 + 雾 + 近坡；朱日是单独的圆，压在远山后面。"""
    s = ''
    if sun and not inline_sun:
        s += '<span class="ss-hero__sun" aria-hidden="true"></span>'
    if birds:
        s += '<svg class="ss-hero__birds" viewBox="0 0 90 60" aria-hidden="true"><g fill="none" stroke="#5F5C52" stroke-width="1.6" stroke-linecap="round"><path d="M30 30 q7 -7 14 0 q7 -7 14 0"/><path d="M66 10 q5 -5 10 0 q5 -5 10 0"/><path d="M4 50 q4 -4 8 0 q4 -4 8 0"/></g></svg>'
    s += '<svg class="ss-hero__scene" viewBox="0 150 1100 310" preserveAspectRatio="none" aria-hidden="true">'
    s += '<defs><linearGradient id="mist" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FAF6EE" stop-opacity="0"/><stop offset="1" stop-color="#FAF6EE" stop-opacity=".7"/></linearGradient></defs>'
    if inline_sun:
        s += '<circle cx="800" cy="236" r="46" fill="#C4503F" opacity=".9"/>'
    s += '<path d="M0 300 C50 292 90 250 140 252 C185 254 215 214 270 200 C320 188 350 226 400 230 C455 234 500 170 566 156 C612 146 640 186 690 196 C744 207 790 236 850 226 C915 215 955 168 1010 172 C1050 175 1080 196 1100 204 L1100 460 L0 460Z" fill="#C4CDBF" opacity=".62"/>'
    s += '<rect x="0" y="230" width="1100" height="90" fill="url(#mist)"/>'
    s += '<path d="M0 340 C70 318 120 292 190 300 C250 307 290 272 350 266 C420 259 460 306 530 304 C600 302 640 262 710 268 C770 273 800 310 870 304 C940 298 990 270 1050 276 C1075 278 1090 284 1100 288 L1100 460 L0 460Z" fill="#8FA493" opacity=".7"/>'
    s += '<rect x="0" y="300" width="1100" height="70" fill="url(#mist)" opacity=".8"/>'
    s += '<path d="M0 392 C90 362 170 380 260 366 C350 352 420 388 520 374 C620 360 690 392 790 378 C890 364 980 388 1100 366 L1100 460 L0 460Z" fill="#56705F" opacity=".9"/>'
    s += '<path d="M0 428 C140 404 260 432 400 418 C540 404 640 436 780 422 C900 410 1000 432 1100 416 L1100 460 L0 460Z" fill="#2C4236"/>'
    s += '</svg>'
    return s

NAV = ['首页', '投资', 'AI实验室', '博客', '知识图谱', '自由之路', '关于']
PAGES = [('home', '首页'), ('invest', '投资'), ('ai', 'AI实验室'), ('blog', '博客'), ('knowledge', '知识图谱')]

def page(key, on, body):
    nav = ''.join(f'<span class="{"on" if n == on else ""}">{n}</span>' for n in NAV)
    sw = ''.join(f'<a href="{k}.html" class="{"on" if k == key else ""}">{t}</a>' for k, t in PAGES)
    html = f'''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>山水册页 · {on}</title><link rel="stylesheet" href="shanshui.css"></head><body>
<div class="container">
<nav class="mock-nav"><span class="brand">Live <i>不盯盘 · 不预测</i></span>{nav}<span class="search">搜索 ⌘K</span></nav>
{body}
</div>
<div class="mock-sw">{sw}</div>
<script src="https://unpkg.com/lucide@0.469.0/dist/umd/lucide.min.js"></script><script>lucide.createIcons()</script>
</body></html>'''
    open(os.path.join(D, key + '.html'), 'w').write(html)

def ic(name): return f'<i data-lucide="{name}"></i>'

def entry(icon, title, desc, tabs=None, main=False, count=None):
    t = ''
    if tabs:
        t = '<span class="ss-entry__tabs">' + ''.join(f'<a>{x}</a>' for x in tabs) + '</span>'
    c = f'<span class="ss-entry__count">{count}</span>' if count else ''
    return f'<li class="{"ss-grid__wide" if main else ""}"><div class="ss-entry{" ss-entry--main" if main else ""}"><span class="ss-entry__icon">{ic(icon)}</span><span><a class="ss-entry__title">{title}{c}</a><span class="ss-entry__desc">{desc}</span>{t}</span></div></li>'

def head(title, aside='', more='', no=''):
    n = f'<span class="ss-h__no">{no}</span>' if no else ''
    a = f'<p>{aside}</p>' if aside else ''
    m = f'<a class="ss-h__more">{more}</a>' if more else ''
    return f'<div class="ss-h{" ss-h--no" if no else ""}"><h2>{n}{title}</h2>{a}{m}</div>'

# ---------- 首页 ----------
home = f'''
<header class="ss-hero">
  {scene()}
  <div class="ss-hero__couplet" aria-hidden="true"><span>不盯盘</span><span>不预测</span><span class="ss-stamp">正念投资</span></div>
  <p class="ss-hero__date">十二月十五日 · 星期二 · 大雪第九天</p>
  <h1 class="ss-hero__title">中午好。</h1>
  <p class="ss-hero__line">吃饭的时候不看盘，是这个站最想帮你养成的习惯。</p>
  <p class="ss-hero__intro">这里是我用规则做投资的笔记本：研究写在明处，结论好坏都留着。</p>
  <div class="ss-hero__acts"><a class="ss-btn ss-btn--primary">第一次来？从这里开始 {ic("arrow-right")}</a><span class="ss-search">{ic("search")} 想找什么？页面、文章、公司都能搜 <kbd>⌘K</kbd></span></div>
</header>

<section class="ss-focus ss-section" style="margin-top:20px">
  <div class="ss-focus__head"><h2>这个月，规则这样说</h2><p>每个月照读数做一次，其余时间不看盘。</p><a class="ss-focus__more">每条规则的读数和代价 →</a></div>
  <ol class="ss-rules">
    <li class="ss-rule ss-rule--rest"><span class="ss-rule__no">一</span><span class="ss-rule__name">美股股票比例</span><p class="ss-rule__todo">不用动</p></li>
    <li class="ss-rule"><span class="ss-rule__no">二</span><span class="ss-rule__name">可转债双低</span><p class="ss-rule__todo">想开始就分两三个月买进，总额不超过总资金 5%–10%；每月按操作指南换仓</p></li>
    <li class="ss-rule"><span class="ss-rule__no">三</span><span class="ss-rule__name">管理期货 / 谷底回补</span><p class="ss-rule__todo">买管理期货约 $24,000：DBMF、KMLM 各一半（现金不够，钱从哪来要你定）</p></li>
    <li class="ss-rule"><span class="ss-rule__no">四</span><span class="ss-rule__name">A 股 ETF 择时</span><p class="ss-rule__todo">现在是熊市，规则不开新仓；已经在持有的 3 只拿到死叉再卖</p></li>
  </ol>
</section>

<section class="ss-section">
  {head('我最近在研究', '每条都先写好规则再看结果，不通过的也照实留着。', '全部研究 →')}
  <ul class="ss-grid ss-grid--3">
    <li><a class="ss-card ss-studycard"><span class="ss-studycard__top"><time class="ss-day"><b>14</b>十二月</time><span class="ss-seal">不通过</span></span><span class="ss-study__title">Shibor「看方向」成长 / 红利轮动：视频里十年四倍，拉长看还灵吗？</span></a></li>
    <li><a class="ss-card ss-studycard"><span class="ss-studycard__top"><time class="ss-day"><b>08</b>十二月</time><span class="ss-seal">不通过</span></span><span class="ss-study__title">看得见成本和锁定期的主力：跟着机构调研、定增、员工持股买，能不能吃到肉？</span></a></li>
    <li><a class="ss-card ss-studycard"><span class="ss-studycard__top"><time class="ss-day"><b>08</b>十二月</time><span class="ss-seal">不通过</span></span><span class="ss-study__title">主力痕迹：盘口和公开数据里，能不能读出主力意图、跟着买还赚钱？</span></a></li>
  </ul>
</section>

<section class="ss-section">
  {head('常用工具', '', '看最新评级复盘 →')}
  <ul class="ss-grid ss-grid--5 ss-home-tools">
    {entry('chart-line','综合策略','仓位怎么定')}{entry('list-checks','候选池','候选与研究筛出')}{entry('building-2','公司研究','公司库与个股')}{entry('calculator','估值工作台','六法三情景')}{entry('chart-line','DCF','一键估算')}
    {entry('grid-3x3','网格交易','A 股 / ETF 回测')}{entry('thermometer','观察盘','宏观、全球、A 股')}{entry('network','知识图谱','笔记关系')}{entry('flower-2','全站蒲公英','搜索全站')}{entry('book-marked','我的书','《正念投资》')}
  </ul>
</section>

<section class="ss-book ss-section">
  <div class="ss-book__cover"><span>正念投资</span></div>
  <div><small>我写的一本书</small><h2>《正念投资》</h2><p>不盯盘、不预测的普通人投资方法。这个站上的规则、工具和研究，都是从这本书里长出来的。</p>
  <div class="ss-hero__acts"><a class="ss-btn ss-btn--primary">开始阅读 {ic("arrow-right")}</a><a class="ss-btn ss-btn--ghost">看目录</a><a class="ss-btn ss-btn--ghost">不懂投资？从这里开始</a></div></div>
</section>

<section class="ss-section">
  {head('四个去处')}
  <div class="ss-grid">
    <a class="ss-card ss-door"><h3>投资{ic("arrow-right")}</h3><p>规则、观察盘、候选池与工具。普通人用规则代替盯盘。</p><span class="ss-door__mark">守</span></a>
    <a class="ss-card ss-door"><h3>AI实验室{ic("arrow-right")}</h3><p>把书里的框架做成小产品，边学边做。</p><span class="ss-door__mark">试</span></a>
    <a class="ss-card ss-door"><h3>自由之路{ic("arrow-right")}</h3><p>不辞职经营一人公司，向着远方的自由生活前行。</p><span class="ss-door__mark">行</span></a>
    <a class="ss-card ss-door"><h3>博客{ic("arrow-right")}</h3><p>投资、AI 与自由生活的实践笔记。把思考写下来。</p><span class="ss-door__mark">记</span></a>
  </div>
</section>
<p class="ss-sign">—— Live · 十二月十五日</p>
'''
page('home', '首页', home)

# ---------- 投资 ----------
invest = f'''
<div class="ss-top">
  <header class="ss-hero ss-hero--sub">
    {scene(sun=True, birds=False)}
    <h1 class="ss-hero__title">投资<span class="ss-stamp" aria-hidden="true">守正</span></h1>
    <p class="ss-hero__line">按五件事用：管组合、看今天、研究公司、定候选、核估值。</p>
    <p class="ss-hero__hand">我自己每个月只打开「我的策略」那一页，照四条规则做一次。其余的不用急着看完。</p>
  </header>
  <section class="ss-focus ss-focus--side">
    <p class="ss-focus__kicker">今天做什么</p>
    <a class="ss-focus__big">综合策略 {ic("arrow-right")}</a>
    <p class="ss-focus__desc">仓位怎么定，一页给结论。到检查日看这一页就够。</p>
    <div class="ss-focus__links"><a class="ss-pill ss-pill--solid">我的策略</a><a class="ss-pill">查一家公司</a><a class="ss-pill">复查我的候选（本机 6 家）</a><a class="ss-pill">第一次来？从这里开始</a></div>
  </section>
</div>
<nav class="ss-steps"><a><b>一</b>我的组合</a><a><b>二</b>今天做什么</a><a><b>三</b>研究一家公司</a><a><b>四</b>候选与决策</a><a><b>五</b>估值与工具</a></nav>
<a class="ss-strip">{ic("book-open")}<span class="ss-strip__label">先读书</span><b>《正念投资》全文与目录</b><span class="ss-strip__go">去读 →</span></a>

<section class="ss-section">
  {head('我的组合', '你的持仓、仓位与检查日，只存在本机。', no='一')}
  <ul class="ss-grid">
    {entry('calendar-check','我的计划与持仓','预算、配置类别、研究持仓与检查日；组合视图看币种与市场敞口', main=True)}
    {entry('list-checks','我的策略','这个月要做什么')}
    {entry('clipboard-check','复盘：还要补什么','改进清单与待拍板')}
  </ul>
  <details class="ss-fold"><summary>其余 2 项 {ic("chevron-down")}</summary></details>
</section>

<section class="ss-section">
  {head('今天做什么', '到检查日看一眼综合策略的结论就够。', no='二')}
  <ul class="ss-grid">
    {entry('compass','综合策略','结论在前，环境读数作页签', tabs=['观察盘','宏观攻守','市场雷达','宏观温度','预测市场','全球行情','宏观大师'], main=True)}
    {entry('train-front','Train 策略','ETF 观察池、复盘与网格', tabs=['长历史回测'])}
    {entry('activity','牛熊周期','按周 / 月复核五大指数的六维证据')}
  </ul>
  <details class="ss-fold"><summary>盘面细节（先别开）· 3 项 {ic("chevron-down")}</summary></details>
</section>

<section class="ss-section">
  {head('研究一家公司', '从公司库查起，按产业格局看清生意。', no='三')}
  <ul class="ss-grid">
    {entry('building-2','公司研究','公司库与个股查询', main=True)}
    {entry('factory','产业格局','行业结构、龙头与格局')}
    {entry('rocket','主题研究','按主题看产业链与公司', tabs=['叙事引擎'])}
    {entry('trending-up','AI Token 与产业链','产业链数据与投资建议')}
    {entry('chart-line','美股数据中心','个股、异动、期权与资金一处看')}
    {entry('landmark','国家队持仓','汇金证金社保持仓变化')}
  </ul>
</section>

<section class="ss-section">
  {head('候选与决策', '研究筛出的和自己挑的放一起跟踪。', no='四')}
  <ul class="ss-grid">
    {entry('list-checks','我的候选池','排序、写备注和决策记录、云同步；每家一键进入估值、DCF、网格', main=True, count='6 家')}
    {entry('filter','研究筛出','按情景盈亏比筛的研究公司')}
    {entry('radar','机会雷达','价值回归与快速增长短名单')}
    {entry('calendar','财报日历','财报日、预期与待验证')}
  </ul>
</section>

<section class="ss-section">
  {head('估值与工具', '估值看贵不贵，网格管节奏，ETF 选品查基金。', no='五')}
  <ul class="ss-grid">
    {entry('calculator','公司估值','DCF、估值工作台、综合估值', tabs=['估值工作台','综合估值'], main=True)}
    {entry('chart-line','指数估值','宽基分位、伯格预期与全景', tabs=['伯格预期','指数全景'])}
    {entry('pie-chart','ETF 选品','类型、清单、美股科技、债基', tabs=['A 股 ETF 清单','美股科技 ETF','ETF 笔记'])}
    {entry('grid-3x3','网格交易','A 股 / ETF 网格回测')}
  </ul>
  <details class="ss-fold"><summary>其余 1 项 {ic("chevron-down")}</summary></details>
</section>

<section class="ss-appendix">
  <h2>另册</h2><p>研究记录和参照页，不影响当下怎么做。</p>
  <div class="ss-row"><b>中线题材</b><span class="ss-chips">{"".join(f'<a class="ss-chip">{x}</a>' for x in ['AI 主题','定制抗癌','智能驾驶','智能机器人','中国半导体突破','创新药出海'])}</span></div>
  <div class="ss-row"><b>研究与检验</b><span class="ss-chips">{"".join(f'<a class="ss-chip">{x}</a>' for x in ['策略说明书','研究中','通过检验','因子实验室','基本面量化','熊市期权策略对比','可转债双低 · 操作指南'])}</span></div>
  <div class="ss-row"><b>实验观察</b><span class="ss-chips">{"".join(f'<a class="ss-chip">{x}</a>' for x in ['ETF 资金流','ETF 主升浪','行业观察池','创业板择时名单','沪深300择时名单','三方案回测','择时实验','组合再平衡回测'])}</span></div>
  <div class="ss-row"><b>三方平台</b><span class="ss-chips">{"".join(f'<a class="ss-chip">{x}</a>' for x in ['开盘啦','同花顺','今天几星'])}</span></div>
  <div class="ss-row"><b>相关</b><span class="ss-chips"><a class="ss-chip">AI 投研 Skills</a></span></div>
</section>
<details class="ss-fold" style="margin-top:20px"><summary>已舍弃 {ic("chevron-down")}</summary></details>
<p class="ss-sign">&nbsp;</p>
'''
page('invest', '投资', invest)

# ---------- AI 实验室 ----------
def dcard(title, reason, status, fit, hrs, on=False):
    stars = '★' * fit + '☆' * (5 - fit)
    return f'<li><a class="ss-card ss-dir{" ss-dir--on" if on else ""}"><h3>{title}</h3><p>{reason}</p><span class="ss-dir__meta"><span class="ss-status{" ss-status--on" if on else ""}">{status}</span><span class="ss-dir__stars">{stars}</span><span class="ss-dir__time">每周 {hrs}h</span></span></a></li>'

ai = f'''
<div class="ss-top">
  <header class="ss-hero ss-hero--sub">
    {scene(sun=True, birds=False)}
    <h1 class="ss-hero__title">AI实验室<span class="ss-stamp" aria-hidden="true">试作</span></h1>
    <p class="ss-hero__line">一个程序员的第二曲线：每个方向都当成一次公开实验。</p>
    <p class="ss-hero__hand">作品 4 · 进行中 3 · 已停止 0。停掉的我也留着，写明为什么停。</p>
  </header>
  <section class="ss-focus ss-focus--side">
    <p class="ss-focus__kicker">已经做出来的</p>
    <ul class="ss-works">
      <li><a class="ss-work"><b>AI Skills 工具库</b><small>开发团队、投资分析、视频与写作 Skills，可下载</small>{ic("arrow-right")}</a></li>
      <li><a class="ss-work"><b>公司估值</b><small>六方法三情景估值与报告导出</small>{ic("arrow-right")}</a></li>
      <li><a class="ss-work"><b>网格交易</b><small>ETF / 个股网格模拟、回测与记录</small>{ic("arrow-right")}</a></li>
      <li><a class="ss-work"><b>这个网站</b><small>用 React 自己搭的个人站</small>{ic("arrow-right")}</a></li>
    </ul>
  </section>
</div>
<nav class="ss-steps"><a>推荐方向</a><a>Skills 与工具</a><a>学习计划</a><a>商业原理</a><a>试问 AI</a><a>实验规则</a></nav>

<section class="ss-section">
  {head('推荐方向', '按匹配度排列，点开看假设与日志。')}
  <ul class="ss-grid ss-grid--3">
    {dcard('AI Skills 工具库','开发团队与投资 Skill 已可下载，先自用再公开分享','进行中',5,3,True)}
    {dcard('独立产品开发','程序员本行，第一个产品从书里长出来','进行中',5,4,True)}
    {dcard('免费在线工具','做一次长期获客，和书互相引流','进行中',4,2,True)}
    {dcard('数字商品','无库存、几乎不用客服','未开始',4,2)}
    {dcard('博客','沉淀自己的读者，也整理思路','未开始',4,2)}
    {dcard('垂直图片工具 · 按次收费','从商品图或宠物纪念画切入，先验证付费与单笔利润','未开始',3,2)}
    {dcard('家庭财务体检小程序','复用财务内容与开发能力，先验证需求','未开始',3,2)}
    {dcard('Newsletter','读者归自己，等有读者再开','计划中',3,1)}
    {dcard('视频','曝光大但很耗时，先做录屏 + 字幕','未开始',3,2)}
  </ul>
  <details class="ss-fold"><summary>不推荐（3）{ic("chevron-down")}</summary></details>
</section>

<section class="ss-section">
  {head('可下载的 Skills 与工具')}
  <div class="ss-grid ss-grid--2">
    <article class="ss-card ss-tool"><span class="ss-tool__tag">开发协作 Skill</span><h3>Orca 开发团队 dev-team</h3><p class="ss-tool__scope">Android · Web 前端 · 后端 · 全栈协作</p><p>在 Orca 中用一个管理入口，协调 Codex、Claude、Kimi 等执行器，按平台拆解任务、派工、审查与验收。</p><div class="ss-tool__acts"><a class="ss-btn ss-btn--primary ss-btn--sm">{ic("download")} 下载 dev-team ZIP</a><a>使用说明</a><a>全部 Skills</a></div></article>
    <article class="ss-card ss-tool"><span class="ss-tool__tag">Chrome 扩展</span><h3>Suno 音乐下载器</h3><p class="ss-tool__scope">suno.com · 当前歌曲导出台 · M4A / MP3</p><p>Suno 现在播的是加密流，普通抓包只能拿到密文。这个扩展挂在播放器已解密的分片上，攒满后导出。</p><div class="ss-tool__acts"><a class="ss-btn ss-btn--primary ss-btn--sm">{ic("download")} 下载扩展 ZIP</a><a>免费工具方向</a></div></article>
  </div>
</section>

<section class="ss-section">
  {head('学习计划')}
  <a class="ss-card ss-banner"><span class="ss-entry__icon">{ic("graduation-cap")}</span><span><b>AI 全栈 8 周学习路线</b><small>56 天，围绕一个 AI SaaS 边学边做。查看完整计划、标记学习进度、下载原文。</small></span><span class="ss-btn ss-btn--ghost ss-btn--sm">进入学习计划 →</span></a>
</section>

<section class="ss-section">
  {head('商业原理', '我为什么这样做')}
  <blockquote class="ss-quote">用自己的投资方法做成别人也能用的工具和内容：书建立信任，工具带来使用，可重复交付的小产品带来收入。</blockquote>
  <p style="margin:16px 0 0;max-width:40em"><strong>只盯一个数：</strong>每月自愿回来使用的真实用户数（排除自己和亲友）。</p>
  <details class="ss-fold"><summary>展开商业原理全文（本钱、收入路径、三层结构、六条规矩、逐关验证）{ic("chevron-down")}</summary></details>
</section>

<section class="ss-section">
  {head('试问 AI')}
  <div class="ss-card ss-banner"><span><b>登录后每天免费问 2 次</b><small>限投研方法与 AI 工具，仅供参考。</small></span><span style="margin-left:auto;display:flex;gap:8px"><span class="ss-btn ss-btn--primary ss-btn--sm">使用 Google 登录</span><span class="ss-btn ss-btn--ghost ss-btn--sm">使用 GitHub 登录</span></span></div>
</section>

<section class="ss-section">
  {head('实验规则')}
  <p class="ss-note">一次只启动一个新实验。每个实验开始前先定好每周时间、预算上限和截止日期；到期看数据，决定继续还是停止。过程和结果都公开记录，没开始的就写“还没开始”。</p>
</section>
<p class="ss-sign">&nbsp;</p>
'''
page('ai', 'AI实验室', ai)

# ---------- 博客 ----------
def post(day, mon, cat, title, summary, tags, lead=False, private=False):
    p = '<span class="ss-status">私密</span>' if private else ''
    return f'<a class="ss-post{" ss-post--lead" if lead else ""}"><time class="ss-day"><b>{day}</b>{mon}</time><span><h3>{title}</h3><p>{summary}</p><span class="ss-post__meta"><span class="ss-post__cat">{cat}</span>{"".join("<span>#"+t+"</span>" for t in tags)}{p}</span></span></a>'

blog = f'''
<header class="ss-hero ss-hero--sub ss-hero--blog">
  {scene()}
  <div class="ss-hero__couplet" aria-hidden="true"><span class="ss-stamp" style="margin-top:0">手记</span></div>
  <p class="ss-hero__date">手记</p>
  <h1 class="ss-hero__title">把思考写下来，<br><em>把日子过明白。</em></h1>
  <p class="ss-hero__line">关于投资的耐心、AI 的实践，和通往自由生活的每一步。</p>
</header>

<div class="ss-filter"><a class="ss-chip ss-chip--on">全部文章</a><a class="ss-chip">投资</a><a class="ss-chip">AI 实践</a><a class="ss-chip">自由之路</a><span class="ss-search">{ic("search")} 搜索文章</span></div>
<div class="ss-card">
  {post('10','十二月','投资','三个月不看盘之后','实践正念投资的方法论，从焦虑到自在的心路。',['正念投资','实践'],lead=True)}
  {post('08','十二月','AI 实践','用 Claude 写一个完整的 AI 应用','从需求到部署，不写一行代码之外的脚手架。',['Claude','全栈'])}
  {post('05','十二月','投资','牛熊周期的回测与周期定位','六维证据体系在过去二十年的回测结果，以及当下的信号位置。',['牛熊周期','回测'])}
  {post('01','十二月','自由之路','自由生活的第一步是有钱','攒钱不是为了安全感，是为了拥有说不的权利。',['自由'],private=True)}
</div>

<p style="margin:56px 0 12px;font-family:var(--font-hand);color:var(--text-tertiary);text-align:center;letter-spacing:.3em">— 还没有文章时 —</p>
<div class="ss-card ss-empty"><h2>新的文章还在写。</h2><p>在下一篇发布前，可以先读书，或看看正在实践的 AI 项目。</p><div class="ss-hero__acts"><a class="ss-btn ss-btn--primary">读我的书 {ic("arrow-right")}</a><a class="ss-btn ss-btn--ghost">看看 AI 实验室</a></div></div>

<a class="ss-strip" style="margin-top:28px">{ic("book-open")}<span class="ss-strip__label">继续阅读</span><b>一套慢下来也能向前的投资方法</b><span class="ss-strip__go">走进《正念投资》→</span></a>
<p class="ss-sign">&nbsp;</p>
'''
page('blog', '博客', blog)

# ---------- 知识图谱 ----------
kn = f'''
<div class="ss-card ss-unlock">
  <div class="ss-unlock__scene">{scene(birds=False, inline_sun=True)}</div>
  <div class="ss-unlock__body">
    <h1>知识图谱<span class="ss-stamp" aria-hidden="true">藏书</span></h1>
    <p>输入访问码，打开笔记与蒲公英网络。</p>
    <label>资料库访问码</label><input type="password" value="">
    <a class="ss-btn ss-btn--primary">解锁资料库</a>
    <small>访问码只保留在当前浏览器会话。原始 Markdown 保存在你的本机。</small>
  </div>
</div>
'''
page('knowledge', '知识图谱', kn)
print('ok')
