import type { Messages } from '../en'
import { plural } from '../en/plural'

// 西班牙文词典，和 ../en/settings.ts 一一对应
export default {
  // ---- 通用表单组件
  '移除 {v}': 'Quitar {v}',
  '复制失败，请手动选中复制': 'No se pudo copiar. Selecciona el texto y cópialo manualmente.',
  '复制{label}': 'Copiar {label}',
  '代码': 'código',
  '未保存的修改': 'Cambios sin guardar',
  '有修改还没保存': 'Tienes cambios sin guardar',
  '撤销@@discard': 'Descartar',
  '保存修改': 'Guardar cambios',
  '离开后这些修改会丢掉。': 'Si sales, se perderán estos cambios.',
  '不保存，离开': 'Salir sin guardar',
  '已保存。输入新值可替换': 'Guardado. Escribe otro valor para reemplazarlo',
  '保存后会清除': 'Se borrará al guardar',
  '清除': 'Borrar',
  '撤销清除': 'No borrar',

  // ---- 字段、单位、时长
  '请填不小于 {min} 的整数': 'Escribe un número entero de al menos {min}',
  '请填不小于 {min} 的数字': 'Escribe un número de al menos {min}',
  '{h} 小时 {m} 分钟': (v) => `${plural(v.h, '{h} hora', '{h} horas')} ${plural(v.m, '{m} minuto', '{m} minutos')}`,
  '{h} 小时': (v) => plural(v.h, '{h} hora', '{h} horas'),
  '{m} 分 {s} 秒': '{m} min {s} s',
  '{m} 分钟': (v) => plural(v.m, '{m} minuto', '{m} minutos'),
  '未保存': 'Sin guardar',
  '即 {d}': 'Equivale a {d}',
  '{a}。{b}': '{a}. {b}',
  '秒': 's',
  '美元': 'USD',
  '行': 'líneas',

  // ---- 页面与分节
  'AI 用什么工具、什么模型改代码。': 'Qué herramienta y qué modelo usa la IA para cambiar el código.',
  '新报错进来后，由它判断要不要自动修。': 'Decide si cada error nuevo se corrige automáticamente.',
  '修复流程': 'Flujo de corrección',
  '修复前后做哪些检查，什么时候停下来问你。': 'Qué se comprueba antes y después de corregir, y cuándo parar a preguntarte.',
  '限额与超时': 'Límites y tiempos',
  '花多少钱、同时修几个、每一步最多等多久。': 'Cuánto gastar, cuántas correcciones simultáneas y cuánto puede durar cada paso.',
  '全局的 GitHub 令牌，以及 PR 合并后通知 healloop 的 Webhook。': 'El token global de GitHub y el webhook que avisa a healloop cuando se fusiona un PR.',
  '通知': 'Notificaciones',
  '需要你处理的事件发到哪里。': 'Adónde enviar los incidentes por atender.',
  '版本': 'Versión',
  '版本与升级': 'Versión y actualización',
  '当前版本、在线升级和匿名统计。': 'La versión actual, la actualización en línea y las estadísticas anónimas.',
  '保存失败': 'No se pudo guardar',
  '设置加载失败': 'No se pudieron cargar los ajustes',
  '全局设置，对所有仓库生效。仓库自己的配置在「{link}」里。': 'Ajustes globales para todos los repositorios. Los de cada repositorio están en {link}.',
  '设置分节': 'Secciones de ajustes',
  '有未保存的修改': 'Tiene cambios sin guardar',

  // ---- Claude Code 登录
  'Claude 账号': 'Cuenta de Claude',
  '（{plan}）': ' ({plan})',
  ' · 有效期至 {date}': ' · válida hasta el {date}',
  '已登录 {who}': 'Sesión iniciada como {who}',
  '读取失败': 'No se pudo cargar',
  '检测中…': 'Comprobando…',
  '读不到登录状态（claude 没装，或版本太旧不支持网页登录）': 'No se puede leer el estado de la sesión (claude no está instalado o su versión es demasiado antigua para iniciar sesión desde el navegador)',
  '用的是环境变量 {env} 里的凭据，调用失败：{error}': 'Se usan las credenciales de la variable de entorno {env}. La llamada falló: {error}',
  '用的是环境变量 {env} 里的凭据': 'Se usan las credenciales de la variable de entorno {env}',
  '登录已失效：{error}': 'La sesión caducó: {error}',
  '重新登录': 'Volver a iniciar sesión',
  '没有登录，修复会失败': 'Sesión no iniciada. Las correcciones fallarán',
  '登录': 'Iniciar sesión',
  '获取登录链接失败': 'No se pudo obtener el enlace de inicio de sesión',
  '登录失败': 'No se pudo iniciar sesión',
  '完成': 'Listo',
  '正在获取…': 'Obteniendo…',
  '获取登录链接': 'Obtener enlace',
  '重新获取链接': 'Obtener otro enlace',
  '正在验证…': 'Verificando…',
  '完成登录': 'Completar inicio de sesión',
  '登录 Claude Code': 'Iniciar sesión en Claude Code',
  '登录的是运行 healloop 的服务器上的 Claude Code{dir}。不用登录服务器，授权在你自己的浏览器里完成。':
    'Esto inicia sesión en Claude Code en el servidor donde se ejecuta healloop{dir}. No tienes que entrar en el servidor: la autorización se hace en tu navegador.',
  '（配置目录 {path}）': ' (directorio de configuración {path})',
  '登录成功：{email}{plan}。之后的修复和 AI 助手都用这个账号。': 'Sesión iniciada como {email}{plan}. A partir de ahora, las correcciones y el asistente usarán esta cuenta.',
  '登录成功{plan}。之后的修复和 AI 助手都用这个账号。': 'Sesión iniciada{plan}. A partir de ahora, las correcciones y el asistente usarán esta cuenta.',
  '账号类型': 'Tipo de cuenta',
  'Claude 订阅账号': 'Suscripción de Claude',
  'Pro / Max / Team / Enterprise，用订阅额度。': 'Pro, Max, Team o Enterprise. Usa el cupo de tu suscripción.',
  '按 API 用量计费。': 'Se factura por uso de la API.',
  '打开授权页，用要给 healloop 用的账号登录并授权。': 'Abre la página de autorización, inicia sesión con la cuenta que debe usar healloop y autorízala.',
  '授权后页面上会显示一段授权码，复制它。': 'La página mostrará un código de autorización. Cópialo.',
  '粘贴到下面，点「完成登录」。链接 10 分钟内有效。': 'Pégalo abajo y haz clic en «Completar inicio de sesión». El enlace es válido durante 10 minutos.',
  '登录链接': 'Enlace de inicio de sesión',
  '打开授权页': 'Abrir página de autorización',
  '授权码': 'Código de autorización',
  '粘贴授权页上显示的授权码': 'Pega el código de la página de autorización',

  // ---- 编码引擎
  '没找到 claude 命令': 'No se encontró el comando claude',
  '要重新登录': 'Sin sesión',
  '可用': 'Listo',
  '运行中': 'En ejecución',
  '首次修复时自动启动': 'Se inicia con la primera corrección',
  '连上了：{provider}/{model} 回复「{reply}」': 'Conectado: {provider}/{model} respondió «{reply}»',
  '（空）': '(vacío)',
  '连接失败：{error}': 'Falló la conexión: {error}',
  '测试失败': 'Falló la prueba',
  '引擎已重启': 'Motor reiniciado',
  '引擎重启了，但没有在运行，请检查配置': 'El motor se reinició, pero no está en ejecución. Revisa la configuración.',
  '重启失败': 'No se pudo reiniciar',
  '用哪个编码引擎': 'Qué motor de código usar',
  'AI 修复代码用的工具。修复、审查、对抗测试和「编码引擎读代码」的分诊都走它。':
    'La herramienta con la que la IA cambia el código. La usan las correcciones, las revisiones, las pruebas adversariales y el triaje «El motor lee el código».',
  '当前在用 {name}': 'En uso: {name}',
  '开源，能接各家模型：OpenRouter、DeepSeek、Kimi 或任何 OpenAI 兼容接口。': 'De código abierto. Funciona con la mayoría de los modelos: OpenRouter, DeepSeek, Kimi o cualquier API compatible con OpenAI.',
  'Anthropic 官方，用 Claude 订阅账号或 API Key。': 'La herramienta oficial de Anthropic. Usa una suscripción de Claude o una API key.',
  '配置方式': 'Configuración',
  '用本机的 Claude Code': 'Usar el Claude Code de este servidor',
  '读这台服务器上 Claude Code 的全局配置和已登录账号': 'Lee la configuración global y la cuenta iniciada de Claude Code en este servidor',
  '单独给 healloop 配一份': 'Configuración propia de healloop',
  '独立的 API Key 和数据，不影响本机的 Claude Code': 'API key y datos independientes. No afecta al Claude Code de este servidor',
  '账号': 'Cuenta',
  '官方 API 留空': 'Vacío para la API oficial',
  '别名或完整的模型 ID，留空用默认模型。': 'Un alias o el ID completo del modelo. Déjalo vacío para usar el modelo predeterminado.',
  '用本机的 opencode': 'Usar el opencode de este servidor',
  '读这台服务器上 opencode 的全局配置和已登录凭据': 'Lee la configuración global y las credenciales guardadas de opencode en este servidor',
  '独立的 provider、Key 和数据，不影响全局配置': 'Provider, clave y datos independientes. No afecta a la configuración global',
  'provider/model，留空用全局默认模型。': 'provider/model. Déjalo vacío para usar el modelo global predeterminado.',
  '模型 ID': 'ID del modelo',
  'npm 适配器': 'Adaptador npm',
  'OpenAI 兼容接口用默认值就行。': 'El valor predeterminado sirve para las API compatibles con OpenAI.',
  '单独配置写在 healloop 的数据目录里，opencode 不读你的全局配置，凭据也分开存。改完要重启引擎才生效。':
    'La configuración propia se guarda en el directorio de datos de healloop: opencode no lee tu configuración global y las credenciales se guardan aparte. Reinicia el motor para aplicar los cambios.',
  '检查连接': 'Comprobar la conexión',
  '按保存后的设置发一条消息给模型，看能不能用。有没保存的修改会先保存。': 'Envía un mensaje al modelo con los ajustes guardados para ver si funciona. Los cambios sin guardar se guardan antes.',
  '保存并测试连接': 'Guardar y probar conexión',
  '测试连接': 'Probar conexión',
  '重启引擎': 'Reiniciar motor',
  '现在重启引擎？': '¿Reiniciar el motor ahora?',
  '有 {n} 个事件正在修复，重启会打断它们，需要之后重新修复。': (v) => plural(v.n, 'Se está corrigiendo {n} incidente. El reinicio lo interrumpirá y habrá que corregirlo de nuevo más tarde.', 'Se están corrigiendo {n} incidentes. El reinicio los interrumpirá y habrá que corregirlos de nuevo más tarde.'),
  '重启': 'Reiniciar',

  // ---- 决策模型
  '谁来判断要不要修': 'Quién decide qué se corrige',
  '每个新报错先分诊：是代码缺陷就自动修，不是就跳过，拿不准就转给你。没配好时事件都会转人工，可以在事件页手动触发修复。':
    'Cada error nuevo pasa primero por triaje: los bugs de código se corrigen automáticamente, lo demás se omite y los casos dudosos se escalan. Mientras no lo configures, todos los incidentes se escalan y puedes iniciar la corrección manualmente en la página del incidente.',
  '没配置': 'Sin configurar',
  '决策方式': 'Método de triaje',
  '编码引擎读代码判断': 'El motor lee el código',
  '拉仓库最新代码，由编码引擎只读地看相关代码再判断。最准，花费计入每日预算。':
    'Descarga la última versión del código y el motor de código lee las partes relevantes, en modo de solo lectura, antes de decidir. Es lo más preciso; el gasto cuenta para el presupuesto diario.',
  'LLM 对话': 'Chat con LLM',
  'OpenAI 兼容接口，只看报错和日志，不看代码。快、便宜。': 'Una API compatible con OpenAI que solo ve el error y los logs, no el código. Rápida y barata.',
  'Jev 决策模型': 'Modelo de triaje Jev',
  'TypeSafe System One 的专用决策端点，只看日志，返回结构化决策。': 'El endpoint de decisión de TypeSafe System One. Solo ve los logs y devuelve una decisión estructurada.',
  '编码引擎分诊': 'Triaje con motor de código',
  '分诊用的模型': 'Modelo para el triaje',
  '留空和修复用同一个': 'Vacío: el mismo de la corrección',
  'OpenCode 填 provider/model。分诊只读代码，可以用便宜一点的模型。': 'En OpenCode, usa provider/model. El triaje solo lee código, así que basta un modelo más barato.',
  '思考强度': 'Nivel de razonamiento',
  '默认（用模型自带设置）': 'Predeterminado (el del modelo)',
  '超时@@setting': 'Tiempo límite',
  'LLM 接口': 'API del LLM',
  'gpt-4o-mini、deepseek-chat…': 'gpt-4o-mini, deepseek-chat…',
  'Jev 端点': 'Endpoint de Jev',
  '决策端点': 'Endpoint de decisión',
  'OpenRouter：端点 {endpoint} + OpenRouter 的 Key + 模型 {model}。': 'OpenRouter: endpoint {endpoint} + tu clave de OpenRouter + modelo {model}.',
  'TypeSafe 原生：端点 {endpoint} + TypeSafe 的 Key + 模型 {model}。': 'TypeSafe directo: endpoint {endpoint} + tu clave de TypeSafe + modelo {model}.',

  // ---- 修复流程
  '修复前后的检查': 'Comprobaciones antes y después de corregir',
  '仓库配了测试命令时，这些检查才会跑。每项都会多花一些时间和费用，但能挡住不少错误的修复。':
    'Solo se ejecutan si el repositorio tiene comando de pruebas. Cada una añade algo de tiempo y gasto, pero evitan muchas correcciones erróneas.',
  '先复现再修复': 'Reproducir antes de corregir',
  'AI 先写一个能复现报错的测试，healloop 在修复前后各跑一次核实。复现不了不会挡住修复，只在 PR 和通知里标「未复现」，也不会直推主分支。':
    'La IA escribe primero una prueba que reproduce el error, y healloop la ejecuta antes y después de la corrección para comprobarlo. Si no consigue reproducirlo, la corrección sigue adelante, marcada como «No reproducido» en el PR y en las notificaciones, y nunca se sube a la rama principal.',
  '对抗测试': 'Pruebas adversariales',
  '修复通过验证后，另派一个 AI 专门写测试找漏洞，只能新建测试文件。测试通过就随修复一起提交；失败就交回去补修；补不好就不提交这些测试，在 PR 里标「有争议」。':
    'Cuando la corrección pasa la verificación, otra IA escribe pruebas para buscarle huecos y solo puede crear archivos de pruebas nuevos. Las que pasan se incluyen en el commit de la corrección; si alguna falla, la corrección vuelve atrás para completarse; si no se logra, esas pruebas se descartan y el PR se marca como «En disputa».',
  '推送前 AI 审查': 'Revisión con IA antes del push',
  '没通过审查的修复不会直推主分支，并通知你。': 'Las correcciones que no superan la revisión nunca se suben a la rama principal, y recibes un aviso.',
  '审查用的模型': 'Modelo para la revisión',
  '审查思考强度': 'Nivel de razonamiento de la revisión',
  '和修复一样': 'Igual que en la corrección',
  '和你配合': 'Trabajar contigo',
  '拿不准时问你': 'Preguntarte en caso de duda',
  'AI 遇到有几种修法、需要你拍板的情况，会暂停修复，在通知和事件页里给出选项，等你选了再继续。关掉就由 AI 自己判断。':
    'Cuando hay varias formas de corregir algo y conviene que decidas tú, la IA hace una pausa, te da opciones en la notificación y en la página del incidente, y continúa cuando eliges. Desactívalo para que decida la IA.',
  '从你的修改里学习': 'Aprender de tus cambios',
  'AI 的 PR 被你改过再合并时，总结出这个仓库的写法习惯，等你确认后用于以后的修复。原样合并的不花钱。':
    'Cuando editas un PR de la IA antes de fusionarlo, healloop deduce de tus cambios las convenciones del repositorio y, cuando las confirmas, las aplica en las siguientes correcciones. Los PR fusionados sin cambios no generan gasto.',
  '需要先在「{link}」配好合并 Webhook。': 'Antes hay que configurar el webhook de fusión en {link}.',
  '越高越慢、越贵。OpenCode 下各模型支持的档位不同，模型不支持的档位不一定生效。':
    'Cuanto más alto, más lento y caro. En OpenCode, cada modelo admite niveles distintos; un nivel no admitido puede no tener efecto.',
  '修复@@effort': 'Corrección',

  // ---- AI 助手
  'AI 助手在服务器上能做什么，风险由你决定。': 'Qué puede hacer el asistente en el servidor. Tú decides cuánto riesgo asumir.',
  '操作 healloop': 'Operar healloop',
  '助手能做的和你在网页上能做的一样。这两项设置只能你自己在这里改，助手改不了。':
    'El asistente puede hacer lo mismo que tú en la web. Estos dos ajustes solo puedes cambiarlos tú, aquí; el asistente no puede.',
  '改动前先问你': 'Preguntar antes de hacer cambios',
  '修复或删除事件、改仓库、改日志源、改设置这类操作，先在对话里给你一张确认卡片，你点了才执行。关掉后助手直接执行，卡片照样留在对话里。写技能、设环境变量、试跑技能不需要确认。':
    'En acciones como corregir o eliminar incidentes, o cambiar repositorios, fuentes de logs o ajustes, el asistente te muestra antes una tarjeta de aprobación en la conversación y solo actúa si la apruebas. Si lo desactivas, actúa directamente y la tarjeta queda igualmente en la conversación. Escribir habilidades, definir variables de entorno y probar habilidades nunca requiere aprobación.',
  '执行命令': 'Ejecución de comandos',
  '只影响 AI 助手。修复时照常执行验证命令，不受这里控制。': 'Solo afecta al asistente. Las correcciones siguen ejecutando los comandos de verificación.',
  '允许 AI 助手执行命令': 'Permitir que el asistente ejecute comandos',
  '开着时，助手能以运行 healloop 的系统用户身份执行任何命令，读写这个用户能访问的所有文件，包括 healloop 的数据库、密钥和安装目录。关掉后它不能执行命令，写好的技能仍由 healloop 代为试跑。从下一条消息起生效。':
    'Si está activado, el asistente puede ejecutar cualquier comando con el usuario del sistema que ejecuta healloop, y leer o escribir todos los archivos a los que ese usuario tenga acceso, incluidos la base de datos, los secretos y el directorio de instalación de healloop. Si está desactivado, no puede ejecutar comandos, y healloop sigue probando por él las habilidades que escribe. Se aplica a partir del siguiente mensaje.',

  // ---- 限额与超时
  '花费和并发': 'Gasto y concurrencia',
  '每日预算': 'Presupuesto diario',
  '0 表示不限。超过后当天新的报错转人工。按 UTC 零点（北京时间早上 8 点）重新计算。': '0 significa sin límite. Al agotarse, los errores nuevos de ese día se escalan. Se reinicia a las 00:00 UTC.',
  '同时修复几个': 'Correcciones simultáneas',
  '其余的排队。': 'Las demás esperan en la cola.',
  '单次改动上限': 'Máx. líneas por corrección',
  '改动超过这么多行就不提交，转人工。对抗测试新增的测试文件不计入。': 'Si una corrección cambia más líneas, no se hace commit y se escala. No cuentan los archivos nuevos de las pruebas adversariales.',
  '复发判断窗口': 'Ventana de recurrencia',
  '已经了结的事件，在这段时间内再报同样的错，算同一个事件。': 'Si el mismo error vuelve dentro de este plazo tras cerrarse el incidente, cuenta como el mismo incidente.',
  '修复@@timeout': 'Corrección',
  '跑验证命令': 'Comandos de verificación',
  '全局停机开关在页面顶栏，随时可以开关。': 'El interruptor de emergencia global está en la barra superior. Puedes cambiarlo en cualquier momento.',

  // ---- 代码平台
  'github.com 的仓库没单独填令牌时用这个。GitLab、Gitea 和 GitHub Enterprise 的令牌在「仓库」里按仓库填。':
    'Se usa en los repositorios de github.com que no tienen token propio. Los tokens de GitLab, Gitea y GitHub Enterprise se configuran por repositorio en «Repositorios».',
  '需要 Contents 和 Pull requests 的读写权限。': 'Necesita permisos de lectura y escritura en Contents y Pull requests.',
  '合并 Webhook': 'Webhook de fusión',
  'PR / 合并请求合并后自动关闭事件、回复工单，也用来从你的修改里学习。GitHub、GitLab、Gitea 共用一个地址。':
    'Cierra incidentes y responde tickets cuando se fusiona su PR o merge request, y permite aprender de tus cambios. GitHub, GitLab y Gitea comparten la misma URL.',
  'Webhook 地址': 'URL del webhook',
  '密钥': 'Secreto',
  '必填，留空时这个 Webhook 不工作': 'Obligatorio. Sin él, este webhook no funciona',
  '随机生成': 'Generar',
  '仓库 Settings → Webhooks，Content type 选 application/json，Secret 填上面的密钥，事件选 Pull requests。':
    'En el repositorio, abre Settings → Webhooks. En Content type elige application/json, pon el secreto de arriba en Secret y selecciona el evento Pull requests.',
  '仓库 Settings → Webhooks，Secret token 填上面的密钥，触发器勾选 Merge request events。':
    'En el repositorio, abre Settings → Webhooks. Pon el secreto de arriba en Secret token y marca Merge request events.',

  // ---- 通知
  '飞书': 'Feishu (Lark)',
  '飞书群': 'el grupo de Feishu',
  '群机器人 Webhook 地址': 'URL del webhook del bot de grupo',
  '签名密钥': 'Secreto de firma',
  '开启了「签名校验」时填': 'Necesario si está activada la verificación de firma',
  '群设置 → 群机器人 → 添加「自定义机器人」。安全设置选「签名校验」，或把自定义关键词设为 healloop。':
    'Ajustes del grupo → Bots → añade un bot personalizado. En seguridad, elige la verificación de firma o define healloop como palabra clave personalizada.',
  '钉钉': 'DingTalk',
  '钉钉群': 'el grupo de DingTalk',
  '加签密钥': 'Secreto de firma',
  'SEC 开头，安全设置选「加签」时填': 'Empieza por SEC. Necesario si la seguridad usa firma',
  '群设置 → 机器人 → 添加机器人 → 自定义。安全设置选「加签」，或把自定义关键词设为 healloop。':
    'Ajustes del grupo → Bots → Añadir bot → Personalizado. En seguridad, elige la firma o define healloop como palabra clave personalizada.',
  '企业微信': 'WeCom',
  '企业微信群': 'el grupo de WeCom',
  '群聊 → 右上角 → 消息推送 / 群机器人 → 添加。消息用 Markdown 发，操作用文字链接代替按钮。':
    'Chat de grupo → menú superior derecho → Notificaciones push / Bots de grupo → Añadir. Los mensajes se envían en Markdown, con enlaces de texto en lugar de botones.',
  'Slack 频道': 'el canal de Slack',
  'Incoming Webhook 地址': 'URL del incoming webhook',
  'Discord 频道': 'el canal de Discord',
  '频道 Webhook 地址': 'URL del webhook del canal',
  '频道设置 → 整合 → Webhook': 'Ajustes del canal → Integraciones → Webhooks',
  '已发送，到{where}里看看': 'Enviado. Revisa {where}.',
  '发送失败：{error}': 'No se pudo enviar: {error}',
  '发送失败': 'No se pudo enviar',
  '保存并测试': 'Guardar y probar',
  '发测试消息': 'Enviar prueba',
  '填了地址的渠道都会收到通知：待人工、修复失败、PR 待审查、修复已推送和仅通知的事件，以及 Claude Code 登录失效。':
    'Todos los canales con URL reciben avisos de incidentes escalados, correcciones fallidas, PR por revisar, correcciones subidas e incidentes de solo notificar, y también cuando caduca la sesión de Claude Code.',
  '消息里的「确认修复」和选项按钮不用登录就能点，请只把机器人放在可信的群里。':
    'Cualquiera que vea un mensaje puede pulsar los botones para confirmar la corrección o elegir una opción sin iniciar sesión, así que añade el bot solo a grupos de confianza.',

  // ---- 版本与升级
  '等待超时，请到服务器上看看 healloop 是不是在运行': 'Se agotó el tiempo de espera. Comprueba en el servidor que healloop esté en ejecución.',
  '检查失败': 'No se pudo comprobar',
  '升级失败': 'No se pudo actualizar',
  '检查更新': 'Buscar actualizaciones',
  '读取失败：{error}': 'No se pudo cargar: {error}',
  '读取中…': 'Cargando…',
  '当前版本': 'Actual',
  '最新版本': 'Última',
  '查询失败': 'No se pudo consultar',
  '可升级': 'Actualización disponible',
  '已是最新': 'Al día',
  '运行方式': 'Tipo de instalación',
  '没找到': 'No encontrado',
  '升级中，别关这个页面…': 'Actualizando. No cierres esta página…',
  '升级到 v{version}': 'Actualizar a v{version}',
  '升级后 healloop 在后台运行，日志写到数据目录的 healloop.log，原来的终端按 Ctrl+C 停不掉它。':
    'Tras la actualización, healloop se ejecuta en segundo plano y escribe los logs en healloop.log, en el directorio de datos. Ctrl+C en la terminal original no lo detendrá.',
  '{reason}。手动升级：{command}': '{reason}. Para actualizar manualmente: {command}',
  // 语言
  'AI 和通知写给你看的内容用什么语言，以及界面语言。': 'El idioma de los textos de la IA y las notificaciones, y el de esta interfaz.',
  '内容语言': 'Idioma del contenido',
  'AI 写的说明、提问和复盘，以及 PR、提交信息、通知和事件记录，都用这种语言。对所有人生效。':
    'Las explicaciones, preguntas y postmortems que escribe la IA usan este idioma, igual que los PR, los mensajes de commit, las notificaciones y los registros de incidentes. Se aplica a todos.',
  '保存后，新写的内容改用这种语言；已有的事件记录和 PR 不会改写。':
    'Al guardar, el contenido nuevo usará este idioma. Los registros de incidentes y los PR existentes no cambian.',
  '你的界面是{ui}，AI 和通知写的内容是{content}。要统一的话，在这里或下面改其中一个。':
    'Tu interfaz está en {ui}, pero los textos de la IA y las notificaciones están en {content}. Para unificarlos, cambia uno de los dos aquí o más abajo.',
  'AI 和通知写的内容目前只有中文和英文。': 'Por ahora, los textos de la IA y las notificaciones solo están disponibles en chino e inglés.',
  '跟随浏览器（{name}）': 'Idioma del navegador ({name})',
  '界面语言': 'Idioma de la interfaz',
  '只影响这个浏览器，切换后页面会刷新。':
    'Solo afecta a este navegador. La página se recarga al cambiarlo.',
  // ---- 沙箱
  '沙箱': 'Sandbox',
  '测试版': 'Beta',
  '把 AI 和它跑的代码关进一次性的 Docker 容器。': 'Encierra a la IA y el código que ejecuta en contenedores Docker desechables.',
  'Docker 沙箱': 'Sandbox de Docker',
  'AI 改代码、装依赖、跑验证命令，每一步都在一个新的容器里进行，跑完就删。容器里没有外网，也看不到 healloop 的数据库、令牌和服务器上的其他文件。':
    'Editar código, instalar dependencias y ejecutar las comprobaciones se hacen cada vez en un contenedor nuevo que luego se borra. El contenedor no tiene acceso a internet ni ve la base de datos de healloop, sus tokens ni otros archivos del servidor.',
  'Docker 不可用': 'Docker no disponible',
  '在沙箱里修复': 'Corregir dentro del sandbox',
  '目前只支持 Claude Code 引擎。Docker 出问题时修复会报错停下，不会改成不隔离的方式继续。':
    'Por ahora solo es compatible con el motor Claude Code. Si Docker falla, la corrección se detiene con un error; nunca continúa sin aislamiento.',
  '现在修复会失败，要先解决：': 'Las correcciones fallarán hasta que se resuelva esto:',
  '打开之前要先解决：': 'Resuelve esto antes de activarlo:',
  '保存后，「允许 AI 助手执行命令」会一起关掉：助手不在沙箱里，又会读到外面来的报错内容。需要的话可以再手动打开。正在等你回答的修复接不上了，要重新修复。':
    'Al guardar también se desactiva «Permitir que el asistente ejecute comandos», porque el asistente está fuera del sandbox y lee errores que llegan de fuera. Puedes volver a activarlo. Las correcciones que esperan tu respuesta no se pueden reanudar y hay que repetirlas.',
  '每个仓库用什么镜像、怎么装依赖，在「{link}」的配置里填。打开沙箱之前，可以先在那里点「测试环境」试跑一遍。':
    'La imagen y el comando de instalación de cada repositorio se configuran en {link}. Antes de activar el sandbox, puedes probarlo allí con «Probar entorno».',
  '网页登录的凭据进不了沙箱。用订阅账号时，在服务器上运行 claude setup-token，把生成的令牌填在这里。用 API Key 的不用填。':
    'El inicio de sesión web no funciona en el sandbox. Si usas una suscripción, ejecuta claude setup-token en el servidor y pega aquí el token. No hace falta con una API Key.',
  '订阅令牌': 'Token de suscripción',
  '只由 healloop 在转发请求时使用，不会放进容器。': 'Solo lo usa healloop al reenviar las solicitudes. Nunca entra en el contenedor.',
  '沙箱挡不住什么': 'Qué no evita el sandbox',
  '容器和服务器共用内核，防不住针对内核漏洞的攻击。': 'Los contenedores comparten el kernel del servidor, así que no se evitan los ataques a vulnerabilidades del kernel.',
  '仓库代码本身对 AI 可见，仍可能经由放行的软件源或模型接口传出去。':
    'La IA ve el código del repositorio, que aún podría filtrarse a través de un registro de paquetes permitido o de la API del modelo.',
  '测试要连数据库、Redis，或者要自己启动容器的，在沙箱里暂时跑不了。':
    'Las pruebas que necesitan una base de datos o Redis, o que inician sus propios contenedores, todavía no funcionan en el sandbox.',
} satisfies Messages
