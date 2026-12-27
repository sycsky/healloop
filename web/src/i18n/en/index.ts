// 英文词典：按功能区拆成几个文件，这里合并。key 是界面上的中文原文。
// 英文界面用它，其他语言没译到的句子也显示它（见 ../index.ts 的 loadLocale）；类型 MsgKey 由这里的 key 推出，
// 所以 t('某句中文') 如果没有英文译文，类型检查就会报错。
import about from './about'
import access from './access'
import assistant from './assistant'
import common from './common'
import core from './core'
import engine from './engine'
import incidents from './incidents'
import layout from './layout'
import overview from './overview'
import repos from './repos'
import server, { patterns as serverPatterns } from './server'
import settings from './settings'
import sources from './sources'

export type Entry = string | ((v: Record<string, unknown>) => string)

export const messages = {
  ...about,
  ...access,
  ...common,
  ...core,
  ...engine,
  ...layout,
  ...overview,
  ...incidents,
  ...repos,
  ...sources,
  ...settings,
  ...assistant,
  ...server,
}

export type MsgKey = keyof typeof messages
// 其他语言的词典用这个类型：key 写错会报错，缺的显示英文
export type Messages = Partial<Record<MsgKey, Entry>>
export { serverPatterns }
