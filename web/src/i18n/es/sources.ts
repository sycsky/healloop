import type { Messages } from '../en'
import { plural } from '../en/plural'

// 西班牙文词典，和 ../en/sources.ts 一一对应
export default {
  // 连接状态
  '还没收到': 'En espera',
  '请求被拒绝': 'Rechazada',
  '请求没建事件': 'Sin incidente',
  '正常': 'Conectada',
  '日志源已停用': 'Fuente de logs desactivada',
  '打到接入地址的请求都会被拒绝。在「设置」里重新启用。': 'Se rechazan las solicitudes a la URL de ingesta. Vuelve a activarla en «Ajustes».',
  '收到了请求，但被拒绝了 {status}': 'Llegó una solicitud, pero se rechazó {status}',
  '改好后再发一次，这里会自动更新': 'Corrígelo y envía otra; esto se actualiza solo',
  '收到了请求，但里面没有要处理的报错': 'Llegó una solicitud, pero sin errores que atender',
  '没有解析出报错': 'No se encontraron errores en la solicitud',
  '连通没问题，等真正的报错来就行': 'La conexión funciona. Ahora espera a que llegue un error real',
  '连通了，24 小时内收到 {n} 条报错': (v) => plural(v.n, 'Conectada. 1 error en las últimas 24 horas', 'Conectada. {n} errores en las últimas 24 horas'),
  '连通了，收到报错': 'Conectada. Están llegando errores',
  '正在等第一条报错…': 'Esperando el primer error…',
  '按接入步骤配置好之后，报错一进来这里就会显示，不用刷新。': 'Sigue los pasos de conexión. En cuanto llegue un error aparecerá aquí, sin recargar.',
  '选平台': 'Plataforma',
  '填信息': 'Datos',
  '接入并验证': 'Conectar y verificar',
  '接入步骤': 'Pasos de conexión',
  '已完成@@step': 'Hecho',

  // 列表与向导第 1、2 步
  '共 {n} 个日志源': (v) => plural(v.n, '{n} fuente de logs', '{n} fuentes de logs'),
  '最近 {time}': 'último evento {time}',
  '{n} 条 / 24 小时': (v) => plural(v.count ?? v.n, '{n} error / 24 h', '{n} errores / 24 h'),
  '已删除的仓库': 'Repositorio eliminado',
  '按服务名匹配仓库': 'Asignar por nombre de servicio',
  '报错和工单从这里进来。每个日志源有一个专属接入地址，填到 Sentry、告警系统或你的服务里。':
    'Por aquí entran los errores y los tickets. Cada fuente de logs tiene su propia URL de ingesta para ponerla en Sentry, en tu sistema de alertas o en tus servicios.',
  '日志源加载失败：{error}': 'No se pudieron cargar las fuentes de logs: {error}',
  '还没有日志源。选一个报错从哪来：': 'Todavía no hay fuentes de logs. Elige de dónde vienen tus errores:',
  '请填写名称': 'Escribe un nombre',
  '字段映射不是合法的 JSON': 'El mapeo de campos no es un JSON válido',
  '自己认得出就行，比如「生产 Sentry」。': 'Cualquier nombre que reconozcas, como «Sentry de producción».',
  '报错交给哪个仓库': 'Enviar los errores a',
  '这个日志源的报错都进这个仓库，不看服务名。': 'Todos los errores de esta fuente de logs van a este repositorio, sea cual sea el nombre del servicio.',
  '按日志里的服务名去匹配仓库绑定的服务。多个项目共用一个日志源时选这个。':
    'Compara el nombre del servicio de cada log con los servicios vinculados a tus repositorios. Elige esta opción si varios proyectos comparten una fuente de logs.',
  '可以下一步再填': 'Puedes añadirlo en el siguiente paso',
  '留空则不校验': 'Vacío: no se verifica',
  '随机生成': 'Generar',
  '字段映射（可选）': 'Mapeo de campos (opcional)',
  '字段映射': 'Mapeo de campos',
  '字段名和默认的 service / message / level / stack 不一样时填。值支持 a.b 点路径，例如 {"message": "msg", "service": "app.name"}。':
    'Rellénalo si tus campos no se llaman service / message / level / stack, los nombres predeterminados. Los valores admiten rutas con puntos a.b, p. ej. {"message": "msg", "service": "app.name"}.',
  '路径相对单条告警，例如 {"service": "labels.app"}。': 'Las rutas son relativas a cada alerta, p. ej. {"service": "labels.app"}.',
  '换个平台': 'Cambiar plataforma',
  '创建中…': 'Creando…',
  '创建，获取接入地址': 'Crear y obtener URL de ingesta',
  '三步：选报错从哪来、填几项信息、把接入地址配到那边，然后在这里等第一条报错进来。':
    'Tres pasos: elige de dónde vienen los errores, rellena unos datos y configura la URL de ingesta en el origen. Después, espera aquí el primer error.',

  // 各平台
  '新问题首次出现或复发时推过来，带完整堆栈。SaaS 和自建都行。': 'Envía los problemas nuevos y los que reaparecen, con el stack trace completo. SaaS o instancia propia.',
  '在 Sentry 建好集成后才拿得到，下一步再填也行。用旧版 WebHooks 插件时留空。':
    'Lo obtendrás al crear la integración en Sentry, así que puedes añadirlo en el siguiente paso. Déjalo vacío con el plugin WebHooks antiguo.',
  '在 Sentry 建好集成后才拿得到，用旧版 WebHooks 插件时留空。 改了之后，发送方也要一起改。':
    'Aparece en la página de la integración en Sentry. Déjalo vacío con el plugin WebHooks antiguo. Si lo cambias, actualiza también el emisor.',
  '告警': 'Alertas',
  'Prometheus Alertmanager 或 Grafana 告警的 Webhook，每条触发中的告警算一条报错。':
    'Webhook para alertas de Prometheus Alertmanager o Grafana. Cada alerta activa cuenta como un error.',
  '访问令牌': 'Token de acceso',
  '请求头要带 Authorization: Bearer <令牌>。下一步的配置里已经帮你填好。':
    'Las solicitudes deben enviar Authorization: Bearer <token>. La configuración del siguiente paso ya lo incluye.',
  '请求头要带 Authorization: Bearer <令牌>。「接入说明」里的配置会跟着变。 改了之后，发送方也要一起改。':
    'Las solicitudes deben enviar Authorization: Bearer <token>. La configuración de la pestaña «Instrucciones» se actualiza sola. Si lo cambias, actualiza también el emisor.',
  'OTel Collector 的 otlphttp 导出器。ERROR 及以上、或带异常信息的日志会建事件。':
    'El exportador otlphttp de OTel Collector. Los logs de nivel ERROR o superior, o con datos de una excepción, crean incidentes.',
  '自定义 JSON': 'JSON personalizado',
  '自定义': 'Personalizado',
  '你的服务或日志管道直接 POST JSON。字段名不一样时可以映射。': 'Tus servicios o tu pipeline de logs envían JSON directamente por POST. Los nombres de los campos se pueden mapear.',
  'HMAC 签名密钥': 'Secreto de firma HMAC',
  '可选。设置后请求头要带 X-Signature: sha256=HMAC-SHA256(密钥, 请求体)。':
    'Opcional. Si lo defines, las solicitudes deben enviar X-Signature: sha256=HMAC-SHA256(secreto, cuerpo).',
  '可选。设置后请求头要带 X-Signature: sha256=HMAC-SHA256(密钥, 请求体)。 改了之后，发送方也要一起改。':
    'Opcional. Si lo defines, las solicitudes deben enviar X-Signature: sha256=HMAC-SHA256(secreto, cuerpo). Si lo cambias, actualiza también el emisor.',

  // 接入说明
  'healloop 接入测试：这是一条测试报错': 'Prueba de conexión de healloop: este es un error de prueba',
  '<令牌>': '<token>',
  '在 Sentry 打开 {path}，新建一个 {type}。': 'En Sentry, abre {path} y crea una {type}.',
  'Webhook URL 填接入地址，打开 {action}，权限里 Issue & Event 选 {read}，保存。':
    'Pon la URL de ingesta en Webhook URL, activa {action}, elige {read} en el permiso Issue & Event y guarda.',
  '接入地址': 'URL de ingesta',
  '把集成页面上的 {secret} 填到这里，用来确认请求确实来自 Sentry。': 'Pega aquí el {secret} de la página de la integración. Sirve para confirmar que las solicitudes vienen de Sentry.',
  '在 {path} 里建一条告警规则，动作选「Send a notification via 你的集成名」。':
    'En {path}, crea una regla de alerta con la acción «Send a notification via <tu integración>».',
  '新问题首次出现或复发时就会推过来。服务名取 Sentry 项目的 slug，异常、堆栈（只保留业务代码帧）、环境和版本号会一起带上。':
    'Se envían los problemas nuevos y los que reaparecen. El nombre del servicio es el slug del proyecto de Sentry; se incluyen la excepción, el stack trace (solo frames de la aplicación), el entorno y la versión.',
  '用的是旧版自建 Sentry（WebHooks 插件）？': '¿Usas un Sentry propio más antiguo (plugin WebHooks)?',
  '项目 {path}，启用后在 Callback URLs 填接入地址。': 'En el proyecto, abre {path}, actívalo y pon la URL de ingesta en Callback URLs.',
  '告警规则的动作选「Send a notification via WebHooks」。这种方式不带签名，Client Secret 请留空。':
    'En la regla de alerta, elige la acción «Send a notification via WebHooks». Este método no lleva firma, así que deja vacío el Client Secret.',
  '{name}：在 alertmanager.yml 里加一个接收器，并在路由里把要修复的告警指向它。':
    '{name}: añade un receptor en alertmanager.yml y dirige a él las alertas que quieras corregir.',
  'Alertmanager 配置': 'Configuración de Alertmanager',
  '或者用 {grafana}：Alerting → Contact points → 新建，Integration 选 Webhook，URL 填接入地址。':
    'O con {grafana}: Alerting → Contact points → New, elige la integración Webhook y pon la URL de ingesta en URL.',
  'Grafana 告警': 'alertas de Grafana',
  '在 Optional settings 里把 Authorization Header 的 Scheme 设为 Bearer，Credentials 填 {token}。':
    'En Optional settings, configura Authorization Header con Scheme Bearer y {token} en Credentials.',
  '每条触发中的告警算一条报错，已恢复的忽略。服务名依次取标签 service、service_name、app、job、container、namespace； 错误信息取注解 summary，其次 description。日志告警（比如 Loki 规则）请把报错内容和堆栈写进 description 注解，AI 才有线索。':
    'Cada alerta activa cuenta como un error; las resueltas se ignoran. El nombre del servicio sale de la primera de estas etiquetas: service, service_name, app, job, container, namespace; el mensaje de error, de la anotación summary o, si no, de description. En las alertas de logs (como las reglas de Loki), pon el texto del error y el stack trace en la anotación description para que la IA tenga pistas.',
  '在 OpenTelemetry Collector 里加一个 {exporter} 导出器，把日志管道接过去。只收 JSON 编码。':
    'Añade un exportador {exporter} a tu OpenTelemetry Collector y conecta a él tu pipeline de logs. Solo se admite codificación JSON.',
  'Collector 配置': 'Configuración del Collector',
  '可选（contrib 版）：只把 ERROR 及以上发过来，省流量': 'Opcional (versión contrib): enviar solo ERROR y superiores para ahorrar tráfico',
  '重启 Collector。': 'Reinicia el Collector.',
  '服务名取资源属性 service.name；错误信息取 exception.type 和 exception.message，没有时用日志正文；堆栈取 exception.stacktrace。支持 gzip。':
    'El nombre del servicio sale del atributo de recurso service.name; el mensaje de error, de exception.type y exception.message o, si faltan, del cuerpo del log; el stack trace, de exception.stacktrace. Se admite gzip.',
  '让你的服务或日志管道把报错 POST 到接入地址。可以先用这条命令试一下（warning 级别，不会触发修复）：':
    'Haz que tus servicios o tu pipeline de logs envíen los errores por POST a la URL de ingesta. Pruébalo antes con este comando (nivel warning, no inicia ninguna corrección):',
  '测试命令@@request': 'Solicitud de prueba',
  '字段：service 服务名、message 错误信息、level 级别、stack 堆栈，其余字段原样保存给 AI 参考。可以一次 POST 一个数组（最多 100 条）。 字段名不一样时在「设置」里配字段映射，值支持 a.b 点路径，例如 {example}。':
    'Campos: service (nombre del servicio), message (mensaje de error), level (nivel) y stack (stack trace). Los demás se conservan tal cual para que la IA los consulte. Puedes enviar por POST un array de hasta 100 a la vez. Si tus campos se llaman de otra forma, configura el mapeo de campos en «Ajustes»; los valores admiten rutas con puntos a.b, p. ej. {example}.',
  '在 Sentry 的告警规则页面点「Send Test Notification」，或者让项目抛一个新异常。':
    'En la página de la regla de alerta de Sentry, haz clic en «Send Test Notification» o provoca una excepción nueva en el proyecto.',
  'Grafana：在 Contact point 页面点「Test」。Alertmanager：用 amtool 发一条测试告警：':
    'Grafana: haz clic en «Test» en la página del Contact point. Alertmanager: envía una alerta de prueba con amtool:',
  'healloop 接入测试': 'Prueba de conexión de healloop',
  '让接了 Collector 的服务打一条 ERROR 级别的日志。Collector 会攒一批再发，通常要等几秒。':
    'Haz que un servicio conectado al Collector registre un log de nivel ERROR. El Collector envía por lotes, así que suele tardar unos segundos.',
  '在终端里运行这条命令。它是 warning 级别，会建一个事件但不会触发修复，看完可以删掉。':
    'Ejecuta este comando en una terminal. Es de nivel warning: crea un incidente, pero no inicia ninguna corrección. Después puedes eliminarlo.',

  // 详情页
  '不校验': 'Sin verificación',
  '校验 Bearer 令牌': 'Verifica el token Bearer',
  '校验 Sentry 签名': 'Verifica la firma de Sentry',
  '校验 HMAC 签名': 'Verifica la firma HMAC',
  '已保存 Client Secret': 'Client Secret guardado',
  '已清除': 'Borrado',
  '已填写': 'Guardado',
  '修改': 'Cambiar',
  '粘贴 Client Secret': 'Pega el Client Secret',
  '还没收到报错。接入说明在「接入说明」里。': 'Todavía no han llegado errores. En «Instrucciones» se explica cómo conectar.',
  '只列最近 20 条。完整记录在每个事件的「报错」里。': 'Solo se muestran los 20 más recientes. Cada incidente conserva el registro completo de sus errores.',
  '名称不能为空': 'El nombre es obligatorio',
  '字段映射要是一个对象，例如 {"service": "app"}': 'El mapeo de campos debe ser un objeto, p. ej. {"service": "app"}',
  '按日志里的服务名匹配仓库绑定的服务。': 'Compara el nombre del servicio de cada log con los servicios vinculados a tus repositorios.',
  '值支持 a.b 点路径，例如 {"message": "msg", "service": "app.name"}。留空用默认字段。':
    'Los valores admiten rutas con puntos a.b, p. ej. {"message": "msg", "service": "app.name"}. Déjalo vacío para usar los campos predeterminados.',
  '启用这个日志源': 'Activar esta fuente de logs',
  '启用：接收报错': 'Activada: recibe errores',
  '已停用：打到接入地址的请求都会被拒绝': 'Desactivada: se rechazan las solicitudes a la URL de ingesta',
  '更换接入地址': 'Cambiar URL de ingesta',
  '地址泄露时用。旧地址立刻失效，要到发送方改成新地址。': 'Úsalo si la URL se filtra. La anterior deja de funcionar al instante, así que actualiza el emisor.',
  '更换地址': 'Cambiar URL',
  '删除日志源': 'Eliminar fuente de logs',
  '之后打到这个地址的请求都会被拒绝。已经收到的报错和事件会保留。': 'A partir de entonces se rechazarán las solicitudes a esta URL. Los errores e incidentes ya recibidos se conservan.',
  '已更换接入地址。记得到发送方改成新地址': 'URL de ingesta cambiada. Recuerda actualizar el emisor',
  '日志源已删除': 'Fuente de logs eliminada',
  '找不到这个日志源': 'No se encuentra esta fuente de logs',
  '日志源加载失败': 'No se pudo cargar la fuente de logs',
  '它可能已经被删除了。': 'Es posible que se haya eliminado.',
  '回到日志源列表': 'Volver a fuentes de logs',
  '停用': 'Desactivar',
  '启用@@action': 'Activar',
  '地址里带着这个日志源专属的密钥，别贴到公开的地方。泄露了可以在「设置」里更换。':
    'La URL contiene la clave secreta de esta fuente de logs, así que no la publiques. Si se filtra, cámbiala en «Ajustes».',
  '把报错发过来': 'Envía los errores aquí',
  '在 {name} 那边配置': 'Configurar {name}',
  '发送方': 'el emisor',
  '最近收到@@tab': 'Recientes',
  '接入说明': 'Instrucciones',
  '想马上验证？': '¿Quieres comprobarlo ya?',
  '完成接入': 'Terminar conexión',
  '24 小时': '24 horas',
  '条': (v) => plural(v.count, 'error', 'errores'),
  '最近收到': 'Última recepción',
  '创建于 {time}': 'Creada {time}',
  '先跳过，稍后再验证': 'Omitir y verificar más tarde',
  '更换接入地址？': '¿Cambiar la URL de ingesta?',
  '旧地址会立刻失效，发送方要改成新地址才能继续推送报错。': 'La URL anterior dejará de funcionar al instante. Los emisores deben usar la nueva para seguir enviando errores.',
  '更换': 'Cambiar',
  '删除日志源 {name}？': '¿Eliminar la fuente de logs {name}?',

  // GitHub Issues
  '用户提的 Issue 进来修复。可以只认打了标签的、先经人工审批，处理结果会写回 Issue。':
    'Corrige los issues que abren los usuarios. Puedes aceptar solo los que tengan una etiqueta y exigir aprobación previa; el resultado se escribe en el propio issue.',
  'GitHub 那边的 Secret 填同一个值，用来确认请求来自 GitHub。下一步的说明里会再给出。':
    'Pon el mismo valor en el Secret de GitHub para confirmar que las solicitudes vienen de GitHub. El siguiente paso lo vuelve a mostrar.',
  'GitHub Webhook 页面的 Secret 要和这里一致。 改了之后，发送方也要一起改。':
    'El Secret de la página del webhook en GitHub debe coincidir con este. Si lo cambias, cámbialo también en GitHub.',
  '在 GitHub 仓库打开 {path}。要接多个仓库时，可以在组织的 Settings 里加一个组织级 Webhook。':
    'En el repositorio de GitHub, abre {path}. Para conectar varios repositorios, puedes añadir un webhook de organización en los Settings de la organización.',
  'Payload URL 填接入地址，Content type 选 {json}（form 也能收）。': 'Pon la URL de ingesta en Payload URL y elige {json} en Content type (form también sirve).',
  'Secret 填这个值：': 'Pon este valor en Secret:',
  'Secret 留空（这里没设，GitHub 那边也要留空）。': 'Deja Secret vacío (aquí no está definido, así que en GitHub también debe quedar vacío).',
  '事件选 {choice}，只勾 {issues}，保存。': 'En los eventos, elige {choice}, marca solo {issues} y guarda.',
  '确认 healloop 能用 GitHub 令牌评论和关闭 Issue。': 'Comprueba que el token de GitHub de healloop pueda comentar y cerrar issues.',
  '令牌取仓库里填的访问令牌，没填就用设置页的全局 GitHub Token。Fine-grained 令牌要额外勾上 {perm}；classic 令牌有 repo 权限就行。':
    'healloop usa el token de acceso del repositorio o, si no hay, el token global de GitHub de Ajustes. Un token fine-grained necesita además {perm}; a uno classic le basta el permiso repo.',
  '一个 Issue 对应一个事件。healloop 只在 Issue 下留一条状态评论，有进展时原地更新：开了 PR 会附上链接（PR 里写了 Closes，合并后 GitHub 自动关闭 Issue），直接推到主分支时直接关闭；跳过或转人工只评论说明原因，不关 Issue。还在待审批时 Issue 被关掉，事件会自动跳过。':
    'Cada issue se convierte en un incidente. healloop deja un solo comentario de estado en el issue y lo actualiza a medida que avanza: enlaza el PR cuando se abre (el PR incluye Closes, así que GitHub cierra el issue al fusionarlo) y cierra el issue directamente si sube a la rama principal. Si se omite o se escala, solo explica el motivo en el comentario y deja el issue abierto. Si el issue se cierra mientras está por aprobar, el incidente se omite.',
  '保存 Webhook 后 GitHub 会先发一个 ping，这里会显示「连通正常」。再新建一个 Issue（设了触发标签就打上它）试试；也可以在 Webhook 页面的 Recent Deliveries 里点 Redeliver 重发。':
    'Al guardar el webhook, GitHub envía un ping y aquí se muestra que la conexión funciona. Después, crea un issue de prueba (con la etiqueta de activación, si la definiste) o usa Redeliver en Recent Deliveries, en la página del webhook.',
  '校验 GitHub 签名': 'Verifica la firma de GitHub',
  'Issue 交给哪个仓库': 'Enviar los issues a',
  '按 Issue 所在仓库匹配': 'Asignar por repositorio del issue',
  '这个日志源的 Issue 都进这个仓库。': 'Todos los issues de esta fuente de logs van a este repositorio.',
  '按 Issue 所在仓库的地址，去对 healloop 里地址相同的仓库。': 'Compara el repositorio de cada issue con los repositorios de healloop que tienen la misma URL.',
  '哪些 Issue 交给 AI': 'Qué issues van a la IA',
  '触发标签': 'Etiqueta de activación',
  '只处理打了这个标签的 Issue。打标签要有仓库的 triage 权限，相当于维护者先点了头。别在 Issue 模板里自动加这个标签，否则谁都能触发。':
    'Solo se atienden los issues con esta etiqueta. Para añadirla hace falta permiso triage en el repositorio, así que equivale al visto bueno de un mantenedor. No la añadas automáticamente en una plantilla de issue, o cualquiera podrá activarla.',
  '留空：所有新建的 Issue 都会进来。': 'Vacío: entran todos los issues nuevos.',
  '留空则处理所有新 Issue': 'Vacío: todos los issues nuevos',
  '先经人工审批': 'Exigir aprobación',
  'Issue 进来后先停在「待审批」，你在 healloop 或群消息里批准后才分诊和修复；不批准就跳过。':
    'Los issues nuevos quedan en «Por aprobar» hasta que los apruebas en healloop o desde el chat; solo entonces pasan por triaje y se corrigen. Omite los que no quieras.',
  'Issue 进来就直接分诊和修复。': 'Los issues nuevos pasan directamente a triaje y corrección.',
  '没有触发标签、也不审批时，任何人提的 Issue 都会直接交给 AI 改代码。公开仓库不建议这样设置。':
    'Sin etiqueta de activación ni aprobación, cualquier issue que abra cualquiera va directo a la IA para cambiar código. No se recomienda en repositorios públicos.',
  '哪些类型进入修复流程': 'Tipos de issue que se atienden',
  '缺陷': 'Bug',
  '现有功能出错，按报错修复': 'Algo no funciona; se corrige como un error',
  '功能需求': 'Solicitud de función',
  '新功能或改进，按需求实现，总是开 PR': 'Función nueva o mejora; se desarrolla como un requisito, siempre con PR',
  '其他': 'Otros',
  '文档、重构等，按需求实现，总是开 PR': 'Documentación, refactorización, etc.; se desarrolla como un requisito, siempre con PR',
  '类型先看 Issue 类型和标签（bug、enhancement、documentation 等），看不出来时由分诊的 AI 判断。其他类型的 Issue 不建事件，或在分诊时跳过并留言说明。':
    'El tipo se toma del tipo y las etiquetas del issue (bug, enhancement, documentation, etc.); si no queda claro, lo decide la IA de triaje. Los issues de otros tipos no crean incidentes, o se omiten en el triaje con un comentario que lo explica.',
  '一个都没选时，所有 Issue 都会被跳过。': 'Si no eliges ninguno, se omiten todos los issues.',
  '正在等 GitHub 发来请求…': 'Esperando una solicitud de GitHub…',
  '按接入步骤配置好之后，GitHub 发来的请求会显示在这里，不用刷新。': 'Sigue los pasos de conexión. Las solicitudes de GitHub aparecerán aquí en cuanto lleguen, sin recargar.',
  '收到了 GitHub 的请求，没有建事件': 'Llegó una solicitud de GitHub, pero no se creó ningún incidente',
  '连通没问题，等符合条件的 Issue 来就行': 'La conexión funciona. Ahora espera a que llegue un issue que cumpla las condiciones',
  '连通了，24 小时内收到 {n} 个 Issue': (v) => plural(v.n, 'Conectada. 1 issue en las últimas 24 horas', 'Conectada. {n} issues en las últimas 24 horas'),
  '连通了，收到 Issue': 'Conectada. Están llegando issues',

  // 工单 / 自定义事件
  '工单 / 自定义事件': 'Tickets / eventos personalizados',
  '工单@@source': 'Tickets',
  '业务系统把工单这类要处理的事项发过来，AI 处理完从你配的按钮里点一个，带上说明回调通知对方。':
    'Un sistema de negocio envía tickets u otras tareas. Al terminar, la IA pulsa uno de los botones que configuraste y avisa con un callback que incluye una explicación.',
  '签名密钥': 'Secreto de firma',
  '两边用同一个：发工单的请求要带 X-Signature 签名，healloop 回调时也用它签名。下一步的说明里会再给出。':
    'Ambos lados usan el mismo: las solicitudes que envían tickets llevan la firma X-Signature y healloop también firma con él sus callbacks. El siguiente paso lo vuelve a mostrar.',
  '两边用同一个：发工单的请求要带 X-Signature 签名，healloop 回调时也用它签名。改了之后，对方也要一起改。':
    'Ambos lados usan el mismo: las solicitudes que envían tickets llevan la firma X-Signature y healloop también firma con él sus callbacks. Si lo cambias, cámbialo también en el otro lado.',
  '工单交给哪个仓库': 'Enviar los tickets a',
  '这个日志源的工单都进这个仓库，不看服务名。': 'Todos los tickets de esta fuente de logs van a este repositorio, sea cual sea el nombre del servicio.',
  '按工单里的 service 匹配仓库绑定的服务；没带或对不上的转给你处理。': 'Compara el service de cada ticket con los servicios vinculados a tus repositorios. Los que no coincidan te llegan a ti.',
  '回调地址': 'URL de callback',
  '点了按钮后，healloop 把结果 POST 到这里。只认这里填的，工单里带来的地址不会用。': 'Cuando se pulsa un botón, healloop envía el resultado aquí por POST. Solo se usa esta URL, nunca una que venga en el ticket.',
  '点了按钮后，healloop 把结果 POST 到这里。可以先不填，填之前点了也发不出去。': 'Cuando se pulsa un botón, healloop envía el resultado aquí por POST. Puedes añadirla después, pero hasta entonces no se podrá enviar nada.',
  '改代码前先经人工审批': 'Exigir aprobación antes de cambiar código',
  'AI 判断要改代码时先停下来，你看过它分析的根因、批准后才动手。不用改代码的工单不用审批。':
    'Si la IA quiere cambiar código, se detiene hasta que leas su análisis de la causa raíz y lo apruebes. Los tickets que no requieren cambios de código no necesitan aprobación.',
  'AI 判断要改代码就直接开始修。': 'Si la IA quiere cambiar código, empieza directamente.',
  '工单内容是外部用户写的。不审批时，能提工单的人就能让 AI 改代码。': 'Los tickets los escriben usuarios externos. Sin aprobación, cualquiera que pueda crear un ticket puede hacer que la IA cambie código.',
  '给 AI 的按钮': 'Botones para la IA',
  '工单处理到头时，AI 从这里选一个，连同一段说明回调给对方；都不合适就转给你选。标识就是回调里的 action，对方按它改工单状态。':
    'Al terminar un ticket, la IA elige uno de estos y envía un callback con una explicación. Si ninguno encaja, eliges tú. El ID es el campo action del callback, con el que el otro lado actualiza el ticket.',
  '按钮名': 'Nombre',
  '标识': 'ID',
  '比如：已修复': 'Por ejemplo: Corregido',
  '删除按钮 {name}': 'Eliminar botón {name}',
  '给 AI 的说明': 'Instrucciones para la IA',
  '什么情况选它，说明里要写什么': 'Cuándo elegirlo y qué debe decir la explicación',
  '改动合并后才能点': 'Solo tras fusionar el cambio',
  '没合并时 AI 点了也会被拦下。': 'Si la IA lo pulsa antes, se bloquea.',
  '要人确认': 'Requiere confirmación',
  'AI 选好、写好说明，你确认后才回调。': 'La IA elige y escribe la explicación; se envía cuando confirmas.',
  '添加按钮': 'Añadir botón',
  '已修好，待发布': 'Corregido, sin publicar',
  '不是 Bug': 'No es un bug',
  '退回补充': 'Falta información',
  '问题已经通过改代码解决时选。说明修了什么、对用户有什么影响': 'Elígelo cuando un cambio de código resolvió el problema. Di qué se corrigió y cómo afecta al usuario',
  '工单说的问题确实存在过，但最新代码里已经修好、只差发布时选。要能指出是哪段代码修好的；功能本来就是这样设计的不算':
    'Elígelo cuando el problema del ticket era real, pero el código más reciente ya lo corrige y solo falta publicarlo. Debes poder señalar el código que lo corrige; no cuenta si la función se diseñó así',
  '功能符合预期、不用改代码时选。说明原因，并告诉用户正确的用法': 'Elígelo cuando la función se comporta como se espera y no hace falta cambiar código. Explica el motivo e indica al usuario cómo usarla',
  '信息不足、没法判断时选。列出还需要用户补充什么': 'Elígelo cuando no hay información suficiente para decidir. Enumera lo que el usuario aún debe aportar',
  '还没填回调地址，点了按钮也通知不到对方。': 'Todavía no hay URL de callback, así que pulsar un botón no avisará al otro lado.',
  '去填写': 'Configurar',
  '「{name}」要等改动合并才能点，但还没配合并 Webhook，PR 合并了 healloop 不会知道。到「{link}」配置。':
    '«{name}» espera a que se fusione el cambio, pero falta configurar el webhook de fusión, así que healloop no sabrá cuándo se fusiona un PR. Configúralo en {link}.',
  '回调和按钮': 'Callback y botones',
  '启用：接收工单': 'Activada: recibe tickets',
  '对接业务系统': 'Conectar el sistema de negocio',
  '张': (v) => plural(v.count, 'ticket', 'tickets'),
  '{n} 张 / 24 小时': (v) => plural(v.count ?? v.n, '{n} ticket / 24 h', '{n} tickets / 24 h'),
  '还没收到工单。怎么对接在「接入说明」里。': 'Todavía no han llegado tickets. En «Instrucciones» se explica cómo conectar.',
  '没带服务名': 'sin nombre de servicio',
  '有新工单、或者用户补充了内容时，业务系统把它 POST 到接入地址。': 'Cuando se cree un ticket o el usuario añada algo, el sistema de negocio debe enviarlo por POST a la URL de ingesta.',
  '工单示例': 'Ticket de ejemplo',
  '结算页报错': 'La página de pago muestra un error',
  '用户的原话，写得越具体越好': 'Lo que escribió el usuario; cuanto más concreto, mejor',
  '{id} 必填，title 和 content 至少有一个。同一个 id 再发来、内容变了，就重新处理。{actions} 可选，填按钮标识的数组，限定这张工单能点哪些。其他字段原样给 AI 参考。可以一次 POST 一个数组（最多 100 张）。':
    '{id} es obligatorio, y también al menos uno de title y content. Si vuelve a llegar el mismo id con otro contenido, se atiende de nuevo. {actions} es opcional: un array de ID de botones que limita los que puede usar este ticket. Los demás campos se pasan a la IA tal cual. Puedes enviar por POST un array de hasta 100 a la vez.',
  '请求头要带 {header}，密钥是：': 'Las solicitudes deben enviar {header}. El secreto es:',
  '请求体': 'cuerpo',
  '准备一个接口接收回调，把它的地址填到「设置」的回调地址。点了按钮后会收到：': 'Prepara un endpoint que reciba los callbacks y pon su dirección como URL de callback en «Ajustes». Al pulsar un botón, recibirá:',
  '回调示例': 'Callback de ejemplo',
  '没用优惠券的订单结算时会报错，已经修好，发布后生效。': 'El pago fallaba en los pedidos sin cupón. Ya está corregido y surtirá efecto con la próxima versión.',
  '回调带同样算法的 X-Signature，先验签再处理。': 'Los callbacks llevan una X-Signature calculada igual; compruébala antes de procesarlos.',
  '10 秒内返回 2xx 就算收到。连不上、超时或返回 5xx 会自动重试，前后约两小时；其他 4xx 不重试，直接通知你。同一次回调可能收到不止一次，用 {id} 去重。':
    'Devuelve un 2xx en menos de 10 segundos para confirmar la recepción. Si no hay conexión, se agota el tiempo o devuelves un 5xx, healloop reintenta durante unas dos horas; con otros 4xx no reintenta y te avisa. El mismo callback puede llegar más de una vez: usa {id} para descartar repetidos.',
  '按 {action} 改工单状态，{text} 是写给提单人的说明。': 'Actualiza el ticket según {action}; {text} es la explicación para quien lo creó.',
  '改动合并不等于已经上线。「已修复」建议先对应到「已修复，待发布」这样的状态。': 'Fusionado no significa publicado. Conviene asignar primero «Corregido» a un estado como «Corregido, pendiente de publicar».',
  // 会放进命令行的单引号里，译文不能带单引号
  '这是一张测试工单，不用处理': 'Este es un ticket de prueba. No hay que hacer nada.',
  '在终端里运行这条命令发一张测试工单。这个日志源绑定了仓库，AI 会真的分诊，花一点费用，处理完可能会直接回调。':
    'Ejecuta este comando en una terminal para enviar un ticket de prueba. Esta fuente de logs está vinculada a un repositorio, así que la IA hará el triaje de verdad, con un pequeño gasto, y puede que envíe un callback al terminar.',
  '在终端里运行这条命令发一张测试工单。它对不上任何仓库，会停在「待人工」，不花钱；到事件页点一个按钮，就能验证回调。':
    'Ejecuta este comando en una terminal para enviar un ticket de prueba. No coincide con ningún repositorio, así que se queda en «Escalado» y no genera gasto. Pulsa un botón en la página del incidente para comprobar el callback.',
  '收到了请求，没有新内容要处理': 'Llegó una solicitud, pero sin nada nuevo que atender',
  '连通没问题，等新的工单来就行': 'La conexión funciona. Ahora espera a que llegue un ticket nuevo',
  '连通了，24 小时内收到 {n} 张工单': (v) => plural(v.n, 'Conectada. 1 ticket en las últimas 24 horas', 'Conectada. {n} tickets en las últimas 24 horas'),
  '连通了，收到工单': 'Conectada. Están llegando tickets',
  '正在等第一张工单…': 'Esperando el primer ticket…',
  '按接入步骤对接好之后，工单一发来就会显示在这里，不用刷新。': 'Sigue los pasos de conexión. En cuanto llegue un ticket aparecerá aquí, sin recargar.',
} satisfies Messages
