# 看天色：全站外观规则（2026-12-29 起）

颜色、字体、间距的唯一来源是 `src/index.css` 的变量。页面 CSS 只写 `var(--…)`，不写死颜色。

## 三种颜色说话

| 颜色 | 意思 | 变量 |
|---|---|---|
| 蓝 | 可以点：链接、按钮、选中的筛选 | `--accent` `--accent-soft` `--accent-ink`，蓝底上的字用 `--on-accent` |
| 黄 | 你在这里、现在：当前页签、当前栏目、日轨上的太阳 | `--sun` `--here-soft`；黄色不当文字颜色 |
| 红、绿 | 只表示涨跌 | `--up` `--down`（文字用 `--up-ink` `--down-ink`） |

状态（正常、注意、有问题）用 `--tone-good` `--tone-warn` `--tone-bad` 及各自的 `-soft`、`-mark`，不借用涨跌色。

## 白天和夜里

- `<html>` 上有两个标记：`data-theme`（`light` / `dark`）管整套配色，`data-sky`（`dawn` / `day` / `dusk` / `night`）管天色块。
- 按访客本机时间自动换：5–8 点清晨，8–17 点白天，17–19 点傍晚，其余夜里。访客可以固定成白天或夜里，存在 `localStorage['live.sky']`。
- 规则在 `src/features/sky/sky.ts`；`index.html` 开头有同样规则的小脚本，避免夜里先闪白屏。`sky.test.tsx` 会比对。
- 浅底和阴影写成 `rgb(var(--wash) / 6%)`、`rgb(var(--shade) / 14%)`，夜里自动反过来。
- 画布图表读不到 CSS 变量的变化：颜色用 `src/features/sky/chartTheme.ts` 的 `token()` 取，换昼夜用 `useRepaintOnTheme()` 重新上色，不重建图表。

## 版面

- 卡片靠底色和细边分层，不投影。只有弹层、菜单、浮动按钮用 `--shadow-lg`。
- 卡片里不再套带边框的卡片：里层用留白、细线或浅底。
- 一页最多一块天色重点块，写这一页最要紧的那句话：首页卷首、投资页 `.rf-hero`、每页第一张结论卡 `.plain-card`，或自己加 `.sky-block`。块里的字、链接、小格子颜色由 `src/features/sky/sky.css` 统一换掉，不用另写；页面自己起的颜色别名要在那里重新指一次。
- 提示框是一块圆角浅底（`--accent-soft`、`--tone-warn-soft`、`--tone-bad-soft`），不画左边的彩色竖条。竖条只留给引用文字。
- 页签只有一种样子：文字加 3px 黄线，页内目录也一样。上下两行页签时，上面一行只点一个小黄点，黄线留给下面一行。图标用蓝色线条，不加彩色底。
- 数据没到先用 `hold()` 占住高度，数据到了下面的内容不跳。
- 标题和大数字用 `--font-num`（圆头数字），正文用系统黑体。

## 导航

- 桌面：顶栏栏目；投资区左侧菜单，可以打字找功能，也可以收成一列图标。
- 手机（767px 以下）：底部导航，高度是 `--tabbar`（桌面为 0）。贴底的浮动元素要写 `calc(… + var(--tabbar) + var(--safe-bottom))`。
- 常用：每页右上角的星标，存在 `localStorage['live.pins.v1']`，显示在首页、投资菜单和手机底部「常用」。
- 顶栏右侧的小曲线点开是「今天」：三地开盘时间和明暗选择。

## 打开得快

- 页面按路由拆开，用 `src/utils/lazyPage.ts` 的 `lazy`。指针停在链接上、手指按下时先取那一页（`PreloadOnIntent`）。
- 只用到大文件的一小部分时，在 `vite-plugins/publicSlices.mjs` 加一份构建时切出的小文件，用 `loadDataSlice` 读，读不到会自动退回完整文件。
- 衬线字体只在系统没有宋体时下载。

## 独立页面

`/train/` 和 `/index-panorama/` 不在 React 里，但用同一套变量、同一段开头脚本、同一份投资菜单（`scripts/build-invest-menu.mjs` 生成）。
