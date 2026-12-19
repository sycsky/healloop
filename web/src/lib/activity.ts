import type { AuditRow } from '../api.js'
import type { Tone } from './status.js'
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

interface Detail { note?: string; reason?: string; source?: string; url?: string; decision?: { confidence?: number } }

export function buildActivity(audit: AuditRow[]): ActivityItem[] {
  const out: ActivityItem[] = []
  let prevKind = ''
  for (const a of audit) {
    const d = parseJson<Detail>(a.detail) ?? {}
    const note = d.note ?? ''
    const item = (text: string, tone: Tone = 'muted', detail?: string, href?: string) =>
      out.push({ id: a.id, at: a.created_at, text, tone, detail: detail || undefined, href })

    switch (a.kind) {
      case 'received': item(d.source ? `收到报错（${d.source}）` : '收到报错', 'accent'); break
      case 'event_merged': {
        // 连续的合并只留一条，累加次数
        const last = out[out.length - 1]
        const n = last?.text.match(/^同样的报错又来了 (\d+) 次$/)
        if (n && prevKind === 'event_merged') {
          last.text = `同样的报错又来了 ${Number(n[1]) + 1} 次`
          last.at = a.created_at
        } else item('同样的报错又来了 1 次')
        break
      }
      case 'recovered': item('服务重启后重新分诊'); break
      case 'triage_start': item('开始分诊'); break
      case 'triage_queued': {
        const c = d.decision?.confidence
        item(`分诊：代码缺陷，建议修复${typeof c === 'number' ? `（置信度 ${c}）` : ''}`, 'accent', d.reason)
        break
      }
      case 'triage_escalated': item('分诊：转人工', 'warn', d.reason); break
      case 'triage_skipped': item('分诊：跳过', 'muted', d.reason); break
      case 'triage_notified': item('分诊：仅通知，不修复', 'muted', d.reason); break
      case 'manual_fix': item('手动触发修复', 'accent'); break
      case 'link_fix': item('在群消息里确认修复', 'accent'); break
      case 'link_answer': item('在群消息里做了选择', 'accent', note); break
      case 'status_queued': item(note ? '收到你的选择，继续修复' : '排队修复', 'accent', note.replace(/^人工选择：/, '')); break
      case 'status_fixing':
        item(prevKind === 'status_verifying' || prevKind === 'status_reviewing' ? '返修' : '开始修复', 'accent')
        break
      case 'status_verifying': item('运行验证命令', 'accent'); break
      case 'status_reviewing': item('对抗测试 / AI 审查', 'accent'); break
      case 'status_committing': item('提交改动', 'accent'); break
      case 'change_summary': item('改动说明', 'muted', note); break
      case 'direct_downgraded': item('没有直推主分支', 'warn', note); break
      case 'status_pr_opened': item('已开 PR', 'ok', undefined, note || undefined); break
      case 'status_pushed': item(/主分支|直接推送/.test(note) ? '已直接推送到主分支' : '已推送分支', 'ok', /主分支|直接推送/.test(note) ? undefined : note); break
      case 'status_waiting': item('修复暂停，等你选择', 'warn', note); break
      case 'status_failed': item('修复失败', 'bad', note); break
      case 'status_escalated': item('转人工', 'warn', note); break
      case 'status_skipped': item('已跳过', 'muted', note); break
      case 'status_resolved': item('已关闭', 'muted', note); break
      case 'notify': item(note.replace(/：.*$/, '') || '已发送通知'); break
      case 'notify_failed': item('通知发送失败', 'bad', note); break
      case 'pr_merged': item('PR 已合并', 'ok'); break
      case 'learn': item('从你的修改中总结规范', 'muted', note); break
      case 'triage_log': break
      default: if (!a.kind.startsWith('status_')) item(a.kind)
    }
    prevKind = a.kind
  }
  return out
}
