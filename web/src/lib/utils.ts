import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { t } from '@/i18n'

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

export const errorText = (e: unknown, fallback = t('操作失败')): string => e instanceof Error ? e.message : fallback

// 解析后端存的 JSON 字段，坏数据不让页面崩
export function parseJson<T>(text: string | null | undefined): T | null {
  if (!text) return null
  try { return JSON.parse(text) as T } catch { return null }
}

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
