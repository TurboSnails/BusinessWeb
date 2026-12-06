// 「我的看法」：作者的话原样放入（设计稿 docs/superpowers/specs/2026-12-06-strategy-module-redesign-design.md「作者的话」）。
// 只拆成段落与加粗片段方便排版，不改字（含原文加粗句后的空格）；测试逐条和设计稿原文比对。

export const AUTHOR_VIEW_DATE = '2026-12-06'

/** 每条是若干片段；strong = 原文里加粗的部分 */
export type AuthorPart = { text: string; strong?: boolean }

export const AUTHOR_VIEW: AuthorPart[][] = [
  [
    { text: '能确定的只有一件事：' },
    { text: '仓位比挑什么更重要。', strong: true },
    { text: ' 做过的 136 项研究里，真正在没见过的数据上确认过的只有港股一个因子；其余好看的数字都来自已经看过的历史。' },
  ],
  [
    { text: '现行规则是目前最稳妥的选择。', strong: true },
    { text: ' 大衰退里少跌约四成，代价是长期每年少赚不到 1 个百分点。它刚好压在你的护栏线上——所以别再给它叠任何会少赚的降仓手段。' },
  ],
  [
    { text: '想多赚，最值得等的是「板块轮动 + 管理期货」。', strong: true },
    { text: ' 它历史上同时多赚、少跌，但 2010 年以后跑输大盘。记满 2027–2029 三年后（2030 年初）判一次：这三年有熊市它大概率胜出，一路牛市它大概率输。在那之前不投钱。' },
  ],
  [
    { text: '港股部分用高股息指数代替恒指', strong: true },
    { text: '，是我唯一建议直接照做的改动。' },
  ],
  [
    { text: '你自己的持仓', strong: true },
    { text: '按这个标准不过线，大危机里可能跌六成。你选择保留，我尊重；但请把它当作一笔押选股能力的赌注，而不是这套策略的一部分。真遇到大跌，先看上面的「什么时候会变」，别在最低点被情绪推着卖。' },
  ],
  [
    { text: '我最没把握的地方', strong: true },
    { text: '：现行规则的优势有一部分来自 2000 年和 2008 年两次大熊市。如果未来十年没有这种熊市，它会一直少赚一点。' },
  ],
]

export const authorItemText = (parts: AuthorPart[]): string => parts.map(p => p.text).join('')
