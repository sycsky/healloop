import type { AuditRow, Incident, Landing, Repo, Run, TicketView } from '@/api'
import { parseDiff } from '@/lib/diff'
import type { Tone } from '@/lib/status'
import { dateTime } from '@/lib/time'
import { parseJson } from '@/lib/utils'
import type { Attack, Repro, Review } from './Results'
import { t, tServer } from '@/i18n'

// 交付结论：把一次修复的证据、没验证到的地方、要人看的地方和退路汇总成一张卡。
// 全部按固定规则从记录里算，不调用 AI，也不让 AI 给自己打分

export interface Delivery {
  verdict: { label: string; tone: Tone }
  // 改动现在在哪、影不影响线上
  state: string
  // 要人看的；link 指向另一个事件
  look: { text: string; link?: { id: string; label: string } }[]
  // healloop 自己跑出来的
  measured: string[]
  // 另一个 AI 的看法，不是跑出来的
  judged: string[]
  unverified: string[]
  scope: { text: string; added: number; removed: number } | null
  // 合并之后同样的报错没有再来
  quiet: { label: string; text: string } | null
  undo: { text: string; cmd?: string }
}

const TEST_FILE = /(^|\/)(tests?|__tests__|specs?|testing)\/|[._-](test|spec)s?\.[^/]+$|(^|\/)test_[^/]+$|(Tests?|IT|Spec)\.(java|kt|kts|scala|groovy|cs|swift|php)$/

// 实际跑过的验证命令。后端按「$ 命令、输出、[exit 0]」一段段拼的，输出里自己带的「$ 」不算
const ranCommands = (output: string) => [...output.matchAll(/(?:^|\[exit 0\]\n\n)\$ (.+)\n/g)].map(m => m[1])

// 直推时和主分支冲突、由 AI 合并过。后端按内容语言写的说明，两种都认
const AI_MERGED = /的新提交有冲突，AI 合并|^Conflicted with new commits/

export function buildDelivery({ inc, run, audit, landing, repo, ticket }: {
  inc: Incident; run: Run | undefined; audit: AuditRow[]; landing: Landing | null; repo: Repo | undefined; ticket: TicketView | null
}): Delivery | null {
  if (run?.status !== 'success' || !['pr_opened', 'pushed', 'resolved'].includes(inc.status)) return null
  const task = inc.kind === 'task'
  const repro = parseJson<Repro>(run.repro)
  const attack = parseJson<Attack>(run.attack)
  const review = parseJson<Review>(run.review)
  const issues = review?.issues?.length ?? 0
  const noteOf = (kind: string) => parseJson<{ note?: string }>([...audit].reverse().find(a => a.kind === kind && a.created_at >= run.started_at)?.detail)?.note ?? ''

  const cmds = ranCommands(run.test_output)
  // 没有测试命令时，复现和对抗测试也不会做。仓库后来才删掉命令的，看这次有没有做过这两步
  const untested = !cmds.length || (!!repo && !repo.test_cmd.trim() && !repro && !attack)
  const reproduced = repro?.status === 'reproduced'
  const attacked = attack?.status === 'held' || attack?.status === 'found_and_fixed'
  const disputed = attack?.status === 'disputed'
  const rejected = !!review && !review.pass && !review.errored

  const measured: string[] = []
  if (reproduced) measured.push(t('修复前能复现问题，修复后不再出现'))
  if (cmds.length) measured.push(untested ? t('构建和代码检查通过') : t('验证命令通过'))
  if (attacked) measured.push(attack?.status === 'held' ? t('对抗测试没有攻破') : t('对抗测试找到的漏洞已补上，重跑通过'))
  measured.push(t('没有碰禁改路径，没有发现疑似密钥'))

  const judged: string[] = []
  if (review && !review.errored) judged.push(!review.pass ? t('审查没通过') : issues ? t('审查通过，留了 {n} 条意见', { n: issues }) : t('审查通过，没有意见'))
  if (!task) judged.push(t('根因是 AI 读代码分析出来的'))

  const gaps: string[] = []
  if (!cmds.length) gaps.push(t('仓库没有配置验证命令，改动没有跑过测试'))
  else if (untested) gaps.push(t('仓库没有配置测试命令，改动没有跑过测试'))
  if (!untested) {
    if (!task && !reproduced) {
      gaps.push(!repro ? t('没有先写测试复现问题') : repro.status === 'skipped' ? t('问题没法用测试复现，修复只基于代码分析') : t('没有复现出原来的问题，修复只基于代码分析'))
    }
    if (!attacked && !disputed) gaps.push(attack?.status === 'errored' ? t('对抗测试没做成') : t('没有做对抗测试'))
  }
  if (!review) gaps.push(t('没有做 AI 审查'))
  else if (review.errored) gaps.push(t('AI 审查没做成'))
  if (AI_MERGED.test(noteOf('rebased'))) gaps.push(t('推送时和主分支有冲突，AI 合并之后只重跑了验证命令，没有重新审查'))

  const files = parseDiff(run.diff)
  const tests = files.filter(f => TEST_FILE.test(f.path))
  const edited = tests.filter(f => f.change !== 'added').length

  const plain = !task && !ticket && !inc.issue_url
  const kind = landing?.kind
  const recurred = plain ? landing?.recurred ?? 0 : 0
  // 合并、关闭都是人点的，之前的提醒人已经看过，只剩复发要提醒
  const settled = kind === 'merged' || kind === 'closed'

  const look: Delivery['look'] = []
  if (landing && recurred) {
    const v = { n: recurred, time: dateTime(landing.last_at) }
    look.push({
      text: kind === 'merged' ? t('合并之后，同样的报错又来了 {n} 次，最近一次在 {time}。可能还没部署，也可能没修好', v)
        : kind === 'direct' ? t('推送之后，同样的报错又来了 {n} 次，最近一次在 {time}。可能还没部署，也可能没修好', v)
          : t('关闭之后，同样的报错又来了 {n} 次，最近一次在 {time}。可能还没部署，也可能没修好', v),
      link: landing.incident_id && landing.incident_id !== inc.id ? { id: landing.incident_id, label: t('查看最近的事件') } : undefined
    })
  }
  if (!settled) {
    if (rejected) look.push({ text: t('AI 审查没通过，先看下面「AI 审查」里的意见') })
    if (disputed) look.push({ text: t('对抗测试有争议，要你判断是测试的预期不对，还是修复不完整') })
    if (!rejected && issues) look.push({ text: t('AI 审查留了 {n} 条意见，不阻止合入', { n: issues }) })
    if (files.length && tests.length === files.length) look.push({ text: t('只改了测试文件，没有改业务代码') })
    else if (edited) look.push({ text: t('改了 {n} 个原有的测试文件，看看有没有放宽校验', { n: edited }) })
    // 没推到主分支的原因。审查没过、没测试、没复现、有争议的上面都说过了，剩下的是推送时冲突、验证不过
    const downgraded = noteOf('direct_downgraded')
    if (downgraded && !rejected && !disputed && !untested && (reproduced || !repro)) look.push({ text: tServer(downgraded) })
  }

  const verdict: Delivery['verdict'] = recurred ? { label: t('建议看一眼'), tone: 'warn' }
    : kind === 'merged' ? { label: t('已合并'), tone: 'muted' }
      : kind === 'closed' ? { label: t('已关闭'), tone: 'muted' }
        : rejected || disputed ? { label: t('需要人工确认'), tone: 'bad' }
          : look.length || gaps.length ? { label: t('建议看一眼'), tone: 'warn' }
            : { label: t('证据齐全'), tone: 'ok' }

  const state = kind === 'merged' ? t('改动已经进了主分支，部署后生效')
    : kind === 'direct' ? t('改动直接推到了主分支，部署后生效')
      : kind === 'closed' ? t('事件是人工关闭的，healloop 不知道改动有没有合并')
        : inc.pr_url ? t('改动在 PR 里，合并前线上不受影响') : t('改动在单独的分支上，合并前线上不受影响')

  const cmd = landing?.commit ? `git revert ${landing.commit.slice(0, 12)}` : undefined
  // Gitea 的 PR 页面没有 Revert
  const revertable = /\/(pull|merge_requests)\/\d+/.test(inc.pr_url)
  const undo: Delivery['undo'] = kind === 'direct' ? { cmd, text: t('撤销后推到主分支，再部署一次') }
    : kind === 'merged' ? {
      cmd,
      text: [revertable && t('也可以在 PR 页面点 Revert。'), cmd ? t('合并时生成了合并提交（merge commit）的，命令要加 -m 1') : !revertable && t('在代码平台上撤销合并的提交')].filter(Boolean).join('')
    } : kind === 'closed' ? { text: t('已经合并的话，在代码平台上撤销那次合并；没合并就不用管') }
      : { text: inc.pr_url ? t('不合并，直接关掉 PR 就行') : t('不合并这个分支就行') }

  return {
    verdict, state, look, measured, judged,
    unverified: [...gaps, kind === 'merged' || kind === 'direct' ? t('改动有没有部署上线，healloop 不知道') : t('线上效果，要等合并并部署之后才知道')],
    scope: files.length ? {
      text: tests.length === files.length || !tests.length ? t('{n} 个文件', { n: files.length }) : t('{n} 个文件，其中 {tests} 个是测试', { n: files.length, tests: tests.length }),
      added: files.reduce((n, f) => n + f.added, 0), removed: files.reduce((n, f) => n + f.removed, 0)
    } : null,
    quiet: plain && landing && !recurred ? {
      label: kind === 'merged' ? t('合并之后') : kind === 'direct' ? t('推送之后') : t('关闭之后'),
      text: t('从 {time} 算起，没有再收到同样的报错', { time: dateTime(landing.at) })
    } : null,
    undo
  }
}
