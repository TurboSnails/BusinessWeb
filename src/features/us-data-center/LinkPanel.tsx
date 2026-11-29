import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'

/** 功能已在站内另一页实现时，数据中心里只放说明和入口，不重复一份 */
export default function LinkPanel({ to, title, text }: { to: string; title: string; text: string }): JSX.Element {
  return (
    <section className="usdc-linkpanel" aria-label={title}>
      <p>{text}</p>
      <Link className="usdc-linkpanel__go" to={to}>{title}<ArrowRight size={16} aria-hidden="true" /></Link>
    </section>
  )
}
