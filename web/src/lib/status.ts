import type { IncidentGroup } from '../api.js'

export type Tone = 'accent' | 'ok' | 'warn' | 'bad' | 'muted'

export interface StatusMeta { label: string; tone: Tone; live?: boolean }

export const STATUS: Record<string, StatusMeta> = {
  received: { label: '已接收', tone: 'muted' },
  triaging: { label: '分诊中', tone: 'accent', live: true },
  queued: { label: '排队修复', tone: 'accent' },
  preparing: { label: '准备中', tone: 'accent', live: true },
  fixing: { label: '修复中', tone: 'accent', live: true },
  verifying: { label: '验证中', tone: 'accent', live: true },
  reviewing: { label: '审查中', tone: 'accent', live: true },
  committing: { label: '提交中', tone: 'accent', live: true },
  waiting: { label: '等你选择', tone: 'warn', live: true },
  escalated: { label: '待人工', tone: 'warn' },
  failed: { label: '修复失败', tone: 'bad' },
  pr_opened: { label: '已开 PR', tone: 'ok' },
  pushed: { label: '已推送分支', tone: 'ok' },
  resolved: { label: '已解决', tone: 'muted' },
  skipped: { label: '已跳过', tone: 'muted' },
  notified: { label: '仅通知', tone: 'muted' }
}

export function statusMeta(status: string, direct = false): StatusMeta {
  if (status === 'pushed' && direct) return { label: '已推主分支', tone: 'ok' }
  return STATUS[status] ?? { label: status, tone: 'muted' }
}

export const ACTIVE = ['received', 'triaging', 'queued', 'preparing', 'fixing', 'verifying', 'reviewing', 'committing']
// 正在跑的状态不能手动修复、跳过或关闭
export const BUSY = ['triaging', 'preparing', 'fixing', 'verifying', 'reviewing', 'committing']
export const CAN_FIX = ['escalated', 'skipped', 'failed', 'notified']

export const GROUPS: { key: IncidentGroup; label: string; empty: string }[] = [
  { key: 'attention', label: '需处理', empty: '没有需要你处理的事件。' },
  { key: 'active', label: '处理中', empty: '现在没有正在处理的事件。' },
  { key: 'review', label: '待合并', empty: '没有等待合并的 PR 或分支。' },
  { key: 'done', label: '已完成', empty: '还没有处理完的事件。' },
  { key: 'all', label: '全部', empty: '还没有事件。到「日志源」创建接入地址，让线上服务推送报错。' }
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
  reproduced: { label: '已复现', tone: 'ok' },
  not_reproduced: { label: '未复现', tone: 'warn' },
  skipped: { label: '无法用测试复现', tone: 'muted' }
}

export const ATTACK_LABEL: Record<string, { label: string; tone: Tone }> = {
  held: { label: '没有攻破', tone: 'ok' },
  found_and_fixed: { label: '漏洞已补修', tone: 'ok' },
  disputed: { label: '有争议', tone: 'bad' },
  skipped: { label: '没有写测试', tone: 'muted' },
  errored: { label: '没做成', tone: 'muted' }
}

export const REVIEW_LABEL: Record<string, { label: string; tone: Tone }> = {
  pass: { label: '审查通过', tone: 'ok' },
  fail: { label: '审查未通过', tone: 'bad' },
  error: { label: '审查出错', tone: 'muted' }
}

export const POLICY_LABEL: Record<string, string> = { pr: '开 PR', notify: '仅通知', direct: '直推主分支' }

export const DECISION_LABEL: Record<string, { label: string; tone: Tone }> = {
  fix: { label: '代码缺陷 · 建议修复', tone: 'accent' },
  skip: { label: '不需要修复', tone: 'muted' },
  escalate: { label: '转人工', tone: 'warn' }
}
