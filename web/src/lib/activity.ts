import type { AuditRow } from '../api.js'
import type { Tone } from './status.js'
import { t, tServer } from '@/i18n'
import { parseJson } from './utils.js'

// 把审计记录翻译成人话，给事件详情右侧的「活动」用

export interface ActivityItem {
  id: string
  at: string
  text: string
  detail?: string
  tone: Tone
  href?: string
}

interface Detail {
  note?: string; reason?: string; source?: string; issue?: boolean; url?: string; confirmed?: boolean; decision?: { confidence?: number; duplicate_of?: string }
  // 工单
  ticket?: string; round?: number; name?: string; by?: 'ai' | 'human'; text?: string
  // 重复的事件
  id?: string; title?: string
}

// 后端按内容语言写的说明，两种都认
const APPROVED = /^(人工批准|Approved by a human)$/

export function buildActivity(audit: AuditRow[]): ActivityItem[] {
  const out: ActivityItem[] = []
  let prevKind = ''
  let merged = 0
  for (const a of audit) {
    const d = parseJson<Detail>(a.detail) ?? {}
    const note = d.note ?? ''
    const item = (text: string, tone: Tone = 'muted', detail?: string, href?: string) =>
      out.push({ id: a.id, at: a.created_at, text, tone, detail: detail || undefined, href })

    switch (a.kind) {
      case 'received':
        item(d.ticket ? t('收到工单（{source}）', { source: d.source ?? '' }) : d.issue ? t('收到 GitHub Issue（{source}）', { source: d.source ?? '' }) : d.source ? t('收到报错（{source}）', { source: d.source }) : t('收到报错'), 'accent')
        break
      case 'status_pending': item(t('等你审批'), 'warn'); break
      case 'status_received': if (note) item(t('已批准，进入分诊'), 'accent'); break
      case 'link_approve': item(t('在群消息里批准'), 'accent'); break
      case 'issue_retriggered': item(note === 'reopened' ? t('Issue 重新打开，再处理一次') : note === 'labeled' ? t('Issue 打了触发标签，再处理一次') : t('Issue 再次触发处理'), 'accent'); break
      case 'issue_typed': item(t('按 Issue 类型调整处理方式'), 'muted', note); break
      case 'issue_comment': item(t('在 Issue 下留了状态评论'), 'muted'); break
      case 'issue_closed': item(t('已关闭 GitHub Issue'), 'ok'); break
      case 'issue_sync_failed': item(t('更新 GitHub Issue 失败'), 'bad', note); break
      case 'ticket_updated': item(t('工单内容有更新，不打断处理')); break
      case 'ticket_round': item(t('工单再次发来，第 {n} 轮', { n: d.round ?? 1 }), 'accent'); break
      case 'triage_restarted': item(t('重新分诊'), 'muted', tServer(note)); break
      case 'duplicate_found': item(t('又收到同一个问题的反馈，已排除'), 'muted', d.title, d.id ? `#/incidents/${d.id}` : undefined); break
      case 'triage_pending': item(t('分诊：要改代码，等你批准'), 'warn', d.reason); break
      case 'ticket_hold': item(d.name ? t('AI 选了「{name}」，等你确认', { name: d.name }) : t('AI 没有选出按钮，等你来选'), 'warn', tServer(note)); break
      case 'ticket_click': item(t(d.by === 'ai' ? 'AI 点了「{name}」' : '人工点了「{name}」', { name: d.name ?? '' }), 'accent', d.text); break
      case 'ticket_delivered': item(t('业务系统已收到回调'), 'ok'); break
      case 'ticket_undelivered': item(t('回调没有送达'), 'bad', tServer(note)); break
      case 'ticket_resent': item(t('重新发送回调'), 'accent'); break
      case 'event_merged': {
        // 连续的合并只留一条，累加次数
        const last = out[out.length - 1]
        if (last && prevKind === 'event_merged') {
          merged++
          last.text = t('同样的报错又来了 {n} 次', { n: merged })
          last.at = a.created_at
        } else {
          merged = 1
          item(t('同样的报错又来了 {n} 次', { n: merged }))
        }
        break
      }
      case 'recovered': item(t('服务重启后重新分诊')); break
      case 'triage_start': item(t('开始分诊')); break
      case 'triage_queued': {
        const c = d.decision?.confidence
        item(typeof c === 'number' ? t('分诊：代码缺陷，建议修复（置信度 {c}）', { c }) : t('分诊：代码缺陷，建议修复'), 'accent', d.reason)
        break
      }
      case 'triage_escalated': item(t('分诊：转人工'), 'warn', d.reason); break
      case 'triage_skipped': item(d.decision?.duplicate_of ? t('分诊：重复，已排除') : t('分诊：跳过'), 'muted', d.reason); break
      case 'triage_notified': item(t('分诊：仅通知，不修复'), 'muted', d.reason); break
      case 'manual_fix': item(t('手动触发修复'), 'accent'); break
      case 'task_created': item(t('提交了需求'), 'accent'); break
      case 'link_fix': item(t('在群消息里确认修复'), 'accent'); break
      case 'assistant': item(d.confirmed ? t('你确认了 AI 助手的操作') : t('AI 助手执行了操作'), 'accent', note); break
      case 'link_answer': item(t('在群消息里做了选择'), 'accent', note); break
      case 'status_queued': if (APPROVED.test(note)) { item(t('已批准，排队修复'), 'accent'); break }
        item(note ? t('收到你的选择，继续修复') : t('排队修复'), 'accent', note.replace(/^(人工选择：|Human choice: )/, '')); break
      case 'status_fixing':
        item(prevKind === 'status_verifying' || prevKind === 'status_reviewing' ? t('返修') : t('开始修复'), 'accent')
        break
      case 'status_verifying': item(t('运行验证命令'), 'accent'); break
      case 'status_reviewing': item(t('对抗测试 / AI 审查'), 'accent'); break
      case 'status_committing': item(t('提交改动'), 'accent'); break
      case 'change_summary': item(t('改动说明'), 'muted', note); break
      case 'direct_downgraded': item(t('没有直推主分支'), 'warn', note); break
      case 'rebased': item(t('变基到主分支最新代码'), 'muted', note); break
      case 'manual_repush': item(t('重新推送已有的改动'), 'accent'); break
      case 'status_pr_opened': item(t('已开 PR'), 'ok', undefined, note || undefined); break
      case 'status_pushed': item(/主分支|直接推送/.test(note) ? t('已直接推送到主分支') : t('已推送分支'), 'ok', /主分支|直接推送/.test(note) ? undefined : note); break
      case 'status_waiting': item(t('修复暂停，等你选择'), 'warn', note); break
      case 'status_failed': item(t('修复失败'), 'bad', note); break
      case 'status_escalated': item(t('转人工@@activity'), 'warn', note); break
      case 'status_skipped': item(t('已跳过'), 'muted', note); break
      case 'status_resolved': item(t('已关闭'), 'muted', note); break
      case 'notify': item(note.replace(/(：|: )[\s\S]*$/, '') || t('已发送通知')); break
      case 'notify_failed': item(t('通知发送失败'), 'bad', note); break
      case 'pr_merged': item(t('PR 已合并'), 'ok'); break
      case 'learn': item(t('从你的修改中总结规范'), 'muted', note); break
      // 只用来记花费，或者给工单回调当依据
      case 'triage_log': case 'ticket_ask': case 'code_checked': break
      default: if (!a.kind.startsWith('status_')) item(a.kind)
    }
    prevKind = a.kind
  }
  return out
}
