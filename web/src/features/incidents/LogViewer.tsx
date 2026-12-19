import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { cn, copyText } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'

// 日志行开头的 [fix]、[verify] 等标签按含义上色
const TAG_CLS: Record<string, string> = {
  failed: 'text-bad', guard: 'text-warn', ask: 'text-warn', recover: 'text-warn',
  push: 'text-ok', pr: 'text-ok', commit: 'text-ok',
  fix: 'text-accent-fg', prepare: 'text-fg-2', verify: 'text-accent-fg', repro: 'text-accent-fg', attack: 'text-accent-fg', review: 'text-accent-fg'
}

function Line({ text }: { text: string }) {
  const m = text.match(/^\[([a-z]+)\]/)
  if (!m) return <div>{text || ' '}</div>
  return <div><span className={TAG_CLS[m[1]] ?? 'text-fg-2'}>{m[0]}</span>{text.slice(m[0].length)}</div>
}

export function LogViewer({ lines, live, empty = t('（还没有日志）'), className }: { lines: string[]; live?: boolean; empty?: string; className?: string }) {
  const box = useRef<HTMLPreElement>(null)
  const [follow, setFollow] = useState(true)

  // 停在底部时跟随新内容，往上翻看时不打扰
  useLayoutEffect(() => {
    const el = box.current
    if (el && follow) el.scrollTop = el.scrollHeight
  }, [lines.length, follow])
  useEffect(() => { setFollow(true) }, [live])

  const copy = async () => {
    if (await copyText(lines.join('\n'))) toast.success(t('已复制日志'))
    else toast.error(t('复制失败，请手动选择文本复制'))
  }

  return (
    <div className={cn('relative', className)}>
      {lines.length > 0 && (
        <Button size="icon-sm" variant="ghost" onClick={copy} aria-label={t('复制日志')} title={t('复制日志')} className="absolute top-2 right-3 z-10 bg-surface/80">
          <Copy />
        </Button>
      )}
      <pre
        ref={box}
        onScroll={e => { const el = e.currentTarget; setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 40) }}
        className="m-0 max-h-[65vh] min-h-24 overflow-auto rounded-xl border border-line bg-code p-4 font-mono text-xs leading-5 break-all whitespace-pre-wrap text-fg-soft">
        {lines.length ? lines.map((l, i) => <Line key={i} text={l} />) : <span className="text-fg-3">{empty}</span>}
        {live && <div className="mt-1 flex items-center gap-2 text-fg-3"><span className="size-1.5 rounded-full bg-accent text-accent motion-safe:animate-pulse-ring" />{t('运行中')}</div>}
      </pre>
    </div>
  )
}
