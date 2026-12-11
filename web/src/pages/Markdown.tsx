import type { ReactNode } from 'react'

// 只处理对话里常见的几种格式。全部生成 React 节点，不注入 HTML

function inline(text: string): ReactNode[] {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, i) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <b key={i}>{part.slice(2, -2)}</b>
    return part
  })
}

export default function Markdown({ text }: { text: string }) {
  // 按 ``` 切开，奇数段是代码块
  return (
    <>
      {text.split(/^```.*$/m).map((block, i) => i % 2
        ? <pre key={i} className="pre-box">{block.replace(/^\n|\n$/g, '')}</pre>
        : <span key={i}>{inline(block.replace(/^\n+|\n+$/g, '').replace(/^#{1,6} +(.*)$/gm, '**$1**'))}</span>)}
    </>
  )
}
