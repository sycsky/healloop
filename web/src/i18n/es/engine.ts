// 编码引擎的安装和状态（features/settings/EngineInstall.tsx，概览、设置、助手和侧栏共用）
import type { Messages } from '../en'

export default {
  '安装 {name}': 'Instalar {name}',
  '正在安装…': 'Instalando…',
  '重新安装': 'Reintentar la instalación',
  '更新到最新版': 'Actualizar a la última versión',
  '正在更新…': 'Actualizando…',
  '没安装': 'No instalado',
  '启动不了': 'No arranca',
  '用的是 healloop 安装的 {version}': 'En uso: {version}, instalada por healloop',
  '正在下载安装 {name}，约 {mb} MB。关掉页面也会继续装。': 'Descargando e instalando {name}, unos {mb} MB. Sigue aunque cierres esta página.',
  '服务器上没有 {name}。healloop 可以直接装一份，放在自己的数据目录里，不需要管理员权限，约占 {mb} MB。':
    '{name} no está en este servidor. healloop puede instalar una copia en su propio directorio de datos. No hacen falta permisos de administrador; ocupa unos {mb} MB.',
  '安装失败：{error}': 'Error al instalar: {error}',
  '{name} 启动不了，在设置里点「测试连接」看原因。': '{name} no arranca. Pulsa «Probar conexión» en Ajustes para ver el motivo.',
  '正在安装 {name}，装好后会自动显示下一步。': 'Instalando {name}. Al terminar, aquí aparecerá el siguiente paso.',
  '服务器上没有 {name}，点一下就能装好。已经有 {other} 了，也可以在设置里改用它。':
    '{name} no está en este servidor, pero se instala con un clic. {other} ya está instalado, así que también puedes cambiar a él en Ajustes.',
  '服务器上没有 {name}，点一下就能装好。想用 {other}，先在设置里改。': '{name} no está en este servidor, pero se instala con un clic. Si prefieres {other}, cámbialo antes en Ajustes.',
  '正在安装 {name}，装好后 AI 助手和修复就能用。': 'Instalando {name}. El asistente y las correcciones funcionarán cuando termine.',
  '服务器上没有 {name}，AI 助手和修复都用不了。': '{name} no está instalado en este servidor. Hasta entonces no funcionarán ni el asistente ni las correcciones.',
  '{name} 启动不了，AI 助手和修复都用不了。': '{name} no arranca, así que no funcionan ni el asistente ni las correcciones.',
  '还没登录过模型账号的话，最省事的是选「单独给 healloop 配一份」填 API Key；也可以在服务器上运行 {cmd}。':
    'Si aún no has iniciado sesión con ningún proveedor de modelos, lo más fácil es elegir «Configuración propia de healloop» e introducir una API Key. También puedes ejecutar {cmd} en el servidor.',
} satisfies Messages
