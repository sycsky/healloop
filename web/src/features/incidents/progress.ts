import type { IncidentListItem } from '@/api'
import { ATTACK_LABEL, DECISION_LABEL, REPRO_LABEL, REVIEW_LABEL, type Tone } from '@/lib/status'
import { t } from '@/i18n'

// 收件箱每行的进度：列表接口没有审计明细，按状态和「走到过的最后一个阶段」估算在六步里的位置

export const TOTAL_STEPS = 6
const STEP_OF: Record<string, number> = { fixing: 3, verifying: 4, reviewing: 5, committing: 6 }
const STEP_NAME: Record<number, string> = { 2: t('分诊'), 3: t('修复@@step'), 4: t('验证@@step'), 5: t('审查@@step'), 6: t('提交@@step') }

export interface RowProgress { step: number; label: string; tone: Tone | 'done' }

export function rowProgress(inc: IncidentListItem): RowProgress {
  const reached = STEP_OF[inc.stage] ?? 3
  if (inc.ticket?.state === 'picking') return { step: 6, label: t('AI 正在选按钮'), tone: 'accent' }
  if (inc.ticket?.state === 'linked') return { step: 2, label: t('重复，等原事件的结果'), tone: 'accent' }
  // 工单处理完了，说明是怎么回复的、对方收到没有
  if (inc.ticket?.clicked && ['', 'undelivered'].includes(inc.ticket.state) && ['skipped', 'resolved', 'pushed'].includes(inc.status)) {
    const { clicked: name, delivered, state } = inc.ticket
    return {
      step: inc.run ? reached : 2, label: delivered ? t('已回复：{name}', { name }) : t('待送达：{name}', { name }),
      tone: state === 'undelivered' ? 'bad' : !delivered ? 'accent' : inc.status === 'skipped' ? 'muted' : 'done'
    }
  }
  switch (inc.status) {
    // GitHub Issue 在分诊之前审批，工单在分诊之后
    case 'pending': return { step: inc.ticket ? 2 : 1, label: t('等你审批'), tone: 'warn' }
    case 'received': return { step: 1, label: t('等待分诊'), tone: 'muted' }
    case 'triaging': return { step: 2, label: t('分诊中'), tone: 'accent' }
    case 'queued': return inc.run ? { step: reached, label: t('排队继续修复'), tone: 'accent' } : { step: 2, label: inc.kind === 'task' ? t('排队中') : t('排队修复'), tone: 'accent' }
    case 'preparing': return { step: 3, label: t('准备工作区'), tone: 'accent' }
    case 'fixing': return { step: 3, label: inc.kind === 'task' ? t('开发中') : t('修复中'), tone: 'accent' }
    case 'verifying': return { step: 4, label: t('验证中'), tone: 'accent' }
    case 'reviewing': return { step: 5, label: t('对抗测试 / 审查'), tone: 'accent' }
    case 'committing': return { step: 6, label: t('提交中'), tone: 'accent' }
    case 'waiting': return { step: reached, label: t('{step} · 已暂停', { step: STEP_NAME[reached] }), tone: 'warn' }
    case 'pr_opened': return { step: 6, label: t('已开 PR'), tone: 'done' }
    case 'pushed': return { step: 6, label: inc.direct ? t('已推主分支') : t('已推分支'), tone: 'done' }
    case 'failed': return inc.run ? { step: reached, label: t('{step}失败', { step: STEP_NAME[reached] }), tone: 'bad' } : { step: 2, label: t('失败'), tone: 'bad' }
    case 'escalated': return inc.run ? { step: reached, label: t('修复后转人工'), tone: 'warn' } : { step: 2, label: t('分诊转人工'), tone: 'warn' }
    case 'resolved': return inc.run?.status === 'success' ? { step: 6, label: t('已解决'), tone: 'muted' } : { step: inc.run ? reached : 2, label: t('已关闭'), tone: 'muted' }
    case 'skipped': return { step: inc.run ? reached : 2, label: inc.decision?.duplicate_of ? t('重复，已排除') : t('已跳过'), tone: 'muted' }
    case 'notified': return { step: 2, label: t('仅通知'), tone: 'muted' }
    default: return { step: 1, label: inc.status, tone: 'muted' }
  }
}

// 列表里的核实结论，用短标签
const SHORT: Record<string, string> = {
  reproduced: t('已复现'), not_reproduced: t('未复现'), skipped: t('无法复现'),
  held: t('未攻破'), found_and_fixed: t('漏洞已补修'), disputed: t('对抗有争议')
}

export function rowVerdicts(inc: IncidentListItem): { label: string; tone: Tone }[] {
  const out: { label: string; tone: Tone }[] = []
  const r = inc.run
  if (r) {
    if (REPRO_LABEL[r.repro]) out.push({ label: SHORT[r.repro], tone: REPRO_LABEL[r.repro].tone })
    if (r.attack && r.attack !== 'skipped' && r.attack !== 'errored' && ATTACK_LABEL[r.attack]) out.push({ label: SHORT[r.attack], tone: ATTACK_LABEL[r.attack].tone })
    if (REVIEW_LABEL[r.review] && r.review !== 'error') out.push(REVIEW_LABEL[r.review])
  } else if (inc.decision && DECISION_LABEL[inc.decision.action]) {
    const short: Record<string, string> = { fix: t('建议修复'), skip: t('无需修复'), escalate: t('建议转人工') }
    out.push({ label: short[inc.decision.action], tone: DECISION_LABEL[inc.decision.action].tone })
  }
  return out
}
