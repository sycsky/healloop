import { useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Check, ChevronDown, ChevronRight, Copy, FlaskConical, ScanSearch, ShieldCheck, Swords } from 'lucide-react'
import type { Decision, Run } from '@/api'
import { ATTACK_LABEL, DECISION_LABEL, REPRO_LABEL, REVIEW_LABEL, type Tone } from '@/lib/status'
import { cn, parseJson } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, Code } from '@/components/ui/card'
import { Chip } from '@/components/ui/chip'
import { useCopy } from '@/components/ui/form'
import { LogViewer } from './LogViewer'
import { t, tServer } from '@/i18n'

// 可折叠的长内容：运行输出、分诊过程、未提交的测试
export function Disclosure({ label, children, defaultOpen = false }: { label: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div>
      <button onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="inline-flex items-center gap-1 rounded-md py-0.5 text-[13px] text-fg-2 hover:text-fg">
        {open ? <ChevronDown className="size-3.5" aria-hidden /> : <ChevronRight className="size-3.5" aria-hidden />}
        {label}
      </button>
      {open && <div className="mt-2">{children}</div>}
    </div>
  )
}

const ICON_TONE: Record<Tone, string> = {
  accent: 'bg-accent/15 text-accent-fg', ok: 'bg-ok/12 text-ok', warn: 'bg-warn/12 text-warn', bad: 'bg-bad/12 text-bad', muted: 'bg-fg-2/12 text-fg-2'
}

// 交付结论和复现、对抗测试、AI 审查这几张卡共用的外框，每张占一整行。没有内容的只剩卡头这一行，说明写在 note 里
export function ResultCard({ icon, title, verdict, tone, note, children }: {
  icon: ReactNode; title: string; verdict: string; tone: Tone; note?: string; children?: ReactNode
}) {
  return (
    <Card className="flex min-w-0 flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4', ICON_TONE[tone])}>{icon}</span>
        <h2 className="m-0 text-[15px] font-semibold">{title}</h2>
        <Chip tone={tone}>{verdict}</Chip>
        {note && <span className="text-[13px] text-fg-3">{note}</span>}
      </div>
      {children}
    </Card>
  )
}

// AI 写的说明里夹着代码，用等宽字体标出来，和正文分开。前面紧挨着路径字符的不算，免得把网址截成两段
const CODE_TOKEN = new RegExp(`(${[
  /`[^`\n]+`/,
  /(?<![\w/:.-])(?:[\w@.-]+\/)+[\w@.-]*\.\w+(?::\d+(?:-\d+)?)?/, // 路径，可带行号
  /(?<![\w/:.-])[A-Z]\w+(?:[.#][A-Za-z_]\w*)+(?:\(\)|:\d+(?:-\d+)?)?/, // 类名.方法名、Foo.java:12
  /(?<![\w/:.-])[\w-]+\.[a-z]+:\d+(?:-\d+)?/, // foo.ts:12
  /(?<![\w/:.-])[A-Za-z_]\w*\(\)/, // 方法()
  /(?<![\w/:.-])(?:[A-Z][A-Z0-9_]*\/)*[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+(?!\w)/, // 常量名，A_B/C_D 算一个
  /(?<![\w/:.-])(?:[a-z]{2,}|[A-Z][a-z0-9]+[A-Z][a-z0-9]+)(?:[A-Z][a-z0-9]+)+(?!\w)/ // 变量名、三段以上的类名；GitHub、iPhone 这类不算
].map(r => r.source).join('|')})`)

const codeText = (text: string): ReactNode[] =>
  text.split(CODE_TOKEN).map((part, i) => i % 2 ? <Code key={i}>{part.replace(/^`|`$/g, '')}</Code> : part)

const Reason = ({ children }: { children: string }) =>
  children ? <p className="m-0 text-sm leading-relaxed text-fg-soft [overflow-wrap:anywhere]">{codeText(children)}</p> : null

// 对抗测试的发现、审查意见：每条之间留够空，长类名和路径在卡片里换行
const Points = ({ items }: { items?: string[] }) => items?.length ? (
  <ul className="m-0 flex list-disc flex-col gap-2 pl-[18px] text-[13px] leading-relaxed text-fg-2 marker:text-fg-3">
    {items.map((s, i) => <li key={i} className="[overflow-wrap:anywhere]">{codeText(s)}</li>)}
  </ul>
) : null

// 结论下面的依据：左边是名称，右边是命令或文件；窄屏上下排
const Evidence = ({ children }: { children: ReactNode }) => <dl className="m-0 flex flex-col gap-2.5 empty:hidden">{children}</dl>

const EvidenceRow = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div className="flex flex-col gap-1 @lg:flex-row @lg:gap-3">
    <dt className="shrink-0 text-xs leading-5 text-fg-3 @lg:w-24 @lg:py-[9px]">{label}</dt>
    <dd className="m-0 min-w-0 flex-1">
      <div className="relative rounded-lg border border-line bg-code px-3 py-2 font-mono text-xs leading-5 text-fg-soft [overflow-wrap:anywhere]">{children}</div>
      {hint && <p className="mt-1.5 mb-0 text-xs leading-5 text-fg-3">{hint}</p>}
    </dd>
  </div>
)

// 同样的两列，右边是文字
export const LabelRow = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex flex-col gap-1 @lg:flex-row @lg:gap-3">
    <dt className="shrink-0 text-xs leading-[22px] text-fg-3 @lg:w-24">{label}</dt>
    <dd className="m-0 min-w-0 flex-1 text-[13px] leading-[22px] text-fg-2 [overflow-wrap:anywhere]">{children}</dd>
  </div>
)

// 命令在空格和逗号后换行，路径在斜杠后换行，单独一段就超过一行的才从中间断。
// 交给浏览器的话，会在 -Dtest 的横线后面、文件名中间断开
const CMD_PIECE = /\s+|[^\s,]*,|[^\s,]+/g
const PATH_PIECE = /[^/]*\/|[^/]+/g
const Pieces = ({ text, piece }: { text: string; piece: RegExp }) =>
  text.match(piece)?.map((p, i) => p.trim() ? <span key={i} className="inline-block max-w-full break-all">{p}</span> : p)

export function Command({ cmd, label = t('命令'), hint }: { cmd?: string; label?: string; hint?: string }) {
  const { copied, copy } = useCopy()
  if (!cmd) return null
  return (
    <EvidenceRow label={label} hint={hint}>
      <div className="pr-8 whitespace-pre-wrap">
        <Pieces text={cmd} piece={CMD_PIECE} />
      </div>
      <Button size="icon-sm" variant="ghost" onClick={() => copy(cmd)} aria-label={t('复制{label}', { label: t('命令') })} title={t('复制')} className="absolute top-0.5 right-0.5">
        {copied === cmd ? <Check className="text-ok" /> : <Copy />}
      </Button>
    </EvidenceRow>
  )
}

// 一行一个文件，目录淡一些，先看到文件名
const FileList = ({ label, files }: { label: string; files?: string[] }) => files?.length ? (
  <EvidenceRow label={label}>
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {files.map(f => {
        const cut = f.lastIndexOf('/') + 1
        return (
          <li key={f}>
            <span className="text-fg-3"><Pieces text={f.slice(0, cut)} piece={PATH_PIECE} /></span>
            <span className="text-fg"><Pieces text={f.slice(cut)} piece={PATH_PIECE} /></span>
          </li>
        )
      })}
    </ul>
  </EvidenceRow>
) : null

// 结论为空时：运行还没走到这一步，或者走完了但这一步没做
function NotDone({ run, icon, title, doneVerdict, doneReason }: { run: Run; icon: ReactNode; title: string; doneVerdict: string; doneReason: string }) {
  const [verdict, reason] = run.status === 'running' || run.status === 'waiting'
    ? [t('还没开始'), t('修复还在进行，走到这一步后会显示结论。')]
    : run.status === 'success' ? [doneVerdict, doneReason] : [t('没有做'), t('修复没有走到这一步就停下了。')]
  return <ResultCard icon={icon} title={title} verdict={verdict} tone="muted" note={reason} />
}

export interface Repro { status: string; reason: string; command?: string; files?: string[]; output?: string }
export interface Attack {
  status: string; reason: string; command?: string; files?: string[]; dropped?: string[]
  findings?: string[]; snippets?: Record<string, string>; output?: string
}
// errored：审查本身没做成（调用失败、输出无法解析），后端按不通过处理
export interface Review { pass: boolean; errored?: boolean; summary: string; issues: string[] }

export function ReproCard({ run }: { run: Run }) {
  const r = parseJson<Repro>(run.repro)
  if (!r) return <NotDone run={run} icon={<FlaskConical />} title={t('复现')} doneVerdict={t('没有记录')} doneReason={t('这次修复没有先写测试复现问题。')} />
  const v = REPRO_LABEL[r.status] ?? { label: r.status, tone: 'muted' as Tone }
  return (
    <ResultCard icon={<FlaskConical />} title={t('复现')} verdict={v.label} tone={v.tone}>
      <Reason>{tServer(r.reason)}</Reason>
      <Evidence>
        <Command cmd={r.command} />
        <FileList label={t('测试文件')} files={r.files} />
      </Evidence>
      {r.output && <Disclosure label={t('修复前代码上的运行输出')}><LogViewer lines={r.output.split('\n')} /></Disclosure>}
    </ResultCard>
  )
}

export function AttackCard({ run }: { run: Run }) {
  const a = parseJson<Attack>(run.attack)
  if (!a) return <NotDone run={run} icon={<Swords />} title={t('对抗测试')} doneVerdict={t('没有记录')} doneReason={t('这次修复没有做对抗测试。')} />
  const v = ATTACK_LABEL[a.status] ?? { label: a.status, tone: 'muted' as Tone }
  return (
    <ResultCard icon={<Swords />} title={t('对抗测试')} verdict={v.label} tone={v.tone}>
      <Reason>{tServer(a.reason)}</Reason>
      <Points items={a.findings} />
      <Evidence>
        <Command cmd={a.command} />
        <FileList label={t('已提交')} files={a.files} />
        <FileList label={t('未提交')} files={a.dropped} />
      </Evidence>
      {Object.entries(a.snippets ?? {}).map(([f, c]) => (
        <Disclosure key={f} label={t('未提交的测试 {file}', { file: f })}><LogViewer lines={c.split('\n')} /></Disclosure>
      ))}
      {a.output && <Disclosure label={a.status === 'disputed' ? t('补修后的运行输出') : t('最初失败时的运行输出')}><LogViewer lines={a.output.split('\n')} /></Disclosure>}
    </ResultCard>
  )
}

export function ReviewCard({ run }: { run: Run }) {
  const r = parseJson<Review>(run.review)
  if (!r) return <NotDone run={run} icon={<ShieldCheck />} title={t('AI 审查')} doneVerdict={t('没有开启')} doneReason={t('仓库没有开启提交前的 AI 审查。')} />
  const v = REVIEW_LABEL[r.errored ? 'error' : r.pass ? 'pass' : 'fail']
  return (
    <ResultCard icon={<ShieldCheck />} title={t('AI 审查')} verdict={v.label} tone={v.tone}>
      <Reason>{r.summary}</Reason>
      <Points items={r.issues} />
    </ResultCard>
  )
}

// AI 修完写的说明，约定格式是「原因：… 改动：… 预防：…」（和后端复盘的解析一致），不合格式就原样显示。
// 内容语言是英文时写 Cause: / Change: / Prevention:。需求写的是「实现：… 影响：… 测试：…」
const NOTE_PARTS = [
  { key: '原因', names: '原因|Cause' },
  { key: '改动', names: '改动|Changes?' },
  { key: '预防', names: '预防|Prevention' },
  { key: '实现', names: '实现|Implemented' },
  { key: '影响', names: '影响|Impact' },
  { key: '测试', names: '测试|Tests?' }
]
const ANY_PART = NOTE_PARTS.map(p => p.names).join('|')

function parseChangeNote(note: string): { label: string; text: string }[] {
  const pick = (names: string) => {
    const m = note.match(new RegExp(`(?:^|\\n)[\\s>*-]*(?:${names})\\s*[:：]\\s*([\\s\\S]*?)(?=\\n[\\s>*-]*(?:${ANY_PART})\\s*[:：]|$)`, 'i'))
    return m ? m[1].replace(/\*\*/g, '').trim() : ''
  }
  return NOTE_PARTS.map(p => ({ label: p.key, text: pick(p.names) })).filter(p => p.text)
}

// 段落名统一成中文的键，显示时再翻译
const NOTE_LABEL: Record<string, string> = { 原因: t('原因'), 改动: t('改动'), 预防: t('预防'), 实现: t('实现'), 影响: t('影响'), 测试: t('测试@@summary') }

export function ChangeCard({ note, commit }: { note: string; commit?: string }) {
  const parts = parseChangeNote(note)
  return (
    <Card className="p-5">
      <CardHeader title={t('改了什么')} extra={commit && <Code>{commit.slice(0, 10)}</Code>} />
      {parts.length ? (
        <dl className="mt-3 mb-0 grid grid-cols-[minmax(40px,max-content)_1fr] gap-x-3 gap-y-2.5 text-sm leading-relaxed">
          {parts.map(p => (
            <div key={p.label} className="contents">
              <dt className="text-fg-3">{NOTE_LABEL[p.label] ?? p.label}</dt>
              <dd className="m-0 whitespace-pre-wrap text-fg-soft [overflow-wrap:anywhere]">{p.text}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-3 mb-0 text-sm leading-relaxed whitespace-pre-wrap text-fg-soft [overflow-wrap:anywhere]">{note}</p>
      )}
    </Card>
  )
}

const Files = ({ label, files }: { label: string; files?: string[] }) => files?.length
  ? <div className="flex flex-wrap items-center gap-1.5 text-xs text-fg-3">{label}{files.map(f => <Code key={f}>{f}</Code>)}</div>
  : null

// 分诊结论：决策模型的判断，加上编码引擎读代码的过程
export function DecisionCard({ decision, triageLog, triageLive, triageCost }: {
  decision: Decision | null; triageLog: string[]; triageLive: boolean; triageCost: number | null
}) {
  if (!decision && !triageLog.length) return null
  const v = decision ? DECISION_LABEL[decision.action] ?? { label: decision.action, tone: 'muted' as Tone } : null
  const pct = decision ? Math.round(decision.confidence * 100) : 0
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className={cn('flex size-7 items-center justify-center rounded-lg [&_svg]:size-4', ICON_TONE.accent)}><ScanSearch /></span>
        <h2 className="m-0 text-[15px] font-semibold">{t('分诊结论')}</h2>
        {v && <Chip tone={v.tone}>{v.label}</Chip>}
        {decision?.severity && <Chip>{decision.severity}</Chip>}
        {decision && (
          <span className="ml-auto flex items-center gap-2 text-xs text-fg-3">
            {t('置信度')}
            <span className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-3" role="meter" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t('置信度')}>
              <span className={cn('block h-full rounded-full', pct >= 80 ? 'bg-ok' : pct >= 60 ? 'bg-accent' : 'bg-warn')} style={{ width: `${pct}%` }} />
            </span>
            <span className="font-mono text-fg-2">{pct}%</span>
          </span>
        )}
      </div>
      {decision?.hypothesis && <p className="m-0 text-sm leading-relaxed [overflow-wrap:anywhere]"><span className="text-fg-3">{t('根因假设　')}</span>{decision.hypothesis}</p>}
      {decision?.reason && <p className="m-0 text-[13px] leading-relaxed text-fg-2 [overflow-wrap:anywhere]"><span className="text-fg-3">{t('判断理由　')}</span>{decision.reason}</p>}
      {decision?.duplicate_of && (
        <Link to="/incidents/$id" params={{ id: decision.duplicate_of }} className="inline-flex items-center gap-1 self-start text-[13px] text-accent-fg">{t('查看重复的那个事件')}<ArrowRight className="size-3.5" /></Link>
      )}
      <Files label={t('疑似文件')} files={decision?.suspected_files} />
      {triageLog.length > 0 && (
        <Disclosure label={<>{t('读代码的过程')}{triageCost != null && <span className="ml-1.5 font-mono text-xs text-fg-3">${triageCost.toFixed(4)}</span>}</>} defaultOpen={triageLive}>
          <LogViewer lines={triageLog} live={triageLive} />
        </Disclosure>
      )}
    </Card>
  )
}
