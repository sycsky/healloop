import { audit, clicksForTicket, dueClicks, getIncident, getSource, getTicket, setTicketState, updateClick } from './db.js'
import { emitIncident } from './bus.js'
import { ticketOptions } from './sources.js'
import { VERSION } from './config.js'
import { hmacHex, now } from './util.js'
import { L } from './i18n.js'
import { warn } from './term.js'
import type { TicketClick } from './types.js'

// 把点下的按钮回调给业务系统。先落库再发，重启不丢；同一个 delivery_id 可能发到多次，由对方去重。
// 对方暂时不可用就按间隔重试；明确拒绝（4xx）说明地址、签名或工单号有问题，重试没用，直接交给人

const RETRY_DELAYS = [10, 30, 120, 300, 900, 1800, 3600].map(s => s * 1000)
const TIMEOUT_MS = 10_000
const RETRYABLE = new Set([408, 425, 429])

// 正在发的工单：同一张工单的回调一次只发一个，保证先后顺序
const sending = new Set<string>()

function emit(incidentId: string): void {
  const inc = getIncident(incidentId)
  if (inc) emitIncident(inc)
}

type Result = { ok: true; status: number } | { ok: false; error: string; retry: boolean }

async function post(click: TicketClick, url: string, secret: string): Promise<Result> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      // 跟着跳转走会把 POST 变成 GET，对方收到的就不是这次回调了
      redirect: 'manual',
      headers: {
        'content-type': 'application/json',
        'user-agent': `healloop/${VERSION}`,
        ...(secret ? { 'x-signature': `sha256=${hmacHex(secret, click.body)}` } : {})
      },
      body: click.body,
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
    if (res.ok) {
      // 收到 2xx 就算送达，不等响应体
      void res.body?.cancel().catch(() => {})
      return { ok: true, status: res.status }
    }
    if (res.status >= 300 && res.status < 400) {
      void res.body?.cancel().catch(() => {})
      return { ok: false, retry: false, error: L({ zh: `HTTP ${res.status}：回调地址发生了跳转，请填最终地址`, en: `HTTP ${res.status}: the callback URL redirects. Enter the final URL.` }) }
    }
    const text = (await res.text().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 300)
    return { ok: false, retry: res.status >= 500 || RETRYABLE.has(res.status), error: `HTTP ${res.status}${text ? `: ${text}` : ''}` }
  } catch (e) {
    const cause = (e as any)?.cause?.message ?? (e as any)?.cause?.code
    const timedOut = e instanceof Error && e.name === 'TimeoutError'
    return {
      ok: false, retry: true,
      error: timedOut ? L({ zh: `${TIMEOUT_MS / 1000} 秒内没有响应`, en: `No response within ${TIMEOUT_MS / 1000} seconds` })
        : cause || (e instanceof Error ? e.message : String(e))
    }
  }
}

async function attempt(click: TicketClick): Promise<void> {
  const ticket = getTicket(click.ticket_id)
  if (!ticket) return
  const source = getSource(ticket.source_id)
  const url = source ? ticketOptions(source).callbackUrl : ''
  const r: Result = url ? await post(click, url, source!.secret) : {
    ok: false, retry: false,
    error: source
      ? L({ zh: '日志源没有填回调地址，填好后可以重新发送', en: 'The log source has no callback URL. Set it, then send again.' })
      : L({ zh: '日志源已经删除，发不出去', en: 'The log source was deleted, so this can’t be sent' })
  }
  const attempts = click.attempts + 1
  // 发送期间可能又点了别的按钮，或者事件被删了
  const latest = clicksForTicket(ticket.id)
  const cur = latest.find(c => c.id === click.id)
  if (!cur) return
  if (r.ok) {
    // 已经作废的也如实记成送达：对方确实收到了
    updateClick(click.id, { status: 'delivered', attempts, error: '', delivered_at: now() })
    audit(ticket.incident_id, 'ticket_delivered', { id: click.id, button: click.button, name: click.name, note: `HTTP ${r.status}` })
    if (getTicket(ticket.id)?.state === 'undelivered' && latest[0].id === click.id) setTicketState(ticket.id, '')
    return emit(ticket.incident_id)
  }
  if (cur.status !== 'sending') return
  const delay = r.retry ? RETRY_DELAYS[attempts - 1] : undefined
  if (delay != null) {
    updateClick(click.id, { attempts, error: r.error, next_at: new Date(Date.now() + delay).toISOString() })
    return emit(ticket.incident_id)
  }
  updateClick(click.id, { status: 'failed', attempts, error: r.error })
  audit(ticket.incident_id, 'ticket_undelivered', { id: click.id, button: click.button, name: click.name, attempts, note: r.error })
  setTicketState(ticket.id, 'undelivered')
  warn(`工单 ${ticket.external_id} 的回调没有送达: ${r.error}`, `Callback for ticket ${ticket.external_id} was not delivered: ${r.error}`)
  emit(ticket.incident_id)
}

// 发送所有到时间的回调；点下按钮后立即调用一次，其余靠定时器
export function sendDueClicks(): void {
  for (const click of dueClicks(now())) {
    if (sending.has(click.ticket_id)) continue
    sending.add(click.ticket_id)
    void attempt(click)
      .catch(e => warn(`工单回调出错: ${e instanceof Error ? e.message : e}`, `Ticket callback error: ${e instanceof Error ? e.message : e}`))
      .finally(() => {
        sending.delete(click.ticket_id)
        // 发送期间又点了一次的，接着发新的
        if (dueClicks(now()).some(c => c.ticket_id === click.ticket_id && c.id !== click.id)) sendDueClicks()
      })
  }
}

export function startCallbacks(): void {
  setInterval(sendDueClicks, 5000)
}
