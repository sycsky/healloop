import type { IncidentGroup, TicketState } from '../api.js'
import { t } from '@/i18n'

export type Tone = 'accent' | 'ok' | 'warn' | 'bad' | 'muted'

export interface StatusMeta { label: string; tone: Tone; live?: boolean }

export const STATUS: Record<string, StatusMeta> = {
  pending: { label: t('待审批'), tone: 'warn' },
  received: { label: t('已接收'), tone: 'muted' },
  triaging: { label: t('分诊中'), tone: 'accent', live: true },
  queued: { label: t('排队修复'), tone: 'accent' },
  preparing: { label: t('准备中'), tone: 'accent', live: true },
  fixing: { label: t('修复中'), tone: 'accent', live: true },
  verifying: { label: t('验证中'), tone: 'accent', live: true },
  reviewing: { label: t('审查中'), tone: 'accent', live: true },
  committing: { label: t('提交中'), tone: 'accent', live: true },
  waiting: { label: t('等你选择'), tone: 'warn', live: true },
  escalated: { label: t('待人工'), tone: 'warn' },
  failed: { label: t('修复失败'), tone: 'bad' },
  pr_opened: { label: t('已开 PR'), tone: 'ok' },
  pushed: { label: t('已推送分支'), tone: 'ok' },
  resolved: { label: t('已解决'), tone: 'muted' },
  skipped: { label: t('已跳过'), tone: 'muted' },
  notified: { label: t('仅通知'), tone: 'muted' }
}

export function statusMeta(status: string, direct = false): StatusMeta {
  if (status === 'pushed' && direct) return { label: t('已推主分支'), tone: 'ok' }
  return STATUS[status] ?? { label: status, tone: 'muted' }
}

// 工单要人来点按钮、确认，或者回调没送达。改动可能已经合并、事件已经了结，所以和事件状态分开看
export const TICKET_TODO: Partial<Record<TicketState, StatusMeta & { cta: string }>> = {
  confirm: { label: t('等你确认回复'), tone: 'warn', cta: t('去确认') },
  choose: { label: t('等你选回复'), tone: 'warn', cta: t('去选择') },
  undelivered: { label: t('回调没送达'), tone: 'bad', cta: t('看原因') }
}

export const ACTIVE = ['received', 'triaging', 'queued', 'preparing', 'fixing', 'verifying', 'reviewing', 'committing']
// 正在跑的状态不能手动修复、跳过或关闭
export const BUSY = ['triaging', 'preparing', 'fixing', 'verifying', 'reviewing', 'committing']
export const CAN_FIX = ['escalated', 'skipped', 'failed', 'notified']

export const GROUPS: { key: IncidentGroup; label: string; empty: string }[] = [
  { key: 'attention', label: t('需处理'), empty: t('没有需要你处理的事件。') },
  { key: 'active', label: t('处理中'), empty: t('现在没有正在处理的事件。') },
  { key: 'review', label: t('待合并'), empty: t('没有等待合并的 PR 或分支。') },
  { key: 'done', label: t('已完成'), empty: t('还没有处理完的事件。') },
  { key: 'all', label: t('全部'), empty: t('还没有事件。到「日志源」创建接入地址，让线上服务推送报错。') }
]

// 状态胶囊、标签的配色，按语义取
export const TONE_CLASS: Record<Tone, string> = {
  accent: 'bg-accent/15 text-accent-fg',
  ok: 'bg-ok/12 text-ok',
  warn: 'bg-warn/12 text-warn',
  bad: 'bg-bad/12 text-bad',
  muted: 'bg-fg-2/12 text-fg-2'
}

export const REPRO_LABEL: Record<string, { label: string; tone: Tone }> = {
  reproduced: { label: t('已复现'), tone: 'ok' },
  not_reproduced: { label: t('未复现'), tone: 'warn' },
  skipped: { label: t('无法用测试复现'), tone: 'muted' }
}

export const ATTACK_LABEL: Record<string, { label: string; tone: Tone }> = {
  held: { label: t('没有攻破'), tone: 'ok' },
  found_and_fixed: { label: t('漏洞已补修'), tone: 'ok' },
  disputed: { label: t('有争议'), tone: 'bad' },
  skipped: { label: t('没有写测试'), tone: 'muted' },
  errored: { label: t('没做成'), tone: 'muted' }
}

export const REVIEW_LABEL: Record<string, { label: string; tone: Tone }> = {
  pass: { label: t('审查通过'), tone: 'ok' },
  fail: { label: t('审查未通过'), tone: 'bad' },
  error: { label: t('审查出错'), tone: 'muted' }
}

export const POLICY_LABEL: Record<string, string> = { pr: t('开 PR'), notify: t('仅通知'), direct: t('直推主分支') }

export const DECISION_LABEL: Record<string, { label: string; tone: Tone }> = {
  fix: { label: t('代码缺陷 · 建议修复'), tone: 'accent' },
  skip: { label: t('不需要修复'), tone: 'muted' },
  escalate: { label: t('转人工'), tone: 'warn' }
}
