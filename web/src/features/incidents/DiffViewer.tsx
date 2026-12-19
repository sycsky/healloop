import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { parseDiff, type DiffFile } from '@/lib/diff'
import { cn } from '@/lib/utils'
import { Chip } from '@/components/ui/chip'
import { t } from '@/i18n'

const CHANGE_LABEL: Record<DiffFile['change'], string> = { modified: '', added: t('新增@@file'), deleted: t('删除@@file'), renamed: t('改名'), binary: t('二进制') }

function FileBlock({ file, maxLines, defaultOpen }: { file: DiffFile; maxLines?: number; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const lines = maxLines ? file.lines.slice(0, maxLines) : file.lines
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <button onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="flex w-full items-center gap-2.5 border-b border-line px-4 py-2.5 text-left hover:bg-surface-2 aria-[expanded=false]:border-b-0">
        {open ? <ChevronDown className="size-4 text-fg-3" aria-hidden /> : <ChevronRight className="size-4 text-fg-3" aria-hidden />}
        <span className="min-w-0 truncate font-mono text-[13px] font-medium">{file.change === 'renamed' ? `${file.oldPath} → ${file.path}` : file.path}</span>
        {CHANGE_LABEL[file.change] && <Chip className="h-5">{CHANGE_LABEL[file.change]}</Chip>}
        <span className="ml-auto flex shrink-0 gap-2 font-mono text-xs">
          <span className="text-ok">+{file.added}</span><span className="text-bad">−{file.removed}</span>
        </span>
      </button>
      {open && (
        <div className="overflow-x-auto py-1.5 font-mono text-xs leading-5">
          <div className="min-w-max">
            {lines.map((l, i) => l.type === 'hunk' || l.type === 'meta'
              ? <div key={i} className="my-1 bg-surface-2 px-4 py-0.5 whitespace-pre text-fg-3">{l.text}</div>
              : (
                <div key={i} className={cn('grid grid-cols-[48px_48px_20px_max-content] whitespace-pre', l.type === 'add' && 'bg-ok/[0.09]', l.type === 'del' && 'bg-bad/[0.09]')}>
                  <span className="pr-2 text-right text-fg-3 select-none">{l.oldNo ?? ''}</span>
                  <span className="pr-2 text-right text-fg-3 select-none">{l.newNo ?? ''}</span>
                  <span className={cn('text-center select-none', l.type === 'add' ? 'text-ok' : l.type === 'del' ? 'text-bad' : '')}>{l.type === 'add' ? '+' : l.type === 'del' ? '−' : ''}</span>
                  <code className="pr-4 text-fg">{l.text}</code>
                </div>
              ))}
            {maxLines && file.lines.length > maxLines && (
              <div className="px-4 pt-1.5 text-fg-3">{t('还有 {n} 行…', { n: file.lines.length - maxLines })}</div>
            )}
            {file.change === 'binary' && <div className="px-4 py-1 text-fg-3">{t('二进制文件，不显示内容')}</div>}
          </div>
        </div>
      )}
    </div>
  )
}

export function useDiffFiles(diff: string) {
  return useMemo(() => parseDiff(diff), [diff])
}

export function DiffViewer({ files, limitFiles, maxLines }: { files: DiffFile[]; limitFiles?: number; maxLines?: number }) {
  const shown = limitFiles ? files.slice(0, limitFiles) : files
  const total = files.reduce((n, f) => n + f.lines.length, 0)
  return (
    <div className="flex flex-col gap-3">
      {shown.map((f, i) => <FileBlock key={`${f.path}-${i}`} file={f} maxLines={maxLines} defaultOpen={total <= 600 || i === 0} />)}
    </div>
  )
}
