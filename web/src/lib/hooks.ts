import { useEffect, useLayoutEffect, useRef, useState } from 'react'

// 定时刷新的「现在」，用于相对时间和进行中阶段的计时；intervalMs 为 null 时不刷新
export function useNow(intervalMs: number | null): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!intervalMs) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setV(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return v
}

// 高度由外面决定的列表能放下几行。元素的高度不能反过来跟着行数变，否则会来回跳
export function useFitRows<E extends HTMLElement>(rowHeight: number) {
  const ref = useRef<E>(null)
  const [rows, setRows] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setRows(Math.floor(el.clientHeight / rowHeight))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [rowHeight])
  return [ref, rows] as const
}
