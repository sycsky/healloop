import { getSetting } from './db.js'

// 内容语言：healloop 自己写出去的文字用哪种语言，包括给 AI 的提示词（AI 写的说明跟着它走）、
// 通知、复盘、PR 和提交信息、写进事件记录的说明和错误。设置项 language 控制，默认中文。
// 界面语言由各自的浏览器决定，和这里无关；接口返回的报错仍写中文，由前端按界面语言翻译
export type Lang = 'zh' | 'en'

export function lang(): Lang {
  return getSetting('language') === 'en' ? 'en' : 'zh'
}

// 两种语言写在一起，调用时按当前内容语言取。必须在用到时调用，不能在模块顶层求值，否则改设置不生效
export function L<T>(m: { zh: T; en: T }, l: Lang = lang()): T {
  return m[l]
}
