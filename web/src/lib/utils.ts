import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { t } from '@/i18n'

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

export const errorText = (e: unknown, fallback = t('操作失败')): string => e instanceof Error ? e.message : fallback

// 只有本机能访问的地址
export const isLoopback = (host: string): boolean => /^(localhost|127\.[\d.]+|\[?::1\]?)$/.test(host)

// 解析后端存的 JSON 字段，坏数据不让页面崩
export function parseJson<T>(text: string | null | undefined): T | null {
  if (!text) return null
  try { return JSON.parse(text) as T } catch { return null }
}

// 手指操作的屏幕：不自动聚焦输入框，免得一进来就弹键盘、收起底栏
export const isTouch = () => window.matchMedia('(pointer: coarse)').matches

export const shortId = (id: string) => id.slice(-8).toUpperCase()

// GitHub /pull/12、GitLab /merge_requests/12、Gitea /pulls/12 末尾的编号
export const prNumber = (url: string): string => url.match(/\/(\d+)\/?$/)?.[1] ?? ''

export const money = (n: number) => `$${n < 1 ? n.toFixed(3) : n.toFixed(2)}`

export function compactNumber(n: number): string {
  if (n >= 10_000) return `${Math.round(n / 1000)}k`
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return String(n)
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

// 横向滚动的一排（标签页、设置分节）放不下时，把当前那个滚到中间。只动横向，不带着页面上下跳。
// 放到下一帧：路由的滚动恢复会在渲染后把滚过的元素恢复成上一页的位置，要在它之后再滚。返回取消函数
export function centerInRow(row: HTMLElement | null, selector: string): () => void {
  const frame = requestAnimationFrame(() => {
    const el = row?.querySelector<HTMLElement>(selector)
    if (!row || !el || row.scrollWidth <= row.clientWidth) return
    const a = row.getBoundingClientRect(), b = el.getBoundingClientRect()
    row.scrollLeft += b.left - a.left - (a.width - b.width) / 2
  })
  return () => cancelAnimationFrame(frame)
}
