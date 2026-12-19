import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

// 复盘报告、改动说明用到的 Markdown 子集：标题、列表、段落、代码块、行内代码、加粗、链接。
// 全部生成 React 节点，不注入 HTML

function inline(text: string, key = ''): ReactNode[] {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))/g).map((part, i) => {
    const k = `${key}${i}`
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) {
      return <code key={k} className="rounded-[5px] bg-surface-3 px-1.5 py-px font-mono text-xs [overflow-wrap:anywhere]">{part.slice(1, -1)}</code>
    }
    if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) return <strong key={k} className="font-semibold text-fg">{part.slice(2, -2)}</strong>
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/)
    if (link) return <a key={k} href={link[2]} target="_blank" rel="noreferrer" className="text-accent-fg">{link[1]}</a>
    return part
  })
}

type Block =
  | { kind: 'h'; level: number; text: string }
  | { kind: 'p'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'code'; text: string }
  | { kind: 'quote'; text: string }

function parse(text: string): Block[] {
  const blocks: Block[] = []
  let para: string[] = []
  const flush = () => { if (para.length) blocks.push({ kind: 'p', text: para.join('\n') }); para = [] }
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^```/.test(line)) {
      flush()
      const code: string[] = []
      while (++i < lines.length && !/^```/.test(lines[i])) code.push(lines[i])
      blocks.push({ kind: 'code', text: code.join('\n') })
      continue
    }
    const q = line.match(/^>\s?(.*)$/)
    if (q) {
      flush()
      const last = blocks[blocks.length - 1]
      if (last?.kind === 'quote') last.text += `\n${q[1]}`
      else blocks.push({ kind: 'quote', text: q[1] })
      continue
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/)
    if (h) { flush(); blocks.push({ kind: 'h', level: h[1].length, text: h[2] }); continue }
    const li = line.match(/^\s*(?:([-*])|(\d+)\.)\s+(.*)$/)
    if (li) {
      flush()
      const ordered = !li[1]
      const last = blocks[blocks.length - 1]
      if (last?.kind === 'list' && last.ordered === ordered) last.items.push(li[3])
      else blocks.push({ kind: 'list', ordered, items: [li[3]] })
      continue
    }
    if (!line.trim()) { flush(); continue }
    para.push(line)
  }
  flush()
  return blocks
}

export function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-3 text-[14px] leading-relaxed text-[#d4d4d8]', className)}>
      {parse(text).map((b, i) => {
        if (b.kind === 'h') {
          const cls = b.level === 1 ? 'text-lg' : b.level === 2 ? 'mt-2 text-[15px]' : 'text-sm'
          return <div key={i} role="heading" aria-level={b.level + 1} className={`font-semibold text-fg ${cls}`}>{inline(b.text)}</div>
        }
        if (b.kind === 'code') return <pre key={i} className="m-0 overflow-x-auto rounded-lg border border-line bg-[#0b0b0d] p-3 font-mono text-xs leading-relaxed whitespace-pre text-[#e4e4e7]">{b.text}</pre>
        if (b.kind === 'quote') return <blockquote key={i} className="m-0 border-l-2 border-line-strong pl-3 whitespace-pre-wrap text-fg-2">{inline(b.text)}</blockquote>
        if (b.kind === 'list') {
          const List = b.ordered ? 'ol' : 'ul'
          return <List key={i} className={cn('m-0 flex flex-col gap-1 pl-5 marker:text-fg-3', b.ordered ? 'list-decimal' : 'list-disc')}>{b.items.map((t, j) => <li key={j}>{inline(t, `${j}-`)}</li>)}</List>
        }
        return <p key={i} className="m-0 whitespace-pre-wrap">{inline(b.text)}</p>
      })}
    </div>
  )
}
