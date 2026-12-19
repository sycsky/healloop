import { createContext, useContext } from 'react'

// 外壳上的全局面板：AI 助手抽屉、⌘K 命令面板。顶栏、命令面板、页面里的按钮都通过它打开
export interface Shell {
  assistantOpen: boolean
  // draft：预填到输入框的文字（不会直接发送）
  openAssistant: (draft?: string) => void
  closeAssistant: () => void
  toggleAssistant: () => void
  openPalette: () => void
}

export const ShellCtx = createContext<Shell>({
  assistantOpen: false,
  openAssistant: () => {},
  closeAssistant: () => {},
  toggleAssistant: () => {},
  openPalette: () => {}
})

export const useShell = () => useContext(ShellCtx)
