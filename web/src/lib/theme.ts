import { useSyncExternalStore } from 'react'

// 主题：跟随系统 / 浅色 / 深色，存在浏览器里。首帧由 index.html 的内联脚本按同样的规则先设好，
// 避免页面先闪一下深色；这里接管之后的切换和系统主题变化。
export type ThemePref = 'system' | 'light' | 'dark'
export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'hl-theme'
const media = window.matchMedia('(prefers-color-scheme: light)')
const listeners = new Set<() => void>()

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
  } catch { /* 忽略 */ }
  return 'system'
}

let pref: ThemePref = readPref()
const resolve = (): Theme => (pref === 'system' ? (media.matches ? 'light' : 'dark') : pref)
let snapshot = `${pref}:${resolve()}`

function apply() {
  const theme = resolve()
  const root = document.documentElement
  root.dataset.theme = theme
  root.style.colorScheme = theme
  snapshot = `${pref}:${theme}`
  listeners.forEach((fn) => fn())
}

export function initTheme() {
  apply()
  media.addEventListener('change', () => { if (pref === 'system') apply() })
}

export function setThemePref(next: ThemePref) {
  pref = next
  try { localStorage.setItem(STORAGE_KEY, next) } catch { /* 忽略 */ }
  apply()
}

export function useTheme(): { pref: ThemePref; theme: Theme } {
  const s = useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => listeners.delete(fn) },
    () => snapshot
  )
  const [p, theme] = s.split(':') as [ThemePref, Theme]
  return { pref: p, theme }
}
