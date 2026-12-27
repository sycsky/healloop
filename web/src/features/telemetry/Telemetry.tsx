import { useEffect, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ChartNoAxesColumn, ChevronDown } from 'lucide-react'
import { post, type TelemetryInfo } from '@/api'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/form'
import { Block } from '@/features/settings/fields'
import { isChinese, t, tr } from '@/i18n'
import { useTelemetry } from '@/lib/queries'
import { cn, errorText } from '@/lib/utils'

const PRIVACY = isChinese ? 'https://healloop.dev/zh/privacy/' : 'https://healloop.dev/privacy/'

function useChoose() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (on: boolean) => post<TelemetryInfo>('/api/telemetry', { on }),
    onSuccess: (data, on) => {
      qc.setQueryData(['telemetry'], data)
      toast.success(on ? t('已开启匿名统计') : t('匿名统计已关闭'))
    },
    onError: e => { toast.error(errorText(e)) }
  })
}

// 原样列出会发的内容，用户不用猜
function Sample({ info }: { info: TelemetryInfo }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex items-center gap-1 rounded text-xs text-fg-2 hover:text-fg">
        <ChevronDown className={cn('size-3.5 transition-transform', !open && '-rotate-90')} aria-hidden />{t('看看会发什么')}
      </button>
      {open && (
        <div className="mt-2 flex flex-col gap-2">
          <pre className="m-0 overflow-x-auto rounded-lg border border-line bg-bg/50 px-3 py-2.5 font-mono text-xs leading-relaxed text-fg-2">{JSON.stringify(info.sample, null, 2)}</pre>
          <p className="m-0 text-xs leading-relaxed text-fg-3">{tr('id 随机生成，和你的机器、账号无关，关闭后删除。统计不保存 IP，托管商 Cloudflare 会短期保留请求记录，见{link}。', {
            link: <a href={PRIVACY} target="_blank" rel="noreferrer" className="text-accent-fg no-underline hover:underline">{t('隐私说明')}</a>
          })}</p>
        </div>
      )}
    </div>
  )
}

// 默认开启，还没表态时在概览告知。显示出来就通知后端开始算 24 小时，满了才会第一次发送。两个按钮一样重
export function TelemetryPrompt() {
  const info = useTelemetry().data
  const choose = useChoose()
  const qc = useQueryClient()
  const show = !!info && !info.blocked && !info.choice
  const unnoticed = show && !info.noticed
  useEffect(() => {
    if (!unnoticed) return
    // 没记上也不要紧：不会开始发，下次打开概览再记
    post<TelemetryInfo>('/api/telemetry/notice', {}).then(data => { qc.setQueryData(['telemetry'], data) }, () => {})
  }, [unnoticed, qc])
  if (!show) return null
  return (
    <section aria-label={t('匿名使用统计')} className="flex flex-col gap-3 rounded-xl border border-line bg-surface px-4 py-3.5 text-[13px]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <ChartNoAxesColumn className="size-4 shrink-0 text-fg-3 max-md:hidden" aria-hidden />
        <div className="min-w-0 flex-[1_1_320px]">
          <div className="font-medium">{t('匿名使用统计默认开启')}</div>
          <p className="mt-1 mb-0 leading-relaxed text-fg-2">{t('每天最多发一次，只有版本、系统、安装方式、自检结果和用量区间，不含代码、日志、报错内容和仓库信息。从你第一次看到这条提示算起，满 24 小时才会开始发，在那之前关掉就什么都不会发。以后可以在「设置 → 版本」里改。')}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" disabled={choose.isPending} onClick={() => choose.mutate(false)}>{t('关闭统计')}</Button>
          <Button size="sm" disabled={choose.isPending} onClick={() => choose.mutate(true)}>{t('知道了')}</Button>
        </div>
      </div>
      <Sample info={info} />
    </section>
  )
}

export function TelemetryBlock() {
  const q = useTelemetry()
  const choose = useChoose()
  const info = q.data
  let body: ReactNode = <div className="text-[13px] text-fg-3">{q.isError ? t('读取失败：{error}', { error: errorText(q.error) }) : t('读取中…')}</div>
  if (info) {
    body = (
      <div className="flex flex-col gap-3">
        {info.blocked && <p className="m-0 text-[13px] text-fg-2">{tr('环境变量 {name} 已设置，统计保持关闭。', { name: <code className="font-mono text-xs">DO_NOT_TRACK</code> })}</p>}
        <Sample info={info} />
      </div>
    )
  }
  return (
    <Block title={t('匿名使用统计')} description={t('每天最多发一次到 healloop.dev，帮我们了解有多少人在用、用的是哪些版本。不含代码、日志、报错内容和仓库信息。')}
      extra={info && <Switch label={t('匿名使用统计')} checked={!info.blocked && info.choice !== 'off'} disabled={info.blocked || choose.isPending} onCheckedChange={on => choose.mutate(on)} />}>
      {body}
    </Block>
  )
}
