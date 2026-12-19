import { createElement, Fragment, type ReactNode } from 'react'
import type { Entry, MsgKey } from './en'

// 界面语言。中文原文就是 key：中文界面直接显示 key，英文界面查 ./en 的词典。
// 词典只在英文界面按需加载；切换语言会刷新页面，所以模块顶层调用 t() 也拿得到对的语言。

export type Lang = 'zh' | 'en'
export type { MsgKey }

const STORAGE_KEY = 'hl-lang'

function detect(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'zh' || saved === 'en') return saved
  } catch { /* 隐私模式下 localStorage 可能不可用 */ }
  const prefs = navigator.languages?.length ? navigator.languages : [navigator.language]
  return prefs.some((l) => /^zh\b/i.test(l)) ? 'zh' : 'en'
}

export const lang: Lang = detect()

let dict: Record<string, Entry> | null = null
let patterns: [RegExp, (m: RegExpMatchArray) => string][] = []

export async function loadLocale() {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
  if (lang === 'en') {
    const en = await import('./en')
    dict = en.messages
    patterns = en.serverPatterns
  }
  document.title = t('healloop 自动修复')
}

export function setLang(next: Lang) {
  if (next === lang) return
  try { localStorage.setItem(STORAGE_KEY, next) } catch { /* 忽略 */ }
  location.reload()
}

type Vars = Record<string, string | number>

// 同一句中文在不同地方要不同译法时，key 写成「修复@@step」，中文界面只显示 @@ 前面的部分
function template(key: string, vars: Record<string, unknown> | undefined): string {
  if (dict) {
    const e = dict[key]
    if (e !== undefined) return typeof e === 'function' ? e(vars ?? {}) : e
    if (import.meta.env.DEV) console.warn('[i18n] missing English for', key)
  }
  const at = key.indexOf('@@')
  return at >= 0 ? key.slice(0, at) : key
}

/** 翻译一句界面文字。占位符写成 {name}，由 vars 填入 */
export function t(key: MsgKey, vars?: Vars): string {
  const s = template(key, vars)
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s
}

/**
 * 句子里要嵌元素（加粗、链接、代码）时用：vars 的值可以是 React 节点。
 * 英文要按数量变复数时，另外传一个数字 count 给词典里的函数用。
 */
export function tr(key: MsgKey, vars: Record<string, ReactNode>): ReactNode {
  const parts = template(key, vars).split(/\{(\w+)\}/)
  return createElement(Fragment, null, ...parts.map((p, i) => (i % 2 === 0 ? p : createElement(Fragment, { key: i }, vars[p] ?? `{${p}}`))))
}

/** 后端返回的报错和说明是中文；英文界面能对上的就翻译（整句或 en/server.ts 的句式），对不上的原样显示 */
export function tServer(message: string): string
export function tServer(message: string | null | undefined): string | null | undefined
export function tServer(message: string | null | undefined) {
  if (!dict || !message) return message
  const e = dict[message]
  if (typeof e === 'string') return e
  for (const [re, fn] of patterns) {
    const m = message.match(re)
    if (m) return fn(m)
  }
  return message
}
