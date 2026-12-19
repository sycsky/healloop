import { t } from '@/i18n'

const pad = (n: number) => String(n).padStart(2, '0')

export const clock = (iso: string) => {
  const d = new Date(iso)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export const dateTime = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

// 列表里的「更新时间」：近的用相对时间，远的用日期
export function relativeTime(iso: string, now = Date.now()): string {
  const d = new Date(iso)
  const sec = Math.round((now - d.getTime()) / 1000)
  if (sec < 45) return t('刚刚')
  if (sec < 3600) return t('{n} 分钟前', { n: Math.max(1, Math.round(sec / 60)) })
  const today = new Date(now)
  if (sameDay(d, today)) return t('{n} 小时前', { n: Math.round(sec / 3600) })
  const yesterday = new Date(now - 86_400_000)
  if (sameDay(d, yesterday)) return t('昨天 {time}', { time: `${pad(d.getHours())}:${pad(d.getMinutes())}` })
  const md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  return d.getFullYear() === today.getFullYear() ? `${md} ${pad(d.getHours())}:${pad(d.getMinutes())}` : `${d.getFullYear()}-${md}`
}

// 流水线各阶段的耗时
export function duration(ms: number): string {
  if (ms < 1000) return ms <= 0 ? '0s' : '<1s'
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${pad(s % 60)}s`
  const h = Math.floor(m / 60)
  return `${h}h ${pad(m % 60)}m`
}
