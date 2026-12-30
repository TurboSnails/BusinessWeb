import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Lake, type LakeLandmark } from './Lake'
import { useSky } from './useSky'
import './lakeHeader.css'

/** 栏目共用的湖景和操作区。图下放页内目录或列表筛选。 */
export function LakeHeader({ title, subtitle, landmark, sections, footer, children }: {
  title: string
  subtitle: ReactNode
  landmark: LakeLandmark
  sections?: readonly { id: string; name: string; Icon: LucideIcon }[]
  footer?: ReactNode
  children: ReactNode
}) {
  const { phase } = useSky()
  return (
    <header className="lake-mast lake-chapter">
      <div className="lake-view lake-header" data-sky={phase}>
        <Lake phase={phase} landmark={landmark} />
        <div className="lake-intro">
          <h1>{title}</h1>
          <p>{subtitle}</p>
          <div className="lake-actions">{children}</div>
        </div>
      </div>
      {sections ? <nav className="lake-toc" aria-label={`${title}页内目录`}>
        {sections.map(({ id, name, Icon }) => (
          <a key={id} href={`#${id}`}><Icon size={18} aria-hidden="true" />{name}</a>
        ))}
      </nav> : footer}
    </header>
  )
}
