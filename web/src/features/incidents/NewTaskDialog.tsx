import { useEffect, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { post } from '@/api'
import { useRepos } from '@/lib/queries'
import { errorText } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, FormSelect, Input, Textarea } from '@/components/ui/form'
import { t } from '@/i18n'

// 和服务端的上限一致
const TITLE_MAX = 120

// 人提的需求：不经分诊直接排队，走修复流程，做完开 PR
export function NewTaskDialog({ open, onOpenChange, repoId }: { open: boolean; onOpenChange: (o: boolean) => void; repoId?: string }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { data: repos } = useRepos()
  const [repo, setRepo] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')

  // 打开时默认选当前筛选的仓库；只有一个仓库就直接选它
  useEffect(() => {
    if (!open) return
    setError('')
    if (!repo) setRepo(repoId && repos?.some(r => r.id === repoId) ? repoId : repos?.length === 1 ? repos[0].id : '')
  }, [open, repos])

  const create = useMutation({
    mutationFn: () => post<{ id: string }>('/api/tasks', { repo_id: repo, title: title.trim(), description: description.trim() }),
    onSuccess: data => {
      toast.success(t('需求已提交，AI 开始处理'))
      void qc.invalidateQueries({ queryKey: ['incidents'] })
      onOpenChange(false)
      setTitle(''); setDescription('')
      void navigate({ to: '/incidents/$id', params: { id: data.id } })
    },
    onError: e => setError(errorText(e))
  })
  const submit = () => {
    setError('')
    if (!repo) return setError(t('请选择仓库'))
    if (!title.trim()) return setError(t('请写需求标题'))
    create.mutate()
  }
  const noRepos = repos && repos.length === 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('新建需求')} size="lg"
      description={t('交给 AI 按修复流程去做：写代码和测试、跑验证命令、对抗测试和审查，最后开 PR 等你合并，不会直推主分支。')}
      footer={<>
        {error && <span className="mr-auto text-[13px] text-bad" role="alert">{error}</span>}
        <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('取消')}</Button>
        <Button variant="primary" onClick={submit} disabled={create.isPending || noRepos}>{create.isPending ? t('提交中…') : t('提交')}</Button>
      </>}>
      {noRepos ? (
        <p className="m-0 text-[13px] text-fg-2">
          {t('还没有仓库。')}<Link to="/repos" className="text-accent-fg no-underline hover:underline">{t('先添加仓库')}</Link>
        </p>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={e => { e.preventDefault(); submit() }}>
          <Field label={t('仓库@@one')}>
            {id => <FormSelect id={id} value={repo} onChange={setRepo} placeholder={t('选择仓库')}
              options={(repos ?? []).map(r => ({ value: r.id, label: r.name }))} />}
          </Field>
          <Field label={t('标题')} hint={t('一句话说清要做什么，最多 {n} 字', { n: TITLE_MAX })}>
            {id => <Input id={id} autoFocus maxLength={TITLE_MAX} value={title} onChange={e => setTitle(e.target.value)}
              placeholder={t('例如：订单列表支持按下单时间筛选')} />}
          </Field>
          <Field label={t('描述')} hint={t('AI 只看得到这里写的内容：要做什么、为什么、怎样算做完、有什么要注意的。')}>
            {id => <Textarea id={id} rows={9} value={description} onChange={e => setDescription(e.target.value)}
              placeholder={t('例如：\n- 列表页加开始、结束日期两个筛选项，默认不筛选\n- 接口 GET /orders 加 from、to 参数，按 created_at 过滤\n- 补上接口测试')} />}
          </Field>
          <button type="submit" hidden />
        </form>
      )}
    </Dialog>
  )
}
