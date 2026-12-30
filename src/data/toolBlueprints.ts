// 两份视频蓝图值不值得动手（AI 视频工作室、AI 短剧工作台）。
// 证据和试法来自私有研究仓库 BizLode 的 docs/video-tools.md，那边改了再改这里；做不做由本人定，这里只写建议。
import type { Source } from './opportunities'

export const TOOLS_CHECKED = '2026-12-30'

export interface WorthRow { label: string; text: string; sources?: readonly Source[] }

export interface TrialGate { name: string; doing: string; cap: string; pass: string; fail: string }

export const STUDIO_WORTH: readonly WorthRow[] = [
  {
    label: '有没有现成的',
    text: '有。剪映 6 月宣布升级「AI 文字成片」，一句话就能出脚本、配画风、出分镜、配音，当时还在内测。谷歌的 NotebookLM 能把资料做成讲解视频，也支持中文。自己写一套，得先说得出比它们强在哪。也还没找到谁为这种工具付过钱。',
    sources: [
      { kind: 'report', label: 'DoNews：剪映升级 AI 文字成片', url: 'https://www.donews.com/news/detail/4/6590575.html' },
      { kind: 'official', label: '谷歌：NotebookLM 视频支持中文', url: 'https://blog.google/intl/zh-tw/products/explore-get-answers/notebooklm-video-overview-chinese/' },
    ],
  },
  {
    label: '最大的疑问',
    text: '蓝图里排第一的用途是本站的投资内容，这类还多一道资质要求。网信办 2023 年的通知要求平台核验金融类账号的资质，没认证或过期的，平台应当暂停它发这个领域的内容。另外，还没有证据说明有陌生人想看我的视频。',
    sources: [
      { kind: 'official', label: '网信办：加强「自媒体」管理的通知', url: 'https://www.cac.gov.cn/2023-07/10/c_1690638496047430.htm' },
      { kind: 'report', label: '证券时报：抖音规范财经账号认证', url: 'https://finance.ifeng.com/c/8yxDaQbGjYI' },
    ],
  },
  { label: '看到什么继续', text: '3 条都发出去，有陌生人来问具体问题。这时才挑 3 条加起来最费时的那一步，写成程序。' },
  { label: '看到什么停', text: '换个平台又发了一遍，3 条都满一个月，还没有陌生人来问；或者现成工具已经够快，自己写省不下时间。' },
]

/** 过一关才许多花一份时间和钱。数字是没验证过的初始值 */
export const STUDIO_GATES: readonly TrialGate[] = [
  { name: '手工做一条', doing: '「自动录单」的文章写好以后，用现成工具把它做成 60–90 秒的视频。先不碰投资内容。', cap: '2 小时，0 元', pass: '做得完，我愿意署名发出去。', fail: '停在这，接着写文章。' },
  { name: '做满 3 条', doing: '三个作品各配一条，第 1 关那条也算。每一步用了几分钟都记下来。', cap: '每条 2 小时，0 元', pass: '3 条都发出去，有陌生人来问具体问题。', fail: '换个平台再发一遍；3 条都满一个月还没人问，就停。' },
  { name: '只写最费时的那一步', doing: '把 3 条的记录按步骤加起来，只把最费时的那一步写成程序，别的照旧手工。', cap: '两周，不买硬件', pass: '同样一条，用时少一半。', fail: '删掉，继续用现成工具。' },
  { name: '装整套', doing: '有人付钱以后，才考虑买电脑、接付费服务，做整套。', cap: '动手前先写好预算', pass: '已经有人付钱请我做。', fail: '没人付钱就不开始。' },
]

export const DRAMA_WORTH: readonly WorthRow[] = [
  {
    label: '能不能挣钱',
    text: '我判断很难，但没有直接的数字。2026 年上半年，抖音新上了 22.19 万部 AI 剧和漫剧，只有 1.3% 播放超过 5000 万。DataEye 用这个数估算能不能回本，只算了抖音一家。实际多少部赚了钱，没查到。剪映也在做「文字一键成剧」。',
    sources: [
      { kind: 'report', label: 'DataEye：2026 上半年 AI 剧漫剧数据', url: 'https://m.thepaper.cn/newsDetail_forward_33665132' },
      { kind: 'report', label: 'DoNews：剪映升级 AI 文字成片', url: 'https://www.donews.com/news/detail/4/6590575.html' },
    ],
  },
  {
    label: '最大的疑问',
    text: '9 月 1 日起，微短剧要有许可证、批准文件，或者由播出平台审过、标上编号，才能播。AI 做的，每集都要在明显位置写明。不是专业制作、总时长又短的由平台管，我的短片算不算这一类，发之前要先问平台。',
    sources: [
      { kind: 'official', label: '广电总局：微短剧发展管理办法', url: 'https://www.news.cn/legal/20260731/4b8eea40226644d0a347c72ea1b21b75/c.html' },
    ],
  },
  { label: '看到什么继续', text: '在预算内做完 30 秒小样，验收也过了，还想接着做；或者有人主动出钱请我做。' },
  { label: '看到什么停', text: '用完这一步的预算，还没做到；或者开始挤掉找工作、做作品的时间。' },
]
