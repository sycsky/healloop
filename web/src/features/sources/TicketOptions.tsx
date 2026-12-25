import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { Plus, Trash2, TriangleAlert } from 'lucide-react'
import type { TicketButton } from '@/api'
import { Button } from '@/components/ui/button'
import { Field, Input, Switch, Textarea } from '@/components/ui/form'
import { useSettings } from '@/lib/queries'
import { parseJson } from '@/lib/utils'
import { t, tr } from '@/i18n'

// 工单日志源的选项，存在日志源的 mapping 里（和后端 sources.ts 的 ticketOptions 一致）

export interface TicketOptions { callbackUrl: string; approval: boolean; buttons: TicketButton[] }

const MAX_BUTTONS = 12

export const TICKET_DEFAULTS: TicketOptions = {
  callbackUrl: '', approval: true,
  buttons: [
    { id: 'fixed', name: t('已修复'), hint: t('问题已经通过改代码解决时选。说明修了什么、对用户有什么影响'), merged: true, confirm: false },
    { id: 'already_fixed', name: t('已修好，待发布'), hint: t('工单说的问题确实存在过，但最新代码里已经修好、只差发布时选。要能指出是哪段代码修好的；功能本来就是这样设计的不算'), merged: false, confirm: false },
    { id: 'not_bug', name: t('不是 Bug'), hint: t('功能符合预期、不用改代码时选。说明原因，并告诉用户正确的用法'), merged: false, confirm: true },
    { id: 'need_info', name: t('退回补充'), hint: t('信息不足、没法判断时选。列出还需要用户补充什么'), merged: false, confirm: false }
  ]
}

export function ticketOptions(mapping: Record<string, string> | undefined): TicketOptions {
  const m = mapping ?? {}
  return { callbackUrl: m.callback_url ?? '', approval: m.approval !== '0', buttons: parseJson<TicketButton[]>(m.buttons) ?? TICKET_DEFAULTS.buttons }
}

export const ticketMapping = (o: TicketOptions): Record<string, string> =>
  ({ callback_url: o.callbackUrl.trim(), approval: o.approval ? '1' : '0', buttons: JSON.stringify(o.buttons) })

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: ReactNode }) {
  return (
    <div className="flex min-w-56 flex-1 flex-col gap-1">
      <label className="flex items-center gap-2.5 text-[13px]">
        <Switch checked={checked} onCheckedChange={onChange} label={label} />
        <span className="text-fg">{label}</span>
      </label>
      <p className="m-0 text-xs leading-relaxed text-fg-3">{hint}</p>
    </div>
  )
}

function ButtonEditor({ value, onChange, onRemove }: { value: TicketButton; onChange: (v: TicketButton) => void; onRemove?: () => void }) {
  const set = (p: Partial<TicketButton>) => onChange({ ...value, ...p })
  return (
    <li className="flex flex-col gap-3 rounded-lg border border-line p-3.5">
      <div className="flex items-end gap-2.5">
        <Field label={t('按钮名')} className="flex-1">
          {id => <Input id={id} value={value.name} maxLength={30} onChange={e => set({ name: e.target.value })} placeholder={t('比如：已修复')} />}
        </Field>
        <Field label={t('标识')} className="flex-1">
          {id => <Input id={id} mono value={value.id} maxLength={40} onChange={e => set({ id: e.target.value })} placeholder="fixed" />}
        </Field>
        <Button size="icon" variant="ghost" onClick={onRemove} disabled={!onRemove} aria-label={t('删除按钮 {name}', { name: value.name || value.id })}><Trash2 /></Button>
      </div>
      <Field label={t('给 AI 的说明')}>
        {id => <Textarea id={id} rows={2} maxLength={500} className="min-h-14" value={value.hint} onChange={e => set({ hint: e.target.value })} placeholder={t('什么情况选它，说明里要写什么')} />}
      </Field>
      <div className="flex flex-wrap gap-x-5 gap-y-3">
        <Toggle checked={value.merged} onChange={merged => set({ merged })} label={t('改动合并后才能点')} hint={t('没合并时 AI 点了也会被拦下。')} />
        <Toggle checked={value.confirm} onChange={confirm => set({ confirm })} label={t('要人确认')} hint={t('AI 选好、写好说明，你确认后才回调。')} />
      </div>
    </li>
  )
}

export function TicketOptionsFields({ value, onChange }: { value: TicketOptions; onChange: (v: TicketOptions) => void }) {
  const set = (p: Partial<TicketOptions>) => onChange({ ...value, ...p })
  const setButton = (i: number, b: TicketButton) => set({ buttons: value.buttons.map((x, j) => j === i ? b : x) })
  return (
    <div className="flex flex-col gap-5">
      <Field label={t('回调地址')} hint={value.callbackUrl.trim()
        ? t('点了按钮后，healloop 把结果 POST 到这里。只认这里填的，工单里带来的地址不会用。')
        : t('点了按钮后，healloop 把结果 POST 到这里。可以先不填，填之前点了也发不出去。')}>
        {id => <Input id={id} mono type="url" value={value.callbackUrl} onChange={e => set({ callbackUrl: e.target.value })} placeholder="https://crm.example.com/api/healloop/callback" />}
      </Field>
      <div className="flex flex-col gap-1.5">
        <label className="flex items-center gap-3 text-[13px]">
          <Switch checked={value.approval} onCheckedChange={approval => set({ approval })} label={t('改代码前先经人工审批')} />
          <span className="font-medium text-fg">{t('改代码前先经人工审批')}</span>
        </label>
        <p className="m-0 text-xs leading-relaxed text-fg-3">
          {value.approval
            ? t('AI 判断要改代码时先停下来，你看过它分析的根因、批准后才动手。不用改代码的工单不用审批。')
            : t('AI 判断要改代码就直接开始修。')}
        </p>
        {!value.approval && <p className="m-0 text-xs leading-relaxed text-warn" role="alert">{t('工单内容是外部用户写的。不审批时，能提工单的人就能让 AI 改代码。')}</p>}
      </div>
      <div className="flex flex-col gap-2" role="group" aria-labelledby="ticket-buttons-label">
        <span id="ticket-buttons-label" className="text-[13px] font-medium text-fg">{t('给 AI 的按钮')}</span>
        <p className="m-0 text-xs leading-relaxed text-fg-3">{t('工单处理到头时，AI 从这里选一个，连同一段说明回调给对方；都不合适就转给你选。标识就是回调里的 action，对方按它改工单状态。')}</p>
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {value.buttons.map((b, i) => (
            <ButtonEditor key={i} value={b} onChange={v => setButton(i, v)}
              onRemove={value.buttons.length > 1 ? () => set({ buttons: value.buttons.filter((_, j) => j !== i) }) : undefined} />
          ))}
        </ul>
        <Button size="sm" className="self-start" disabled={value.buttons.length >= MAX_BUTTONS}
          onClick={() => set({ buttons: [...value.buttons, { id: '', name: '', hint: '', merged: false, confirm: false }] })}>
          <Plus />{t('添加按钮')}
        </Button>
      </div>
    </div>
  )
}

// 配置不全、会让回调发不出去或 AI 点不了的地方，不等出了问题才发现
export function TicketWarnings({ options, onSettings }: { options: TicketOptions; onSettings?: () => void }) {
  const settings = useSettings().data
  const waits = options.buttons.filter(b => b.merged).map(b => b.name)
  const items: ReactNode[] = []
  if (!options.callbackUrl) {
    items.push(<>{t('还没填回调地址，点了按钮也通知不到对方。')}{onSettings && <>{' '}<button type="button" onClick={onSettings} className="text-warn underline underline-offset-2">{t('去填写')}</button></>}</>)
  }
  if (settings && !settings.github_webhook_secret && waits.length) {
    items.push(tr('「{name}」要等改动合并才能点，但还没配合并 Webhook，PR 合并了 healloop 不会知道。到「{link}」配置。', {
      name: waits[0], link: <Link to="/settings" search={{ section: 'git' }} className="text-warn underline underline-offset-2">{t('代码平台')}</Link>
    }))
  }
  if (!items.length) return null
  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-warn/30 bg-warn/[0.06] p-4 text-[13px] leading-relaxed text-fg-2" role="status">
      {items.map((x, i) => <div key={i} className="flex items-start gap-2.5"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden /><div className="min-w-0 flex-1">{x}</div></div>)}
    </div>
  )
}
