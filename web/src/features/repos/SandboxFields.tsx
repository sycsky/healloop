import { Link } from '@tanstack/react-router'
import { Check, FlaskConical, Loader2, X } from 'lucide-react'
import type { RepoSandbox } from '@/api'
import { Button } from '@/components/ui/button'
import { Field, Input, TagInput } from '@/components/ui/form'
import { t, tr } from '@/i18n'
import { useEnvTest, useSettings, useStartEnvTest } from '@/lib/queries'
import { cn } from '@/lib/utils'
import type { ConfigForm, formErrors } from './repo'

export function SandboxFields({ repoId, form, set, errors, dirty, saveFirst }: {
  repoId: string; form: ConfigForm; set: (p: Partial<ConfigForm>) => void; errors: ReturnType<typeof formErrors>
  dirty: boolean; saveFirst: () => Promise<boolean>
}) {
  const settings = useSettings().data
  const box = form.sandbox
  const edit = (p: Partial<RepoSandbox>) => set({ sandbox: { ...box, ...p } })
  return (
    <>
      {settings && settings.sandbox !== 'docker' && (
        <p className="m-0 text-xs leading-relaxed text-fg-3">
          {tr('沙箱还没打开，这里的配置暂时不起作用。可以先填好、点「测试环境」试跑，没问题再到「{link}」里打开。', {
            link: <Link to="/settings" search={{ section: 'sandbox' }} className="text-accent-fg">{t('设置')}</Link>
          })}
        </p>
      )}
      <Field label={t('镜像')} hint={t('留空时按验证命令和仓库里的文件自动选官方镜像。要用基于 Debian、Ubuntu 这类系统的镜像，Alpine 暂不支持。')}>
        {id => <Input id={id} mono value={box.image} onChange={e => edit({ image: e.target.value })} placeholder={t('自动选择，如 node:22-bookworm')} />}
      </Field>
      <Field label={t('装依赖的命令')} hint={t('每次修复开始时、AI 动手之前跑一次，下载过的包会缓存。只能装到代码目录和用户目录，不能用 apt 装系统软件，那类工具请换镜像。')}>
        {id => <Input id={id} mono value={box.setup} onChange={e => edit({ setup: e.target.value })} placeholder="npm ci" />}
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t('内存上限（GB）')} error={errors.limits}>
          {id => <Input id={id} type="number" min={0.5} step={0.5} value={box.memory} onChange={e => edit({ memory: Number(e.target.value) })} />}
        </Field>
        <Field label={t('CPU 上限（核）')}>
          {id => <Input id={id} type="number" min={0.5} step={0.5} value={box.cpus} onChange={e => edit({ cpus: Number(e.target.value) })} />}
        </Field>
      </div>
      <Field label={t('允许访问的域名')} error={errors.hosts}
        hint={t('npm、PyPI、Maven、Go 等常用软件源已经放行。用到公司内部的软件源时加在这里，如 nexus.example.com:8081。放行的地址越多，代码越可能被传出去。')}>
        {id => <TagInput id={id} mono value={box.hosts} onChange={hosts => edit({ hosts })} placeholder="nexus.example.com" />}
      </Field>
      <EnvTestPanel repoId={repoId} dirty={dirty} saveFirst={saveFirst} />
    </>
  )
}

function EnvTestPanel({ repoId, dirty, saveFirst }: { repoId: string; dirty: boolean; saveFirst: () => Promise<boolean> }) {
  const test = useEnvTest(repoId).data
  const start = useStartEnvTest(repoId)
  const running = !!test?.running || start.isPending
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => void saveFirst().then(ok => { if (ok) start.mutate() })} disabled={running}>
          {running ? <Loader2 className="animate-spin" /> : <FlaskConical />}{dirty ? t('保存并测试环境') : t('测试环境')}
        </Button>
        <span className="min-w-0 flex-[1_1_240px] text-xs text-fg-3">{t('在默认分支上装一遍依赖、跑一遍验证命令，不调用模型，不花钱。')}</span>
      </div>
      {test && (
        <div className={cn('overflow-hidden rounded-lg border', test.ok === null ? 'border-line' : test.ok ? 'border-ok/30' : 'border-bad/30')}>
          <div role="status" className="flex items-center gap-2 px-3 py-2 text-[13px] font-medium">
            {test.running ? <Loader2 className="size-4 animate-spin text-fg-3" /> : test.ok ? <Check className="size-4 text-ok" /> : <X className="size-4 text-bad" />}
            {test.running ? t('正在测试…') : test.ok ? t('环境没问题') : t('环境有问题')}
          </div>
          <pre className="m-0 max-h-80 overflow-auto border-t border-line bg-bg/50 px-3 py-2 font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] text-fg-2">{test.log.join('\n')}</pre>
        </div>
      )}
    </div>
  )
}
