import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Download, Loader2, RefreshCw } from 'lucide-react'
import { post, type EngineName, type Health } from '@/api'
import { t } from '@/i18n'
import { Button, type ButtonProps } from '@/components/ui/button'
import { useHealth } from '@/lib/queries'
import { cn, errorText } from '@/lib/utils'

// 服务器上没有编码引擎时，由 healloop 直接装一份

export const ENGINE_LABEL: Record<EngineName, string> = { claude: 'Claude Code', opencode: 'OpenCode' }
// 装好后占多少磁盘，MB
const SIZE: Record<EngineName, number> = { claude: 310, opencode: 410 }

// 在用的引擎缺什么。OpenCode 登没登录要到真正调用时才知道，由链路自检验证
export function engineProblem(h: Health): '' | 'missing' | 'installing' | 'broken' | 'login' {
  const e = h.engine
  const { installed, installing } = h.engines[e.name]
  if (!installed) return installing ? 'installing' : 'missing'
  if (e.name !== 'claude') return ''
  return !e.running ? 'broken' : e.needsLogin ? 'login' : ''
}

export function InstallButton({ engine, size, variant = 'primary', className }: { engine: EngineName } & Pick<ButtonProps, 'size' | 'variant' | 'className'>) {
  const qc = useQueryClient()
  const info = useHealth().data?.engines[engine]
  const start = useMutation({
    mutationFn: () => post('/api/engine/install', { engine }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['health'] }),
    onError: e => { toast.error(errorText(e)) }
  })
  const running = start.isPending || !!info?.installing
  return (
    <Button size={size} variant={variant} className={className} disabled={running || !info} onClick={() => start.mutate()}>
      {running ? <Loader2 className="motion-safe:animate-spin" /> : info?.managed ? <RefreshCw /> : <Download />}
      {info?.managed ? (running ? t('正在更新…') : t('更新到最新版'))
        : running ? t('正在安装…') : info?.error ? t('重新安装') : t('安装 {name}', { name: ENGINE_LABEL[engine] })}
    </Button>
  )
}

// 设置页里的一行：没装时能装，healloop 装的能更新。服务器上本来就有的由用户自己管，不显示
export function EngineInstallRow({ engine }: { engine: EngineName }) {
  const info = useHealth().data?.engines[engine]
  if (!info || (info.installed && !info.managed)) return null
  const vars = { name: ENGINE_LABEL[engine], mb: SIZE[engine] }
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border px-3 py-2.5',
      info.installed ? 'border-line bg-bg/50' : 'border-warn/30 bg-warn/[0.06]')}>
      <div className="min-w-0 flex-[1_1_240px] text-[13px] leading-relaxed" role="status">
        {info.managed ? t('用的是 healloop 安装的 {version}', { version: info.managed })
          : info.installing ? t('正在下载安装 {name}，约 {mb} MB。关掉页面也会继续装。', vars)
          : t('服务器上没有 {name}。healloop 可以直接装一份，放在自己的数据目录里，不需要管理员权限，约占 {mb} MB。', vars)}
        {info.error && !info.installing && <div className="mt-1 text-xs whitespace-pre-wrap text-bad [overflow-wrap:anywhere]">{t('安装失败：{error}', { error: info.error })}</div>}
      </div>
      <InstallButton engine={engine} variant={info.managed ? 'secondary' : 'primary'} size="sm" />
    </div>
  )
}
