import './index.css'
import { loadLocale } from './i18n'
import { initTheme } from './lib/theme'

initTheme()
// 先装好语言词典再加载界面代码：界面模块顶层也会调用 t()
loadLocale().then(() => import('./mount'))
