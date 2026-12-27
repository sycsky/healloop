import { Link } from '@tanstack/react-router'
import { Code } from '@/components/ui/card'
import { Chip } from '@/components/ui/chip'
import { t, tr, tServer } from '@/i18n'
import { useHealth, useSandbox } from '@/lib/queries'
import { Block, SecretField, SwitchRow, useSettingsForm } from './fields'
import { Note } from './sections'

export function SandboxSection() {
  const s = useSettingsForm()
  const q = useSandbox()
  const st = q.data
  // healloop 装的那份不在 PATH 里，要写全路径
  const claude = useHealth().data?.engines.claude.path
  const on = s.form.sandbox === 'docker'
  const turningOn = on && s.base.sandbox !== 'docker'
  return (
    <>
      <Block title={<span className="inline-flex items-center gap-2">{t('Docker 沙箱')}<Chip tone="accent">{t('测试版')}</Chip></span>}
        description={t('AI 改代码、装依赖、跑验证命令，每一步都在一个新的容器里进行，跑完就删。容器里没有外网，也看不到 healloop 的数据库、令牌和服务器上的其他文件。')}
        extra={st && <Chip tone={st.docker ? 'ok' : 'warn'} dot>{st.docker ? `Docker ${st.docker}` : t('Docker 不可用')}</Chip>}>
        <div>
          <SwitchRow k="sandbox" fallback="off" values={['docker', 'off']} title={t('在沙箱里修复')}
            description={t('目前只支持 Claude Code 引擎。Docker 出问题时修复会报错停下，不会改成不隔离的方式继续。')} />
        </div>
        {!!st?.problems.length && (
          <Note tone="warn">
            <div className="font-medium">{on && !turningOn ? t('现在修复会失败，要先解决：') : t('打开之前要先解决：')}</div>
            <ul className="mt-1 mb-0 list-disc pl-4">{st.problems.map(p => <li key={p}>{tServer(p)}</li>)}</ul>
          </Note>
        )}
        {st?.warnings.map(w => <Note key={w} tone="warn">{tServer(w)}</Note>)}
        {turningOn && (
          <Note>{t('保存后，「允许 AI 助手执行命令」会一起关掉：助手不在沙箱里，又会读到外面来的报错内容。需要的话可以再手动打开。正在等你回答的修复接不上了，要重新修复。')}</Note>
        )}
        <Note>{tr('每个仓库用什么镜像、怎么装依赖，在「{link}」的配置里填。打开沙箱之前，可以先在那里点「测试环境」试跑一遍。', { link: <Link to="/repos" className="text-accent-fg">{t('仓库')}</Link> })}</Note>
      </Block>
      {s.form.engine === 'claude' && s.form.cc_mode !== 'isolated' && (
        <Block title={t('Claude 订阅账号')} description={tr('网页登录的凭据进不了沙箱。用订阅账号时，在服务器上运行 {cmd}，把生成的令牌填在这里。用 API Key 的不用填。', { cmd: <Code>{claude || 'claude'} setup-token</Code> })}>
          <SecretField k="cc_oauth_token" label={t('订阅令牌')} placeholder="sk-ant-oat01-…" hint={t('只由 healloop 在转发请求时使用，不会放进容器。')} />
        </Block>
      )}
      <Block title={t('沙箱挡不住什么')}>
        <ul className="m-0 list-disc space-y-1 pl-4 text-xs leading-relaxed text-fg-2">
          <li>{t('容器和服务器共用内核，防不住针对内核漏洞的攻击。')}</li>
          <li>{t('仓库代码本身对 AI 可见，仍可能经由放行的软件源或模型接口传出去。')}</li>
          <li>{t('测试要连数据库、Redis，或者要自己启动容器的，在沙箱里暂时跑不了。')}</li>
        </ul>
      </Block>
    </>
  )
}
