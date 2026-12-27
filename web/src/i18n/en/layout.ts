import type { Entry } from './index'
import { plural } from './plural'

// 外壳：顶栏、侧栏、登录页、命令面板
export default {
  // 顶栏
  '位置': 'Breadcrumb',
  '实时连接中断，正在重连': 'Live updates lost, reconnecting',
  '搜索或跳转（{key}）': 'Search or jump to ({key})',
  '搜索或跳转…': 'Search or jump to…',
  '搜索或跳转': 'Search or jump to',

  // 停机开关
  '恢复流水线？': 'Resume the pipeline?',
  '开启停机开关？': 'Turn on the kill switch?',
  '恢复后会继续自动分诊和修复新的报错，停机期间收到的报错也会开始处理。':
    'New errors will be triaged and fixed automatically again, including the ones that arrived while paused.',
  '开启后不再自动分诊和修复新的报错，报错照常记录。已经在跑的修复会继续跑完。':
    'New errors will no longer be triaged or fixed automatically, but they are still recorded. Fixes already running will finish.',
  '恢复运行': 'Resume',
  '已停机，点击恢复流水线': 'Paused. Click to resume the pipeline',
  '流水线运行中，点击停机': 'Pipeline running. Click to pause',
  '已停机': 'Paused',
  '运行中': 'Running',
  '流水线运行中': 'Pipeline running',
  '恢复': 'Resume',
  '恢复流水线': 'Resume pipeline',
  '停机：暂停自动修复': 'Pause: stop auto-fixing',

  // 侧栏
  '主导航': 'Main navigation',
  '仓库@@tab': 'Repos',
  '日志源@@tab': 'Sources',
  '个需处理': 'needing attention',
  '返回{name}': 'Back to {name}',
  '外观、语言和退出登录': 'Appearance, language and sign out',
  '未检测到': 'Not found',
  '需要登录': 'Sign-in needed',
  '可用': 'Ready',
  '编码引擎@@short': 'Coding engine',
  '首次修复时启动': 'Starts on first fix',
  '未配置': 'Not configured',
  '可升级 v{v}': 'Update to v{v}',
  '退出登录': 'Sign out',
  '退出': 'Sign out',

  // 登录
  '登录失败': 'Sign-in failed',
  '登录 healloop': 'Sign in to healloop',
  '管理密码在数据目录的 config.json 里，首次启动时也会打印在终端。':
    'The admin password is in config.json in the data directory. It is also printed in the terminal on first start.',
  '管理密码': 'Admin password',
  '登录中…': 'Signing in…',
  '登录': 'Sign in',

  // 命令面板
  '搜事件、仓库、日志源，或跳到某个页面…': 'Search incidents, repositories, log sources, or jump to a page…',
  '搜索中': 'Searching',
  '没有找到': 'No results',
  '在事件里搜「{q}」，共 {n} 个': (v) => plural(v.n, 'Show the 1 incident matching “{q}”', 'Show all {n} incidents matching “{q}”'),
  '跳转': 'Go to',
  '、': ', ',
  '操作': 'Actions',
  '问 AI：{q}': 'Ask AI: {q}',
  '选择': 'Select',
  '打开': 'Open',
} satisfies Record<string, Entry>
