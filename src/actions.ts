import { randomBytes } from 'node:crypto'
import { audit, createActionToken, findActionToken, getIncident, getQuestion, useActionToken } from './db.js'
import { answerQuestion, manualFix } from './orchestrator.js'
import { now } from './util.js'

// 通知卡片里的免登录操作链接：一次性、24 小时有效、只能对一个事件做一件事

const TTL_MS = 24 * 3600 * 1000

// fix: 手动修复；answer: 回答 AI 的提问（只能从它给的选项里选，不接受自由文本）
export function createAction(incidentId: string, kind: 'fix' | 'answer', round = 0): string {
  const token = randomBytes(24).toString('hex')
  createActionToken({ token, incident_id: incidentId, kind, round, expires_at: new Date(Date.now() + TTL_MS).toISOString() })
  return token
}

export function runAction(token: string, choice: number): { ok: boolean; message: string } {
  const action = findActionToken(token)
  if (!action || action.expires_at < now()) return { ok: false, message: '链接无效或已过期' }
  if (action.used_at) return { ok: false, message: '这个链接已经用过了' }
  const inc = getIncident(action.incident_id)
  if (!inc) return { ok: false, message: '事件已被删除' }

  if (action.kind === 'answer') {
    const q = getQuestion(inc.id)
    const option = q?.options[choice]
    if (inc.status !== 'waiting' || !q || q.round !== action.round || !option) {
      return { ok: false, message: '这个问题已经处理过了' }
    }
    if (!useActionToken(token)) return { ok: false, message: '这个链接已经用过了' }
    audit(inc.id, 'link_answer', { note: option })
    return answerQuestion(inc.id, option)
      ? { ok: true, message: `已选择「${option}」，AI 继续修复` }
      : { ok: false, message: '提交失败，请到 healloop 中处理' }
  }

  if (!['escalated', 'failed'].includes(inc.status)) return { ok: false, message: '事件状态已经变化，无需再确认' }
  if (!useActionToken(token)) return { ok: false, message: '这个链接已经用过了' }
  audit(inc.id, 'link_fix')
  return manualFix(inc.id)
    ? { ok: true, message: '已通过，开始修复' }
    : { ok: false, message: '无法开始修复，请到 healloop 中处理' }
}

// 打开链接只返回页面，由页面脚本发 POST 执行：聊天软件的链接预览和安全扫描不会误触发
export const ACTION_PAGE = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>healloop</title>
<style>body{margin:0;background:#0d1117;color:#e6edf3;font:18px/1.6 -apple-system,"Segoe UI",sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center;padding:0 24px}.ok{color:#3fb950}.bad{color:#d29922}</style>
</head><body><div id="m">处理中…</div>
<script>
fetch(location.href, { method: 'POST' }).then(r => r.json()).then(r => {
  const m = document.getElementById('m'); m.textContent = r.message; m.className = r.ok ? 'ok' : 'bad'
}).catch(() => { document.getElementById('m').textContent = '网络错误，请刷新重试' })
</script></body></html>`
