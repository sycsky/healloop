import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { toast } from 'sonner'
import { Check, GitPullRequest, Pause, Pencil, Plus, Puzzle, Sparkles, Trash2 } from 'lucide-react'
import { del, post, put, type RepoRule, type RepoView, type Skill } from '@/api'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Textarea } from '@/components/ui/form'
import { ConfirmDialog } from '@/components/ui/menu'
import { saveRepo, useRepoMutation } from '@/lib/queries'
import { dateTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import { t, tr } from '@/i18n'

const SCRIPT_EXAMPLE = `import { readFileSync } from 'node:fs'

// ${t('仓库的环境变量和调用参数')}
const env = JSON.parse(readFileSync('.devops-env.json', 'utf8'))
const args = JSON.parse(process.argv[2] ?? '{}')

const res = await fetch(\`\${env.LOG_URL}/query?q=\${encodeURIComponent(args.query)}\`)
console.log(await res.text())`

const DOC_EXAMPLE = t('按关键字查生产日志，返回最近 50 条。\n\n参数：{"query": "关键字"}\n需要的环境变量：LOG_URL')

function SkillEditor({ initial, isNew, taken, onClose, onSave, saving }: {
  initial: Skill; isNew: boolean; taken: string[]; onClose: () => void; onSave: (s: Skill) => void; saving: boolean
}) {
  const [s, setS] = useState(initial)
  const [error, setError] = useState('')
  const set = (p: Partial<Skill>) => setS(x => ({ ...x, ...p }))
  const submit = () => {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s.name)) return setError(t('技能名只能用字母、数字和下划线，且不能以数字开头'))
    if (isNew && taken.includes(s.name)) return setError(t('已经有同名的技能了'))
    if (!s.script.trim()) return setError(t('脚本不能为空'))
    setError('')
    onSave({ ...s, description: s.description.trim() })
  }
  return (
    <Dialog open onOpenChange={o => !o && onClose()} size="lg" title={isNew ? t('添加技能') : t('编辑技能 {name}', { name: initial.name })}
      description={t('技能是一段说明加一个脚本。修复时作为编码引擎的原生 skill 提供给 AI，AI 觉得有用就会调用，比如查日志、查数据库里的一条记录。')}
      footer={<>
        {error && <span className="mr-auto text-[13px] text-bad" role="alert">{error}</span>}
        <Button variant="ghost" onClick={onClose}>{t('取消')}</Button>
        <Button variant="primary" onClick={submit} disabled={saving}>{saving ? t('保存中…') : t('保存技能')}</Button>
      </>}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
          <Field label={t('技能名')} hint={isNew ? t('字母、数字、下划线') : t('技能名保存后不能改')}>
            {id => <Input id={id} mono value={s.name} disabled={!isNew} autoFocus={isNew} onChange={e => set({ name: e.target.value })} placeholder="prod_logs" />}
          </Field>
          <Field label={t('一句话说明')} hint={t('AI 靠这句话决定要不要用它')}>
            {id => <Input id={id} value={s.description} onChange={e => set({ description: e.target.value })} placeholder={t('按关键字查生产日志')} />}
          </Field>
        </div>
        <Field label={t('说明文档')} hint={t('Markdown。写清用途、参数、需要哪些环境变量，最好带一个例子。')}>
          {id => <Textarea id={id} mono rows={6} value={s.doc} onChange={e => set({ doc: e.target.value })} placeholder={DOC_EXAMPLE} />}
        </Field>
        <Field label={t('脚本')} hint={tr('Node ESM。从工作区的 {env} 读环境变量，从 {argv} 读 JSON 参数，结果打印到标准输出。', {
          env: <code className="font-mono">.devops-env.json</code>, argv: <code className="font-mono">process.argv[2]</code>
        })}>
          {id => <Textarea id={id} mono rows={14} spellCheck={false} value={s.script} onChange={e => set({ script: e.target.value })} placeholder={SCRIPT_EXAMPLE} />}
        </Field>
      </div>
    </Dialog>
  )
}

export function SkillsTab({ repo }: { repo: RepoView }) {
  const [editing, setEditing] = useState<{ skill: Skill; isNew: boolean } | null>(null)
  const [removing, setRemoving] = useState<Skill | null>(null)
  const save = useRepoMutation((skills: Skill[]) => saveRepo(repo.id, { skills }), { onSuccess: () => setEditing(null) })
  const skills = repo.skills

  const upsert = (s: Skill, isNew: boolean) =>
    save.mutate(isNew ? [...skills, s] : skills.map(x => x.name === s.name ? s : x), { onSuccess: () => toast.success(isNew ? t('技能已添加') : t('技能已保存')) })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="m-0 min-w-60 flex-1 text-[13px] text-fg-2">
          {t('给 AI 的专用工具。修复时它能调用这些脚本查日志、查数据，找原因更准。')}{' '}
          {tr('也可以点右上角{ask}，让它帮你写一个。', { ask: <span className="inline-flex items-center gap-0.5 px-1 text-fg"><Sparkles className="size-3.5" />{t('问 AI')}</span> })}
        </p>
        <Button variant="primary" onClick={() => setEditing({ skill: { name: '', description: '', doc: '', script: '' }, isNew: true })}><Plus />{t('添加技能')}</Button>
      </div>

      {skills.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 px-6 py-12 text-center">
          <span className="grid size-10 place-items-center rounded-xl border border-line bg-surface-2 text-fg-2"><Puzzle className="size-5" /></span>
          <div className="text-[14px] font-medium">{t('还没有技能')}</div>
          <p className="m-0 max-w-md text-[13px] text-fg-3">{t('没有技能也能修复。报错信息不够、需要查日志或数据才能定位的仓库，加一两个技能效果会好很多。')}</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
          {skills.map(s => (
            <Card key={s.name} className="flex flex-col gap-2 p-4">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[13px] font-medium">{s.name}</div>
                  <div className="mt-0.5 text-[13px] text-fg-2">{s.description || <span className="text-fg-3">{t('没有说明')}</span>}</div>
                </div>
                <Button size="icon-sm" variant="ghost" aria-label={t('编辑 {name}', { name: s.name })} onClick={() => setEditing({ skill: s, isNew: false })}><Pencil /></Button>
                <Button size="icon-sm" variant="ghost" aria-label={t('删除 {name}', { name: s.name })} onClick={() => setRemoving(s)}><Trash2 /></Button>
              </div>
              {s.doc && <p className="m-0 line-clamp-2 text-xs whitespace-pre-line text-fg-3">{s.doc}</p>}
              <div className="mt-auto text-xs text-fg-3">{t('脚本 {n} 行', { n: s.script.split('\n').length })}</div>
            </Card>
          ))}
        </div>
      )}

      {editing && (
        <SkillEditor key={editing.skill.name || 'new'} initial={editing.skill} isNew={editing.isNew} taken={skills.map(s => s.name)}
          saving={save.isPending} onClose={() => setEditing(null)} onSave={s => upsert(s, editing.isNew)} />
      )}
      <ConfirmDialog open={!!removing} onOpenChange={o => !o && setRemoving(null)} danger
        title={t('删除技能 {name}？', { name: removing?.name ?? '' })} description={t('以后的修复里 AI 就用不到它了。')} confirmText={t('删除')}
        onConfirm={() => removing && save.mutate(skills.filter(x => x.name !== removing.name), { onSuccess: () => toast.success(t('技能已删除')) })} />
    </div>
  )
}

function RuleItem({ rule, base }: { rule: RepoRule; base: string }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(rule.text)
  const [removing, setRemoving] = useState(false)
  const patch = useRepoMutation((p: Partial<RepoRule>) => put(`${base}/${rule.id}`, p), {
    done: p => p.status === 'active' ? t('规范已生效') : p.status === 'pending' ? t('已暂停使用，移到待确认') : t('已保存'),
    onSuccess: () => setEditing(false)
  })
  const remove = useRepoMutation(() => del(`${base}/${rule.id}`), { done: t('规范已删除') })
  const pending = rule.status === 'pending'
  return (
    <li className={cn('flex flex-col gap-2 px-4 py-3.5', pending && 'bg-warn/[0.03] shadow-[inset_2px_0_0_var(--color-warn)]')}>
      {editing ? (
        <Textarea rows={2} autoFocus value={draft} onChange={e => setDraft(e.target.value)} aria-label={t('规范内容')} />
      ) : (
        <div className="text-[13px] leading-relaxed text-fg">{rule.text}</div>
      )}
      {rule.why && !editing && <div className="text-xs leading-relaxed text-fg-3">{t('为什么：{why}', { why: rule.why })}</div>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 text-xs text-fg-3">
          {rule.pr_url
            ? tr('学自 {pr}', { pr: <a href={rule.pr_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-fg-2 no-underline hover:text-fg hover:underline"><GitPullRequest className="size-3" />{rule.pr_url.replace(/^https?:\/\/[^/]+\//, '')}</a> })
            : t('手动添加')}
          {rule.incident_id && <>· <Link to="/incidents/$id" params={{ id: rule.incident_id }} className="text-fg-2 no-underline hover:underline">{t('相关事件')}</Link></>}
          <span>· {dateTime(rule.created_at)}</span>
        </span>
        <div className="flex gap-1.5">
          {editing ? <>
            <Button size="sm" variant="ghost" onClick={() => { setEditing(false); setDraft(rule.text) }}>{t('取消')}</Button>
            <Button size="sm" variant="primary" disabled={!draft.trim() || patch.isPending} onClick={() => patch.mutate({ text: draft })}>{t('保存')}</Button>
          </> : <>
            {pending && <Button size="sm" variant="primary" disabled={patch.isPending} onClick={() => patch.mutate({ status: 'active' })}><Check />{t('确认生效')}</Button>}
            <Button size="sm" variant="ghost" onClick={() => { setDraft(rule.text); setEditing(true) }}><Pencil />{t('编辑')}</Button>
            {!pending && <Button size="sm" variant="ghost" disabled={patch.isPending} onClick={() => patch.mutate({ status: 'pending' })}><Pause />{t('暂停使用')}</Button>}
            <Button size="sm" variant="ghost" aria-label={t('删除规范')} onClick={() => setRemoving(true)}><Trash2 /></Button>
          </>}
        </div>
      </div>
      <ConfirmDialog open={removing} onOpenChange={setRemoving} danger title={t('删除这条规范？')}
        description={rule.text.length > 80 ? rule.text.slice(0, 80) + '…' : rule.text} confirmText={t('删除')} onConfirm={() => remove.mutate(undefined)} />
    </li>
  )
}

export function RulesTab({ repo }: { repo: RepoView }) {
  const base = `/api/repos/${repo.id}/rules`
  const [text, setText] = useState('')
  const add = useRepoMutation((body: string) => post(base, { text: body }), { done: t('已添加，立即生效'), onSuccess: () => setText('') })
  const pending = repo.rules.filter(r => r.status === 'pending')
  const active = repo.rules.filter(r => r.status === 'active')
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 max-w-3xl text-[13px] leading-relaxed text-fg-2">
        {t('AI 开的 PR 被你改过再合并时，healloop 会对比两个版本，总结出这个仓库的写法习惯。新学到的规范要你确认才生效； 生效的规范会写进以后的修复、审查和对抗测试的提示词。')}
      </p>

      {pending.length > 0 && (
        <section aria-labelledby="rules-pending" className="flex flex-col gap-2">
          <h2 id="rules-pending" className="m-0 text-sm font-semibold">{t('待确认')} <span className="font-normal text-warn">{pending.length}</span></h2>
          <Card className="overflow-hidden"><ul className="m-0 list-none divide-y divide-surface-3 p-0">{pending.map(r => <RuleItem key={r.id} rule={r} base={base} />)}</ul></Card>
        </section>
      )}

      <section aria-labelledby="rules-active" className="flex flex-col gap-2">
        <h2 id="rules-active" className="m-0 text-sm font-semibold">{t('生效中')} <span className="font-normal text-fg-3">{active.length}</span></h2>
        <Card className="overflow-hidden">
          {active.length > 0 && <ul className="m-0 list-none divide-y divide-surface-3 p-0">{active.map(r => <RuleItem key={r.id} rule={r} base={base} />)}</ul>}
          {active.length === 0 && <p className="m-0 px-4 py-6 text-center text-[13px] text-fg-3">{t('还没有生效的规范。')}</p>}
          <form className="flex flex-wrap gap-2 border-t border-line bg-bg/40 p-3" onSubmit={e => { e.preventDefault(); if (text.trim()) add.mutate(text.trim()) }}>
            <Input aria-label={t('新规范')} value={text} onChange={e => setText(e.target.value)} className="min-w-60 flex-1"
              placeholder={t('手动加一条，例如：查不到记录时抛 NotFoundError，不要返回 null')} />
            <Button type="submit" disabled={!text.trim() || add.isPending}><Plus />{t('添加')}</Button>
          </form>
        </Card>
      </section>
    </div>
  )
}
