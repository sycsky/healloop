// 终端输出的语言：跟着系统语言走，中文系统显示中文，其他都显示英文。
// 和内容语言（设置项 language）无关：启动时数据库还没打开，看终端的人也不一定是看网页的人
const locale = process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale
const chinese = /^zh/i.test(locale)

export const T = (zh: string, en: string): string => chinese ? zh : en

export const say = (zh: string, en: string): void => console.log(`[healloop] ${T(zh, en)}`)
export const warn = (zh: string, en: string): void => console.warn(`[healloop] ${T(zh, en)}`)

export function die(zh: string, en: string): never {
  console.error(`[healloop] ${T(zh, en)}`)
  process.exit(1)
}
