import { randomBytes } from 'node:crypto'
import { audit, createActionToken, findActionToken, getIncident, getQuestion, ticketForIncident, useActionToken } from './db.js'
import { answerQuestion, approveIncident, canRepush, manualFix, repushIncident } from './orchestrator.js'
import { now } from './util.js'
import { L } from './i18n.js'

// 通知卡片里的免登录操作链接：一次性、24 小时有效、只能对一个事件做一件事

const TTL_MS = 24 * 3600 * 1000

// fix: 手动修复；answer: 回答 AI 的提问（只能从它给的选项里选，不接受自由文本）；approve: 批准处理 GitHub Issue，或批准修工单
export function createAction(incidentId: string, kind: 'fix' | 'answer' | 'approve', round = 0): string {
  const token = randomBytes(24).toString('hex')
  createActionToken({ token, incident_id: incidentId, kind, round, expires_at: new Date(Date.now() + TTL_MS).toISOString() })
  return token
}

// 结果显示在点开链接的页面上，跟着内容语言走
const fail = (m: { zh: string; en: string }) => ({ ok: false, message: L(m) })
const USED = { zh: '这个链接已经用过了', en: 'This link has already been used' }

export function runAction(token: string, choice: number): { ok: boolean; message: string } {
  const action = findActionToken(token)
  if (!action || action.expires_at < now()) return fail({ zh: '链接无效或已过期', en: 'This link is invalid or has expired' })
  if (action.used_at) return fail(USED)
  const inc = getIncident(action.incident_id)
  if (!inc) return fail({ zh: '事件已被删除', en: 'The incident was deleted' })

  if (action.kind === 'answer') {
    const q = getQuestion(inc.id)
    const option = q?.options[choice]
    if (inc.status !== 'waiting' || !q || q.round !== action.round || !option) {
      return fail({ zh: '这个问题已经处理过了', en: 'This question has already been handled' })
    }
    if (!useActionToken(token)) return fail(USED)
    audit(inc.id, 'link_answer', { note: option })
    return answerQuestion(inc.id, option)
      ? { ok: true, message: L({ zh: `已选择「${option}」，AI 继续修复`, en: `You chose “${option}”. The AI is continuing the fix.` }) }
      : fail({ zh: '提交失败，请到 healloop 中处理', en: 'Couldn’t submit your choice. Handle it in healloop.' })
  }

  if (action.kind === 'approve') {
    if (inc.status !== 'pending') return fail({ zh: '事件状态已经变化，无需再审批', en: 'The incident’s status has changed, so there’s nothing to approve' })
    if (!useActionToken(token)) return fail(USED)
    audit(inc.id, 'link_approve')
    return approveIncident(inc.id)
      ? {
        ok: true,
        message: ticketForIncident(inc.id) ? L({ zh: '已批准，开始修复', en: 'Approved. The fix is starting.' }) : L({ zh: '已批准，开始分诊', en: 'Approved. Triage is starting.' })
      }
      : fail({ zh: '无法批准，请到 healloop 中处理', en: 'Couldn’t approve it. Handle it in healloop.' })
  }

  if (!['escalated', 'failed'].includes(inc.status)) return fail({ zh: '事件状态已经变化，无需再确认', en: 'The incident’s status has changed, so there’s nothing to approve' })
  if (!useActionToken(token)) return fail(USED)
  audit(inc.id, 'link_fix')
  // 改动已经提交、只是推送失败的，只重做推送，不从头修复
  if (canRepush(inc)) {
    return repushIncident(inc.id)
      ? { ok: true, message: L({ zh: '已通过，重新推送已有的改动', en: 'Approved. Pushing the existing change again.' }) }
      : fail({ zh: '无法重新推送，请到 healloop 中处理', en: 'Couldn’t push again. Handle it in healloop.' })
  }
  return manualFix(inc.id)
    ? { ok: true, message: L({ zh: '已通过，开始修复', en: 'Approved. The fix is starting.' }) }
    : fail({ zh: '无法开始修复，请到 healloop 中处理', en: 'Couldn’t start the fix. Handle it in healloop.' })
}

// 打开链接只返回页面，由页面脚本发 POST 执行：聊天软件的链接预览和安全扫描不会误触发。
// 每次请求时生成，语言跟着当前的内容语言
export const ACTION_PAGE = (): string => {
  const t = L({
    zh: { html: 'zh-CN', working: '处理中…', network: '网络错误，请刷新重试' },
    en: { html: 'en', working: 'Working…', network: 'Network error. Refresh the page to try again.' }
  })
  return `<!doctype html>
<html lang="${t.html}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>healloop</title>
<style>body{margin:0;background:#0d1117;color:#e6edf3;font:18px/1.6 -apple-system,"Segoe UI",sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center;padding:0 24px}.ok{color:#3fb950}.bad{color:#d29922}</style>
</head><body><div id="m">${t.working}</div>
<script>
fetch(location.href, { method: 'POST' }).then(r => r.json()).then(r => {
  const m = document.getElementById('m'); m.textContent = r.message; m.className = r.ok ? 'ok' : 'bad'
}).catch(() => { document.getElementById('m').textContent = ${JSON.stringify(t.network)} })
</script></body></html>`
}
