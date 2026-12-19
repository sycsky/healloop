import { createHmac } from 'node:crypto'
import { getSetting } from './db.js'
import { L } from './i18n.js'
import { redact, tail } from './util.js'

// 通知渠道：同一张卡片按各平台的格式发出去。卡片正文来自日志，不可信：
// 能用纯文本的渠道用纯文本，只能用 Markdown 的渠道先转义，链接只出现在按钮里

export interface Card {
  title: string
  color: 'red' | 'orange' | 'green' | 'blue' | 'purple'
  lines: string[]
  buttons: { text: string; url: string }[]
}

export interface Channel {
  id: string
  label: string
  configured(): boolean
  send(card: Card): Promise<void>
}

const setting = (k: string) => getSetting(k).trim()
// 机器人若设置了「自定义关键词」安全校验，标题里固定带 healloop 便于匹配
const titleOf = (card: Card) => `[healloop] ${card.title}`

async function postJson(label: string, url: string, body: unknown): Promise<{ status: number; text: string; json: any }> {
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000)
    })
  } catch (e: any) {
    const reason = e?.cause?.message ?? e?.message ?? e
    throw new Error(redact(L({ zh: `无法连接${label}: ${reason}`, en: `Couldn’t connect to ${label}: ${reason}` }), [url]))
  }
  const text = await res.text()
  let json: any = null
  try { json = JSON.parse(text) } catch { /* 非 JSON 响应 */ }
  return { status: res.status, text: redact(text, [url]), json }
}

// 钉钉、企业微信的 Markdown：去掉能拼出链接、图片、HTML 标签和引用的字符
const mdLoose = (s: string) => s
  .replace(/\[/g, '［').replace(/\]/g, '］').replace(/</g, '＜').replace(/>/g, '＞')
  .replace(/^(\s*)#/gm, '$1＃')

// Discord 支持反斜杠转义
const mdDiscord = (s: string) => s.replace(/([\\*_~`|[\]<>#])/g, '\\$1')

const cut = (s: string, max: number) => s.length > max ? `${s.slice(0, max - 1)}…` : s

function cutBytes(s: string, max: number): string {
  if (Buffer.byteLength(s) <= max) return s
  let out = s
  while (Buffer.byteLength(out) > max - 3) out = out.slice(0, Math.floor(out.length * 0.9))
  return `${out}…`
}

// 机器人安全校验失败时附在报错后面的提示
const HINT = {
  sign: { zh: '（签名密钥不对，或本机时间偏差过大）', en: ' (wrong signing secret, or this machine’s clock is off)' },
  dingSign: { zh: '（加签密钥不对，或本机时间偏差过大）', en: ' (wrong signing secret, or this machine’s clock is off)' },
  keyword: { zh: '（关键词校验未通过，请把关键词设为 healloop）', en: ' (keyword check failed; set the keyword to healloop)' },
  ip: { zh: '（本机 IP 不在机器人白名单内）', en: ' (this machine’s IP isn’t on the bot’s allowlist)' }
}

const feishu: Channel = {
  id: 'feishu',
  get label() { return L({ zh: '飞书', en: 'Feishu' }) },
  configured: () => /^https?:\/\//.test(setting('feishu_webhook')),
  async send(card) {
    const webhook = setting('feishu_webhook')
    if (!/^https?:\/\//.test(webhook)) throw new Error(L({ zh: '飞书 Webhook 地址未配置或格式不对', en: 'The Feishu webhook URL is missing or invalid' }))
    const secret = setting('feishu_secret')
    const body: Record<string, unknown> = {
      msg_type: 'interactive',
      card: {
        schema: '2.0',
        header: { template: card.color, title: { tag: 'plain_text', content: titleOf(card) } },
        body: {
          elements: [
            // 只用纯文本，避免被当成 @所有人或链接解析
            { tag: 'div', text: { tag: 'plain_text', content: card.lines.join('\n') } },
            ...card.buttons.map(b => ({
              tag: 'button', type: 'default',
              text: { tag: 'plain_text', content: b.text },
              behaviors: [{ type: 'open_url', default_url: b.url }]
            }))
          ]
        }
      }
    }
    if (secret) {
      const timestamp = String(Math.floor(Date.now() / 1000))
      body.timestamp = timestamp
      // 飞书的签名方式：以 "时间戳\n密钥" 作为 HMAC 密钥，对空内容求摘要
      body.sign = createHmac('sha256', `${timestamp}\n${secret}`).digest('base64')
    }
    const r = await postJson(feishu.label, webhook, body)
    if (r.status >= 300 || r.json?.code !== 0) {
      const code = r.json?.code
      const hint = code === 19021 ? L(HINT.sign) : code === 19024 ? L(HINT.keyword) : code === 19022 ? L(HINT.ip) : ''
      const msg = r.json?.msg ?? `HTTP ${r.status} ${tail(r.text, 200)}`
      throw new Error(L({ zh: `飞书返回错误: ${msg}${hint}`, en: `Feishu returned an error: ${msg}${hint}` }))
    }
  }
}

const dingtalk: Channel = {
  id: 'dingtalk',
  get label() { return L({ zh: '钉钉', en: 'DingTalk' }) },
  configured: () => /^https?:\/\//.test(setting('dingtalk_webhook')),
  async send(card) {
    let url = setting('dingtalk_webhook')
    if (!/^https?:\/\//.test(url)) throw new Error(L({ zh: '钉钉 Webhook 地址未配置或格式不对', en: 'The DingTalk webhook URL is missing or invalid' }))
    const secret = setting('dingtalk_secret')
    if (secret) {
      // 钉钉的加签：对 "毫秒时间戳\n密钥" 用密钥做 HMAC，放在地址参数里
      const timestamp = String(Date.now())
      const sign = createHmac('sha256', secret).update(`${timestamp}\n${secret}`).digest('base64')
      url += `${url.includes('?') ? '&' : '?'}timestamp=${timestamp}&sign=${encodeURIComponent(sign)}`
    }
    // 钉钉 Markdown 单个换行不生效，每行之间空一行
    const text = [`### ${titleOf(card)}`, ...card.lines.map(l => mdLoose(l).replace(/\n/g, '\n\n'))].join('\n\n')
    const r = await postJson(dingtalk.label, url, {
      msgtype: 'actionCard',
      actionCard: {
        title: titleOf(card),
        text: cut(text, 18000),
        btnOrientation: '0',
        btns: card.buttons.map(b => ({ title: b.text, actionURL: b.url }))
      }
    })
    if (r.status >= 300 || r.json?.errcode !== 0) {
      const msg = String(r.json?.errmsg ?? '')
      const hint = /keyword/i.test(msg) ? L(HINT.keyword) : /sign/i.test(msg) ? L(HINT.dingSign) : /ip/i.test(msg) ? L(HINT.ip) : ''
      const detail = msg || `HTTP ${r.status} ${tail(r.text, 200)}`
      throw new Error(L({ zh: `钉钉返回错误: ${detail}${hint}`, en: `DingTalk returned an error: ${detail}${hint}` }))
    }
  }
}

const WECOM_COLOR: Record<Card['color'], string> = { red: 'warning', orange: 'warning', green: 'info', blue: 'comment', purple: 'comment' }

const wecom: Channel = {
  id: 'wecom',
  get label() { return L({ zh: '企业微信', en: 'WeCom' }) },
  configured: () => /^https?:\/\//.test(setting('wecom_webhook')),
  async send(card) {
    const url = setting('wecom_webhook')
    if (!/^https?:\/\//.test(url)) throw new Error(L({ zh: '企业微信 Webhook 地址未配置或格式不对', en: 'The WeCom webhook URL is missing or invalid' }))
    const links = card.buttons.map(b => `[${mdLoose(b.text)}](${b.url})`).join(L({ zh: '　', en: ' · ' }))
    const head = `**<font color="${WECOM_COLOR[card.color]}">${titleOf(card)}</font>**`
    // 消息上限 4096 字节，正文截断，保证链接完整
    const body = cutBytes(card.lines.map(mdLoose).join('\n'), 4000 - Buffer.byteLength(head + links) - 4)
    const r = await postJson(wecom.label, url, { msgtype: 'markdown', markdown: { content: `${head}\n${body}\n${links}` } })
    if (r.status >= 300 || r.json?.errcode !== 0) {
      const detail = r.json?.errmsg ?? `HTTP ${r.status} ${tail(r.text, 200)}`
      throw new Error(L({ zh: `企业微信返回错误: ${detail}`, en: `WeCom returned an error: ${detail}` }))
    }
  }
}

const SLACK_ICON: Record<Card['color'], string> = { red: '🔴', orange: '🟠', green: '🟢', blue: '🔵', purple: '🟣' }

const slack: Channel = {
  id: 'slack',
  label: 'Slack',
  configured: () => /^https:\/\//.test(setting('slack_webhook')),
  async send(card) {
    const url = setting('slack_webhook')
    if (!/^https:\/\//.test(url)) throw new Error(L({ zh: 'Slack Incoming Webhook 地址未配置或格式不对', en: 'The Slack incoming webhook URL is missing or invalid' }))
    const title = `${SLACK_ICON[card.color]} ${titleOf(card)}`
    const r = await postJson('Slack', url, {
      text: title,
      blocks: [
        { type: 'header', text: { type: 'plain_text', text: cut(title, 150) } },
        // plain_text 不解析 @channel 和链接
        { type: 'section', text: { type: 'plain_text', text: cut(card.lines.join('\n'), 3000) } },
        ...(card.buttons.length ? [{
          type: 'actions',
          elements: card.buttons.slice(0, 25).map((b, i) => ({
            type: 'button', action_id: `healloop_${i}`, url: b.url, text: { type: 'plain_text', text: cut(b.text, 75) }
          }))
        }] : [])
      ]
    })
    if (r.status >= 300) {
      const detail = `HTTP ${r.status} ${tail(r.text, 200)}`
      throw new Error(L({ zh: `Slack 返回错误: ${detail}`, en: `Slack returned an error: ${detail}` }))
    }
  }
}

const DISCORD_COLOR: Record<Card['color'], number> = { red: 0xf85149, orange: 0xd29922, green: 0x3fb950, blue: 0x58a6ff, purple: 0xa371f7 }

const discord: Channel = {
  id: 'discord',
  label: 'Discord',
  configured: () => /^https:\/\//.test(setting('discord_webhook')),
  async send(card) {
    const url = setting('discord_webhook')
    if (!/^https:\/\//.test(url)) throw new Error(L({ zh: 'Discord Webhook 地址未配置或格式不对', en: 'The Discord webhook URL is missing or invalid' }))
    const links = card.buttons.map(b => `[${mdDiscord(b.text)}](${b.url})`).join(' · ')
    const r = await postJson('Discord', url, {
      username: 'healloop',
      allowed_mentions: { parse: [] },
      embeds: [{
        title: cut(titleOf(card), 256),
        color: DISCORD_COLOR[card.color],
        description: `${cut(card.lines.map(mdDiscord).join('\n'), 4000 - links.length)}\n\n${links}`
      }]
    })
    if (r.status >= 300) {
      const detail = `HTTP ${r.status} ${tail(r.text, 200)}`
      throw new Error(L({ zh: `Discord 返回错误: ${detail}`, en: `Discord returned an error: ${detail}` }))
    }
  }
}

export const CHANNELS: Channel[] = [feishu, dingtalk, wecom, slack, discord]

export const configuredChannels = () => CHANNELS.filter(c => c.configured())
