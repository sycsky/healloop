import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Languages, X } from 'lucide-react'
import { put } from '@/api'
import { Button } from '@/components/ui/button'
import { isChinese, t } from '@/i18n'
import { useSettings } from '@/lib/queries'
import { errorText } from '@/lib/utils'

const DISMISS_KEY = 'hl-content-lang-hint'

// 界面不是中文、内容语言还是中文时提示一次：AI 的说明、通知、复盘都会是中文，看着像没翻译完
export function ContentLangHint() {
  const settings = useSettings().data
  const qc = useQueryClient()
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(DISMISS_KEY) === '1' } catch { return false }
  })
  const save = useMutation({
    mutationFn: () => put<Record<string, string>>('/api/settings', { language: 'en' }),
    onSuccess: data => {
      qc.setQueryData(['settings'], data)
      toast.success(t('新写的内容会改用英文'))
    },
    onError: e => toast.error(errorText(e))
  })
  if (isChinese || dismissed || !settings || (settings.language || 'zh') === 'en') return null

  const dismiss = () => {
    try { localStorage.setItem(DISMISS_KEY, '1') } catch { /* 忽略 */ }
    setDismissed(true)
  }
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-surface px-4 py-3 text-[13px]">
      <Languages className="size-4 shrink-0 text-fg-3" />
      <span className="min-w-0 flex-[1_1_320px] text-fg-2">
        {t('AI 写的说明、通知和复盘现在是中文。要改成英文吗？对所有人生效。')}
      </span>
      <div className="flex items-center gap-1.5">
        <Button size="sm" variant="primary" disabled={save.isPending} onClick={() => save.mutate()}>{t('改成英文')}</Button>
        <Button size="icon-sm" variant="ghost" onClick={dismiss} aria-label={t('不再提示')} title={t('不再提示')}><X /></Button>
      </div>
    </div>
  )
}
