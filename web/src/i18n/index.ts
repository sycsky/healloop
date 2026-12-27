import { createElement, Fragment, type ReactNode } from 'react'
import type { Entry, MsgKey } from './en'

// 界面语言。中文原文就是 key：简体中文界面直接显示 key，其他语言查各自目录里的词典。
// 词典按需加载；切换语言会刷新页面，所以模块顶层调用 t() 也拿得到对的语言。
// 加一种语言：照 ./en 建一个目录，再登记到下面的 LANGS 和 LOCALES。没译到的句子会显示英文

export type Lang = 'zh' | 'zh-TW' | 'en' | 'ja' | 'ko' | 'es'
export type { MsgKey }

export type Pattern = [RegExp, (m: RegExpMatchArray) => string]
export interface Locale { messages: Record<string, Entry>; serverPatterns: Pattern[] }

// 语言名和切换提示用各自的文字写，不翻译：看不懂当前语言的人也认得出自己的
export const LANGS: { id: Lang; name: string; switchTo: string }[] = [
  { id: 'zh', name: '简体中文', switchTo: '切换到简体中文' },
  { id: 'zh-TW', name: '繁體中文', switchTo: '切換到繁體中文' },
  { id: 'en', name: 'English', switchTo: 'Switch to English' },
  { id: 'ja', name: '日本語', switchTo: '日本語に切り替え' },
  { id: 'ko', name: '한국어', switchTo: '한국어로 전환' },
  { id: 'es', name: 'Español', switchTo: 'Cambiar a español' }
]

const LOCALES: Record<Exclude<Lang, 'zh'>, () => Promise<Locale>> = {
  en: () => import('./en'),
  'zh-TW': () => import('./zh-TW'),
  ja: () => import('./ja'),
  ko: () => import('./ko'),
  es: () => import('./es')
}

/** 写在 lang 属性里的语言代码 */
export const htmlLang = (l: Lang) => (l === 'zh' ? 'zh-CN' : l)

const STORAGE_KEY = 'hl-lang'

// 浏览器的一个语言代码对应哪种界面语言，比如 zh-HK → 繁体、es-MX → 西班牙语
function match(tag: string): Lang | undefined {
  const l = tag.toLowerCase()
  if (/^zh\b/.test(l)) return /-hant\b/.test(l) || (/-(tw|hk|mo)\b/.test(l) && !/-hans\b/.test(l)) ? 'zh-TW' : 'zh'
  const base = l.split('-')[0]
  return LANGS.find((x) => x.id === base)?.id
}

function savedLang(): Lang | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return LANGS.find((x) => x.id === saved)?.id ?? null
  } catch { return null /* 隐私模式下 localStorage 可能不可用 */ }
}

// 浏览器的语言按偏好排序，取第一个支持的；都不支持用英文
function browserLang(): Lang {
  const prefs = navigator.languages?.length ? navigator.languages : [navigator.language]
  for (const p of prefs) {
    const l = match(p ?? '')
    if (l) return l
  }
  return 'en'
}

/** 用户选的语言；auto 是没选过，跟随浏览器 */
export const langPref: Lang | 'auto' = savedLang() ?? 'auto'
export const lang: Lang = langPref === 'auto' ? browserLang() : langPref
export const isChinese = lang === 'zh' || lang === 'zh-TW'

let dict: Record<string, Entry> | null = null
let patterns: Pattern[] = []

export async function loadLocale() {
  document.documentElement.lang = htmlLang(lang)
  if (lang !== 'zh') {
    // 没译到的：繁体显示简体原文，其他语言显示英文
    const [own, en] = await Promise.all([LOCALES[lang](), isChinese ? null : LOCALES.en()])
    dict = { ...en?.messages, ...own.messages }
    patterns = own === en ? own.serverPatterns : [...own.serverPatterns, ...(en?.serverPatterns ?? [])]
  }
  document.title = t('healloop 自动修复')
}

export function setLang(next: Lang | 'auto') {
  if (next === langPref) return
  try {
    if (next === 'auto') localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, next)
  } catch { /* 忽略 */ }
  location.reload()
}

type Vars = Record<string, string | number>

// 同一句中文在不同地方要不同译法时，key 写成「修复@@step」，中文界面只显示 @@ 前面的部分
function template(key: string, vars: Record<string, unknown> | undefined): string {
  if (dict) {
    const e = dict[key]
    if (e !== undefined) return typeof e === 'function' ? e(vars ?? {}) : e
    if (import.meta.env.DEV) console.warn(`[i18n] missing ${lang} for`, key)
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

/** 后端返回的报错和说明是中文；其他语言的界面能对上的就翻译（整句或各语言 server.ts 里的句式），对不上的原样显示 */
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
