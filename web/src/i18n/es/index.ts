// 西班牙文词典：按功能区拆成几个文件，这里合并。只在西班牙文界面按需加载（见 ../index.ts 的 loadLocale）
import type { Messages } from '../en'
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

export const messages: Messages = {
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

export { serverPatterns }
