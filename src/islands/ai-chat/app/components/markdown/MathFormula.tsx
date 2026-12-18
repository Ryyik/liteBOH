import { memo } from 'react'

/** 数学公式：KaTeX 已移出依赖（包体预算），按原文纯文本显示 */
export const MathBlock = memo(function MathBlock({ value }: { value: string }) {
  return <p className="ds-markdown-paragraph">{value}</p>
})

export const InlineMath = memo(function InlineMath({ value }: { value: string }) {
  return <>{value}</>
})
