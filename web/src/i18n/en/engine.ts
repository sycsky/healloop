// 编码引擎的安装和状态（features/settings/EngineInstall.tsx，概览、设置、助手和侧栏共用）
import type { Entry } from './index'

export default {
  '安装 {name}': 'Install {name}',
  '正在安装…': 'Installing…',
  '重新安装': 'Try installing again',
  '更新到最新版': 'Update to latest',
  '正在更新…': 'Updating…',
  '没安装': 'Not installed',
  '启动不了': 'Won’t start',
  '用的是 healloop 安装的 {version}': 'Using {version}, installed by healloop',
  '正在下载安装 {name}，约 {mb} MB。关掉页面也会继续装。': 'Downloading and installing {name}, about {mb} MB. It keeps going if you close this page.',
  '服务器上没有 {name}。healloop 可以直接装一份，放在自己的数据目录里，不需要管理员权限，约占 {mb} MB。':
    '{name} isn’t on this server. healloop can install a copy in its own data directory. No admin rights needed; it takes about {mb} MB.',
  '安装失败：{error}': 'Installation failed: {error}',
  '{name} 启动不了，在设置里点「测试连接」看原因。': '{name} won’t start. Click “Test connection” in Settings to see why.',
  '正在安装 {name}，装好后会自动显示下一步。': 'Installing {name}. The next step appears here when it’s done.',
  '服务器上没有 {name}，点一下就能装好。已经有 {other} 了，也可以在设置里改用它。':
    '{name} isn’t on this server, but you can install it with one click. {other} is already here, so you can also switch to it in Settings.',
  '服务器上没有 {name}，点一下就能装好。想用 {other}，先在设置里改。': '{name} isn’t on this server, but you can install it with one click. To use {other} instead, switch in Settings first.',
  '正在安装 {name}，装好后 AI 助手和修复就能用。': 'Installing {name}. The assistant and fixes will work once it’s done.',
  '服务器上没有 {name}，AI 助手和修复都用不了。': '{name} isn’t installed on this server. The assistant and fixes won’t work until it is.',
  '{name} 启动不了，AI 助手和修复都用不了。': '{name} won’t start, so the assistant and fixes don’t work.',
  '还没登录过模型账号的话，最省事的是选「单独给 healloop 配一份」填 API Key；也可以在服务器上运行 {cmd}。':
    'If you haven’t signed in to a model provider yet, the easiest way is to pick “Separate config for healloop” and enter an API key. You can also run {cmd} on the server.',
} satisfies Record<string, Entry>
