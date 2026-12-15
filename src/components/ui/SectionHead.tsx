import React from 'react'

const cx = (...names: Array<string | false | undefined>): string => names.filter(Boolean).join(' ')

/**
 * SectionHead -- 分区标题（`ss-h`）。
 *
 * 结构：菱形或朱砂序号 + 标题 + 楷体旁注 + 右侧链接。
 *
 * @param title   标题文字
 * @param titleId h2 的 id（供 section aria-labelledby 引用）
 * @param aside   楷体旁注（可选）
 * @param more    右侧链接 ReactNode（可选，自己包 Link/a）
 * @param no      朱砂汉字序号（如 '一'），传了就用序号代替菱形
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
