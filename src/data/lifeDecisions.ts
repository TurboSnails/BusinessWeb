// 人生规划页（/life/human-3）上「大决定先小试」这部分：办法来自私有研究仓库 BizLode 的 docs/life-decisions.md，那边改了再改这里。
// 只写已经公开的目标和办法，不写访谈里的私人回答。
import type { Source } from './opportunities'

/** 一个「想要」到了哪一级。访谈提示词用的是同一套说法 */
export const WANT_LEVELS = [
  { name: '听来的', need: '别人说好，或者觉得自己应该想要。' },
  { name: '说得出', need: '说得出是哪一天、在做什么。' },
  { name: '花过时间', need: '最近 30 天里，自己安排出时间做过。' },
  { name: '放弃过别的', need: '为它花过钱，或者推掉过别的事，现在还在做。' },
] as const

export const WANT_RULE = '前两级只安排一次小试。到了「花过时间」，才在 90 天计划里给它固定的时间。'

export interface LifeDecision {
  id: string
  name: string
  doubt: string
  trial: string
  go: string
  stop: string
  link?: { to: string; label: string }
  sources?: readonly Source[]
}

export const LIFE_DECISIONS: readonly LifeDecision[] = [
  {
    id: 'quit',
    name: '本金到 400 万（暂定），就离开全职工作',
    doubt: '够不够，要看一年花多少。凭感觉估，容易估少。',
    trial: '记满 3 个月的日常开销，乘以 4。保险、看病、换电脑这类一年才花几次的单独记，最后加上，别算两遍。',
    go: '按真实开销算，400 万还够。再看家里同不同意，应急的钱留没留。',
    stop: '不够，就改目标数字，不靠硬省来凑。',
    link: { to: '/money-freedom', label: '算算我的自由数字' },
  },
  {
    id: 'days',
    name: '自由以后，每天运动、冥想、写作、做产品',
    doubt: '想象里喜欢的事，天天做未必还喜欢。有报道写过一位辞职去做自由摄影的人，两年后又想回去上班。那只是一个人的经历。',
    trial: '拿 5 天假，照着想要的那一天过。每晚写三行：做了什么，哪段还想做，哪段在硬撑。',
    go: '至少 3 天想接着过，而且不知道干什么的不到 2 天。',
    stop: '没做到，就改安排再试一次，不急着辞职。',
    sources: [{ kind: 'report', label: '钛媒体：裸辞两年后，决定重返职场', url: 'https://www.tmtpost.com/7173392.html' }],
  },
  {
    id: 'remote',
    name: '回国后找远程工作',
    doubt: '肯远程的岗位有多少，还没查到。',
    trial: '只看写明可远程的招聘，先看 20 份。8 份以上我会做，或者三个月内补得上，才投 10 份简历。',
    go: '2 家以上约我聊。',
    stop: '换过平台还是不够 8 份；或者改过简历，累计投满 20 份，还没有一家约聊。就换个方向。',
    link: { to: '/life/dual-track', label: '看四关怎么走' },
  },
  {
    id: 'own',
    name: '靠自己的产品挣钱',
    doubt: '到现在还没有陌生人付过钱。',
    trial: '先做「自动录单」，写成文章发出去。同时找真有麻烦的人问清楚卡在哪，只请教，不报价。',
    go: '有陌生人看完来追问，再研究收费。',
    stop: '三个作品和文章都发满 3 个月，还没有一个陌生人来问，就停下重想。',
    link: { to: '/life/opportunities', label: '看现在在找哪些生意' },
  },
]

/** 访谈生成的 90 天规划，每件事都要写清这五样 */
export const PLAN_FIELDS = ['依据，也就是我真做过什么', '最可能错在哪', '最小的试法，最多花多少', '看到什么就继续', '看到什么就改主意'] as const

export const PLAN_CHECKS = [
  { day: 14, ask: '试过一次没有？没试，就把它砍小一半。' },
  { day: 30, ask: '哪个判断错了？写下来，改掉。' },
  { day: 60, ask: '只留最管用的那个做法，别的先停。' },
  { day: 90, ask: '继续、改、停，三选一。' },
] as const
