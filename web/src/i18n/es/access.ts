import type { Messages } from '../en'

// 西班牙文词典，和 ../en/access.ts 一一对应
export default {
  // 登录页和第一次设密码
  '忘了密码？在运行 healloop 的机器上执行 {command} 重新设置。': '¿La olvidaste? Ejecuta {command} en la máquina donde corre healloop para poner una nueva.',
  '设置管理密码': 'Crea la contraseña de administrador',
  '第一次使用，先设一个管理密码，以后用它登录。': 'Es la primera vez que entras. Elige una contraseña de administrador; la usarás para iniciar sesión.',
  '设置码': 'Código de configuración',
  '启动 healloop 时，终端或日志里会打印一个链接，整个粘贴过来就行。': 'Al arrancar, healloop muestra un enlace en la terminal o en el registro. Pega aquí el enlace completo.',
  '新密码': 'Contraseña nueva',
  '至少 {n} 位。healloop 能在服务器上执行命令，请用别处没用过的强密码。':
    'Mínimo {n} caracteres. healloop puede ejecutar comandos en el servidor: usa una contraseña segura que no uses en otro sitio.',
  '设置中…': 'Guardando…',
  '设好并进入': 'Guardar y entrar',
  '设置失败': 'No se pudo guardar la contraseña',
  '显示密码': 'Mostrar contraseña',
  '隐藏密码': 'Ocultar contraseña',

  // 设置 → 访问与安全
  '访问与安全': 'Acceso y seguridad',
  '管理密码，以及怎么从别的地方打开 healloop、接收外部服务的报错。':
    'La contraseña de administrador, y cómo abrir healloop desde otro sitio y recibir errores de servicios externos.',
  '改完后，其他设备上的登录会失效。': 'Al cambiarla se cierra la sesión en tus otros dispositivos.',
  '当前密码': 'Contraseña actual',
  '至少 {n} 位。': 'Mínimo {n} caracteres.',
  '修改密码': 'Cambiar contraseña',
  '修改失败': 'No se pudo cambiar la contraseña',
  '密码已修改，其他设备已退出登录': 'Contraseña cambiada. Se cerró la sesión en los otros dispositivos.',
  '退出其他设备': 'Cerrar otras sesiones',
  '让其他设备退出登录？': '¿Cerrar la sesión en los otros dispositivos?',
  '除了这个浏览器，其他地方都要重新输入密码。': 'Habrá que volver a escribir la contraseña en todas partes menos en este navegador.',
  '其他设备已退出登录': 'Se cerró la sesión en los otros dispositivos',
  '访问地址': 'Dirección',
  '监听': 'Escucha en',
  '只有本机能访问': 'Solo esta máquina',
  '其他机器也能访问': 'Accesible desde otras máquinas',
  '你现在用的': 'Estás usando',
  '现在用的是没有加密的 HTTP，密码和登录状态可能被网络上的其他人看到。请按下面的方法换成 HTTPS 或 SSH 隧道。':
    'Estás usando HTTP sin cifrar: otras personas en la red podrían ver tu contraseña y tu sesión. Pasa a HTTPS o a un túnel SSH como se explica abajo.',
  '对外地址': 'Dirección pública',
  '日志源的接入地址、合并 Webhook 和消息里的链接都用它。留空时，用你打开这个页面的地址。':
    'Se usa en las URL de las fuentes de logs, el webhook de fusión y los enlaces de los mensajes. Si está vacía, se usa la dirección con la que abriste esta página.',
  '从外网访问': 'Acceso desde fuera',
  'healloop 能在服务器上执行命令，不要把端口直接开放到外网。按你的情况选一种：':
    'healloop puede ejecutar comandos en el servidor, así que no abras su puerto directamente a internet. Elige lo que te convenga:',
  '只有自己用': 'Solo para mí',
  '走 SSH 隧道，不开放任何端口。外部服务的报错发不进来。': 'Un túnel SSH, sin abrir puertos. Los servicios externos no pueden enviar errores.',
  '有域名和公网 IP': 'Tengo dominio e IP pública',
  '用 Caddy 转发，自动申请 HTTPS 证书。': 'Caddy como proxy, con certificados HTTPS automáticos.',
  '没有公网 IP': 'No tengo IP pública',
  '用 Cloudflare Tunnel，域名要托管在 Cloudflare。': 'Cloudflare Tunnel. Tu dominio debe estar en Cloudflare.',
  '控制台也对外开放': 'Exponer también la consola',
  '任何人都能打开登录页，请用强密码。': 'Cualquiera podrá abrir la página de inicio de sesión. Usa una contraseña segura.',
  '现在只放行接收报错、PR 合并通知和消息里的按钮，最安全。控制台用 SSH 隧道打开，消息里的「打开事件」链接会打不开。':
    'Solo pasan los errores entrantes, los avisos de fusión de PR y los botones de los mensajes: es lo más seguro. Abre la consola con un túnel SSH; los enlaces «Open incident» de los mensajes no funcionarán.',
  '在自己的电脑上运行，保持它开着：': 'Ejecuta esto en tu ordenador y déjalo abierto:',
  '用户名@服务器地址': 'usuario@servidor',
  '在自己的电脑上打开：': 'Luego abre esto en tu ordenador:',
  '地址': 'Dirección',
  '把 {domain} 解析到这台服务器，放行 80 和 443 端口。': 'Apunta {domain} a este servidor y permite los puertos 80 y 443.',
  '安装 Caddy': 'Instala Caddy',
  '{install}，把下面的内容写进 {file}：': '{install} y pon esto en {file}:',
  '让配置生效：': 'Aplica la configuración:',
  '安装 cloudflared': 'Instala cloudflared',
  '{install}，登录并创建隧道：': '{install}, inicia sesión y crea un túnel:',
  '<隧道 ID>': '<ID del túnel>',
  '把下面的内容写进 {file}，隧道 ID 和凭据文件的路径换成上一步打印的：':
    'Pon esto en {file}, con el ID del túnel y la ruta del archivo de credenciales que mostró el paso anterior:',
  '把它装成系统服务': 'instálalo como servicio del sistema',
  '检查配置并启动。要开机自动运行，{link}。': 'Comprueba la configuración y arráncalo. Para que se inicie con el sistema, {link}.',
  '在上面填好对外地址并保存，再到日志源页面复制新的接入地址，发一条测试报错。':
    'Rellena y guarda la dirección pública de arriba; después copia la nueva URL en la página de la fuente de logs y envía un error de prueba.',

  // 日志源的接入地址只有本机能访问时
  '这个地址只有运行 healloop 的机器能访问。报错要从别的地方发过来，先{link}。':
    'Solo la máquina donde corre healloop puede acceder a esta URL. Si los errores llegan de otro sitio, primero {link}.',
  '配置外网访问': 'configura el acceso externo',
} satisfies Messages
