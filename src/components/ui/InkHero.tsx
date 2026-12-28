import React from 'react'
import { homeArtwork } from '../../utils/homeArtwork'
import type { SkyPhase } from '../../features/sky/sky'
import { InkScene } from './InkScene'

const cx = (...names: Array<string | false | undefined>): string => names.filter(Boolean).join(' ')

/**
 * InkHero -- 卷首区块。
 *
 * 两种变体：
 * - **full**（首页）：日期行、h1、一句话、简介、操作区、可选题字。
 * - **sub** （栏目页）：h1 + 标签、引言、作者的话。
 *
 * 博客页在 sub 基础上加 `className="ss-hero--blog"` 和 `kicker`。
 *
 * @param variant   'full' | 'sub'（默认 'full'）
 * @param className  额外类名（如 `ss-hero--blog`）
 * @param date       日期行（full 用）
 * @param title      h1 内容（ReactNode，博客可传 JSX）
 * @param kicker     眉题（博客页 `<p class="ss-hero__date">手记</p>` 上方可点击行）
 * @param line       副标题
 * @param intro      简介段落（full 用）
 * @param acts       操作区（按钮、搜索框）
 * @param couplet    题字 [上联, 下联]
 * @param stamp      标签文字
 * @param hand       作者的话（sub 用）
 * @param artwork 首页与各栏目的装饰插画，省略时使用山水背景
 * @param sun        显示朱日
 * @param birds      显示飞鸟
 * @param sky        整块换成天色底；给出时段就按那个时段上色（首页拖太阳时用）
 * @param children   额外子节点
 */
export function InkHero({
  variant = 'full',
  artwork,
  className,
  date,
  title,
  kicker,
  line,
  intro,
  acts,
  couplet,
  stamp,
  hand,
  sun = true,
  birds,
  sky,
  children,
}: {
  variant?: 'full' | 'sub'
  artwork?: 'desk' | 'night' | 'invest' | 'ai' | 'blog' | 'life' | 'about' | 'lost'
  className?: string
  date?: React.ReactNode
  title: React.ReactNode
  kicker?: React.ReactNode
  line?: React.ReactNode
  intro?: React.ReactNode
  acts?: React.ReactNode
  couplet?: [string, string]
  stamp?: React.ReactNode
  hand?: React.ReactNode
  sun?: boolean
  birds?: boolean
  sky?: SkyPhase | true
  children?: React.ReactNode
}): JSX.Element {
  const isSub = variant === 'sub'
  const panorama = artwork === 'invest' || artwork === 'ai' || artwork === 'life' || artwork === 'blog' || artwork === 'about'
  const defaultBirds = birds ?? !isSub
  return (
    <header className={cx('ss-hero', isSub && 'ss-hero--sub', panorama && 'ss-hero--panorama', sky && 'ss-hero--sky sky-block', className)} data-sky={sky === true ? undefined : sky}>
      {artwork === 'night' || artwork === 'desk' ? (
        <picture className={`ss-hero__art ss-hero__art--${artwork}`} aria-hidden="true">
          <source media="(max-width: 767px)" srcSet={homeArtwork[artwork].mobile} />
          <img src={homeArtwork[artwork].wide} alt="" width={1440} height={811} {...{ fetchpriority: 'high' }} />
        </picture>
      ) : artwork
        ? <span className={`ss-hero__art ss-hero__art--${artwork}`} aria-hidden="true" />
        : <InkScene sun={sun} birds={defaultBirds} />}
      {couplet && (
        <div className="ss-hero__couplet" aria-hidden="true">
          <span>{couplet[0]}</span>
          <span>{couplet[1]}</span>
          {stamp && <span className="ss-stamp">{stamp}</span>}
        </div>
      )}
      {kicker}
      {date && <p className="ss-hero__date">{date}</p>}
      <h1 className="ss-hero__title">
        {isSub && !couplet && stamp ? (
          <>{title}<span className="ss-stamp" aria-hidden="true">{stamp}</span></>
        ) : title}
      </h1>
      {line && <p className="ss-hero__line">{line}</p>}
      {intro && <p className="ss-hero__intro">{intro}</p>}
      {hand && <p className="ss-hero__hand">{hand}</p>}
      {acts && <div className="ss-hero__acts">{acts}</div>}
      {children}
    </header>
  )
}
