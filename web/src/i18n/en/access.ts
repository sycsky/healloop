// 管理密码、登录、从外网访问
export default {
  // 登录页和第一次设密码
  '忘了密码？在运行 healloop 的机器上执行 {command} 重新设置。': 'Forgot it? Run {command} on the machine that runs healloop to set a new one.',
  '设置管理密码': 'Set an admin password',
  '第一次使用，先设一个管理密码，以后用它登录。': 'First time here. Choose an admin password; you’ll sign in with it from now on.',
  '设置码': 'Setup code',
  '启动 healloop 时，终端或日志里会打印一个链接，整个粘贴过来就行。': 'healloop prints a link in the terminal or log when it starts. Paste the whole link here.',
  '新密码': 'New password',
  '至少 {n} 位。healloop 能在服务器上执行命令，请用别处没用过的强密码。':
    'At least {n} characters. healloop can run commands on the server, so use a strong password you don’t use anywhere else.',
  '设置中…': 'Setting…',
  '设好并进入': 'Set password and continue',
  '设置失败': 'Couldn’t set the password',
  '显示密码': 'Show password',
  '隐藏密码': 'Hide password',

  // 设置 → 访问与安全
  '访问与安全': 'Access and security',
  '管理密码，以及怎么从别的地方打开 healloop、接收外部服务的报错。': 'The admin password, and how to open healloop from elsewhere and receive errors from outside services.',
  '改完后，其他设备上的登录会失效。': 'Changing it signs out your other devices.',
  '当前密码': 'Current password',
  '至少 {n} 位。': 'At least {n} characters.',
  '修改密码': 'Change password',
  '修改失败': 'Couldn’t change the password',
  '密码已修改，其他设备已退出登录': 'Password changed. Other devices are signed out.',
  '退出其他设备': 'Sign out other devices',
  '让其他设备退出登录？': 'Sign out other devices?',
  '除了这个浏览器，其他地方都要重新输入密码。': 'Everywhere except this browser will need the password again.',
  '其他设备已退出登录': 'Other devices are signed out',
  '访问地址': 'Address',
  '监听': 'Listening on',
  '只有本机能访问': 'This machine only',
  '其他机器也能访问': 'Open to other machines',
  '你现在用的': 'You’re using',
  '现在用的是没有加密的 HTTP，密码和登录状态可能被网络上的其他人看到。请按下面的方法换成 HTTPS 或 SSH 隧道。':
    'You’re on unencrypted HTTP, so others on the network could see your password and session. Switch to HTTPS or an SSH tunnel as described below.',
  '对外地址': 'Public address',
  '日志源的接入地址、合并 Webhook 和消息里的链接都用它。留空时，用你打开这个页面的地址。':
    'Used for log source URLs, the merge webhook and links in messages. If empty, the address you opened this page with is used.',
  '从外网访问': 'Access from outside',
  'healloop 能在服务器上执行命令，不要把端口直接开放到外网。按你的情况选一种：':
    'healloop can run commands on the server, so don’t open its port to the internet directly. Pick what fits:',
  '只有自己用': 'Just me',
  '走 SSH 隧道，不开放任何端口。外部服务的报错发不进来。': 'An SSH tunnel; no ports opened. Outside services can’t send errors in.',
  '有域名和公网 IP': 'I have a domain and a public IP',
  '用 Caddy 转发，自动申请 HTTPS 证书。': 'Caddy as the proxy, with automatic HTTPS certificates.',
  '没有公网 IP': 'No public IP',
  '用 Cloudflare Tunnel，域名要托管在 Cloudflare。': 'Cloudflare Tunnel. Your domain must be on Cloudflare.',
  '控制台也对外开放': 'Expose the console too',
  '任何人都能打开登录页，请用强密码。': 'Anyone can reach the sign-in page. Use a strong password.',
  '现在只放行接收报错、PR 合并通知和消息里的按钮，最安全。控制台用 SSH 隧道打开，消息里的「打开事件」链接会打不开。':
    'Only incoming errors, PR merge notices and buttons in messages get through, which is safest. Open the console over an SSH tunnel; “Open incident” links in messages won’t work.',
  '在自己的电脑上运行，保持它开着：': 'Run this on your own computer and keep it open:',
  '用户名@服务器地址': 'user@server',
  '在自己的电脑上打开：': 'Then open this on your own computer:',
  '地址': 'Address',
  '把 {domain} 解析到这台服务器，放行 80 和 443 端口。': 'Point {domain} at this server and allow ports 80 and 443.',
  '安装 Caddy': 'Install Caddy',
  '{install}，把下面的内容写进 {file}：': '{install} and put this in {file}:',
  '让配置生效：': 'Apply the configuration:',
  '安装 cloudflared': 'Install cloudflared',
  '{install}，登录并创建隧道：': '{install}, sign in and create a tunnel:',
  '<隧道 ID>': '<tunnel ID>',
  '把下面的内容写进 {file}，隧道 ID 和凭据文件的路径换成上一步打印的：': 'Put this in {file}, using the tunnel ID and credentials file path printed in the previous step:',
  '把它装成系统服务': 'install it as a system service',
  '检查配置并启动。要开机自动运行，{link}。': 'Check the configuration and start it. To run it at boot, {link}.',
  '在上面填好对外地址并保存，再到日志源页面复制新的接入地址，发一条测试报错。':
    'Fill in and save the public address above, then copy the new URL from the log source page and send a test error.',

  // 日志源的接入地址只有本机能访问时
  '这个地址只有运行 healloop 的机器能访问。报错要从别的地方发过来，先{link}。':
    'Only the machine running healloop can reach this URL. If errors come from elsewhere, {link} first.',
  '配置外网访问': 'set up outside access',
}
