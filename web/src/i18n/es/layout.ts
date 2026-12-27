import type { Messages } from '../en'
import { plural } from '../en/plural'

// 西班牙文词典，和 ../en/layout.ts 一一对应
export default {
  // 顶栏
  '位置': 'Ruta de navegación',
  '实时连接中断，正在重连': 'Se perdió la conexión en vivo, reconectando',
  '搜索或跳转（{key}）': 'Buscar o ir a ({key})',
  '搜索或跳转…': 'Buscar o ir a…',
  '搜索或跳转': 'Buscar o ir a',

  // 停机开关
  '恢复流水线？': '¿Reanudar el pipeline?',
  '开启停机开关？': '¿Activar el interruptor de emergencia?',
  '恢复后会继续自动分诊和修复新的报错，停机期间收到的报错也会开始处理。':
    'Los errores nuevos volverán a pasar por triaje y a corregirse automáticamente, incluidos los que llegaron durante la pausa.',
  '开启后不再自动分诊和修复新的报错，报错照常记录。已经在跑的修复会继续跑完。':
    'Los errores nuevos dejarán de pasar por triaje y de corregirse automáticamente, pero se seguirán registrando. Las correcciones en curso terminarán.',
  '恢复运行': 'Reanudar',
  '已停机，点击恢复流水线': 'En pausa. Haz clic para reanudar el pipeline',
  '流水线运行中，点击停机': 'Pipeline en ejecución. Haz clic para pausarlo',
  '已停机': 'En pausa',
  '运行中': 'En ejecución',
  '流水线运行中': 'Pipeline en ejecución',
  '恢复': 'Reanudar',
  '恢复流水线': 'Reanudar pipeline',
  '停机：暂停自动修复': 'Pausar: detener la corrección automática',

  // 侧栏
  '主导航': 'Navegación principal',
  '仓库@@tab': 'Repos',
  '日志源@@tab': 'Fuentes',
  '个需处理': 'por atender',
  '返回{name}': 'Volver a {name}',
  '外观、语言和退出登录': 'Apariencia, idioma y cierre de sesión',
  '未检测到': 'No encontrado',
  '需要登录': 'Sin sesión',
  '可用': 'Listo',
  '编码引擎@@short': 'Motor',
  '首次修复时启动': 'Se inicia con la primera corrección',
  '未配置': 'Sin configurar',
  '可升级 v{v}': 'Actualizar a v{v}',
  '退出登录': 'Cerrar sesión',
  '退出': 'Salir',

  // 登录
  '登录失败': 'No se pudo iniciar sesión',
  '登录 healloop': 'Inicia sesión en healloop',
  '管理密码在数据目录的 config.json 里，首次启动时也会打印在终端。':
    'La contraseña de administrador está en config.json, en el directorio de datos. También se muestra en la terminal en el primer arranque.',
  '管理密码': 'Contraseña de administrador',
  '登录中…': 'Iniciando sesión…',
  '登录': 'Iniciar sesión',

  // 命令面板
  '搜事件、仓库、日志源，或跳到某个页面…': 'Busca incidentes, repositorios o fuentes de logs, o ve a una página…',
  '搜索中': 'Buscando',
  '没有找到': 'Sin resultados',
  '在事件里搜「{q}」，共 {n} 个': (v) => plural(v.n, 'Ver el incidente que coincide con «{q}»', 'Ver los {n} incidentes que coinciden con «{q}»'),
  '跳转': 'Ir a',
  '、': ', ',
  '操作': 'Acciones',
  '问 AI：{q}': 'Chat IA: {q}',
  '选择': 'Seleccionar',
  '打开': 'Abrir',
} satisfies Messages
