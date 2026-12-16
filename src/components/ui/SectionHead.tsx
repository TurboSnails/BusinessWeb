import React from 'react'

const cx = (...names: Array<string | false | undefined>): string => names.filter(Boolean).join(' ')

/**
 * SectionHead -- 分区标题（`ss-h`）。
 *
 * 结构：可选序号 + 标题 + 旁注 + 右侧链接。
 *
 * @param title   标题文字
 * @param titleId h2 的 id（供 section aria-labelledby 引用）
 * @param aside   旁注（可选）
 * @param more    右侧链接 ReactNode（可选，自己包 Link/a）
 * @param no      汉字序号（如 '一'）
 */
export function SectionHead({ title, titleId, aside, more, no }: {
  title: React.ReactNode
  titleId?: string
  aside?: React.ReactNode
  more?: React.ReactNode
  no?: string
}): JSX.Element {
  return (
    <div className={cx('ss-h', no && 'ss-h--no')}>
      <h2 id={titleId}>
        {no && <span className="ss-h__no">{no}</span>}
        {title}
      </h2>
      {aside && <p>{aside}</p>}
      {more && <span className="ss-h__more">{more}</span>}
    </div>
  )
}
