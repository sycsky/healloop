import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { Bell, BookOpen, ExternalLink, GitBranch, Globe, Inbox, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Logo } from '@/components/layout/Logo'
import { useShell } from '@/components/layout/shell'
import { isChinese, t } from '@/i18n'
import { useHealth } from '@/lib/queries'

// 官网宣传页的控制台版。内容写在这里，不嵌官网：官网禁止被嵌入，而且打开控制台不该向外发请求

const SITE = isChinese ? 'https://healloop.dev/zh/' : 'https://healloop.dev/'

const RUN: [time: string, title: string, text: string][] = [
  ['0:00', t('接住@@about'), t('结算接口连着崩了六次。healloop 把它们算成一个事件，不会响六次告警。')],
  ['0:15', t('分诊@@about'), t('它读代码，判断这是代码缺陷，要修。同一批里的数据库连接超时改代码没用，直接跳过。')],
  ['3:06', t('复现@@about'), t('把旧代码换回来跑新写的测试，必须和线上以同样的方式失败；换回修好的代码，必须通过。')],
  ['4:47', t('攻击@@about'), t('另一个没参与修复的 AI 写测试来攻破它，还真找到了：订单里没有商品时，照样会崩。')],
  ['4:55', t('补修@@about'), t('修复被退回去补好，再把检查全部跑一遍。攻击用的测试一起提交，以后就是回归测试。')],
  ['5:02', t('交付@@about'), t('只读审查通过，分支推送出去。配好访问令牌，healloop 会直接开 PR。')]
]

const GATES: [title: string, need: string, otherwise: string][] = [
  [t('验证@@about'), t('你仓库自己的构建、Lint、测试命令全部通过。'), t('把输出交回编码引擎返修，最多 3 轮。还是不过就停下，不提交任何代码。')],
  [t('复现核实@@about'), t('新写的测试在旧代码上失败，异常类型、错误信息、出错文件都和线上一致；在修好的代码上通过。'), t('让 AI 修正一次。还不行，PR 会写明「未复现」和原因。')],
  [t('对抗测试@@about'), t('另一个没参与修复的 AI 写新测试，攻不破这次修复。'), t('攻破了就补修。双方仍有分歧，这些测试会在 PR 里列为「有争议」。')],
  [t('独立审查@@about'), t('全新的只读会话确认：根因真的修掉了，其他调用方不受影响。'), t('返工一次。仍不通过，PR 标题直接写「审查未通过」。')]
]

function Section({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="m-0 text-lg font-semibold tracking-tight">{title}</h2>
      <p className="mt-1 mb-4 max-w-3xl text-[13px] leading-relaxed text-fg-3">{lead}</p>
      {children}
    </section>
  )
}

function More({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action: ReactNode }) {
  return (
    <Card className="flex flex-col gap-2 p-4">
      <h3 className="m-0 flex items-center gap-2 text-sm font-semibold [&_svg]:size-4 [&_svg]:text-fg-3">{icon}{title}</h3>
      <p className="m-0 flex-1 text-[13px] leading-relaxed text-fg-2">{text}</p>
      <div className="text-[13px]">{action}</div>
    </Card>
  )
}

export function AboutPage() {
  const version = useHealth().data?.version
  const shell = useShell()
  const link = 'text-accent-fg no-underline hover:underline'
  return (
    <div className="flex flex-col gap-9">
      <Card className="flex flex-col items-start gap-4 p-6 @3xl:p-9">
        <div className="flex items-center gap-2.5 text-[13px] text-fg-3"><Logo /><span className="font-semibold text-fg">healloop</span>{version && <span>v{version}</span>}</div>
        <h1 className="m-0 text-3xl font-semibold tracking-tight @3xl:text-4xl">{t('你睡觉，它修 Bug。')}</h1>
        <p className="m-0 max-w-2xl text-[15px] leading-relaxed text-fg-2">{t('healloop 是开源、自托管的自动修复 Agent。线上一报错，它先写测试复现，再动手修复，再派另一个 AI 专门攻击这次修复，最后开一张附上证据的 PR。')}</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="primary"><a href={SITE} target="_blank" rel="noreferrer"><Globe />{t('打开官网')}</a></Button>
          <Button asChild><a href={`${SITE}docs/`} target="_blank" rel="noreferrer"><BookOpen />{t('看文档')}</a></Button>
          <Button asChild><a href="https://github.com/sycsky/healloop" target="_blank" rel="noreferrer"><ExternalLink />GitHub</a></Button>
        </div>
      </Card>

      <Section title={t('一个报错，从头到尾')} lead={t('一次真实运行的记录：healloop 用 OpenCode 和 DeepSeek Flash 处理一个小演示项目，全程 5 分 02 秒。')}>
        <Card className="overflow-hidden">
          <ol className="m-0 list-none divide-y divide-surface-3 p-0">
            {RUN.map(([time, title, text]) => (
              <li key={time} className="grid grid-cols-[44px_minmax(0,1fr)] gap-x-3 gap-y-1 px-4 py-3.5 text-[13px] @3xl:grid-cols-[56px_120px_minmax(0,1fr)] @3xl:px-5">
                <span className="font-mono text-fg-3 tabular-nums">{time}</span>
                <h3 className="m-0 text-[13px] font-semibold">{title}</h3>
                <p className="m-0 leading-relaxed text-fg-2 col-start-2 @3xl:col-start-3">{text}</p>
              </li>
            ))}
          </ol>
        </Card>
      </Section>

      <Section title={t('AI 说修好了，不算数')} lead={t('每次修复都要过四道关。没过，就带着原因退回去重修。重修后还有疑点，PR 上会明明白白写出来。')}>
        <div className="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
          {GATES.map(([title, need, otherwise]) => (
            <Card key={title} className="p-4 text-[13px] leading-relaxed">
              <h3 className="m-0 text-sm font-semibold">{title}</h3>
              <p className="mt-1.5 mb-0 text-fg-2">{need}</p>
              <p className="mt-2 mb-0 border-t border-surface-3 pt-2 text-fg-3"><span className="font-medium text-fg-2">{t('做不到：')}</span>{otherwise}</p>
            </Card>
          ))}
        </div>
        <p className="mt-3 mb-0 text-xs text-fg-3">{t('复现核实和对抗测试需要仓库配好测试命令。没有的话，PR 会写明改动未经测试。')}</p>
      </Section>

      <Section title={t('不止修 Bug')} lead={t('这些功能都在控制台里，点进去就能用。')}>
        <div className="grid grid-cols-1 gap-3 @xl:grid-cols-2 @5xl:grid-cols-4">
          <More icon={<GitBranch />} title={t('越用越懂你的仓库')} text={t('你在 AI 的 PR 上改过的地方，合并时会总结成这个仓库的规范。你确认后，以后的修复都照着来。')}
            action={<Link to="/repos" className={link}>{t('仓库')}</Link>} />
          <More icon={<Bell />} title={t('在群里就能批')} text={t('直接在消息里确认修复、回答 AI 的提问。飞书、钉钉、Slack 是按钮，企业微信和 Discord 是链接。')}
            action={<Link to="/settings" search={{ section: 'notify' }} className={link}>{t('通知')}</Link>} />
          <More icon={<Inbox />} title={t('提需求也行')} text={t('新建一个需求，走同一条流水线，最后总是开 PR，不会直推主分支。')}
            action={<Link to="/incidents" className={link}>{t('事件')}</Link>} />
          <More icon={<Sparkles />} title={t('AI 助手')} text={t('用对话查事件、改设置。会改动东西的操作，默认先问过你再执行。')}
            action={<button type="button" onClick={() => shell.openAssistant()} className={`rounded ${link}`}>{t('问 AI')}</button>} />
        </div>
      </Section>
    </div>
  )
}
