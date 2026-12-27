import type { Messages } from '../en'

// 和 ../en/about.ts 一一对应
export default {
  // 关于页
  '关于 healloop': 'Acerca de healloop',
  '你睡觉，它修 Bug。': 'Tú duermes. healloop corrige el error.',
  'healloop 是开源、自托管的自动修复 Agent。线上一报错，它先写测试复现，再动手修复，再派另一个 AI 专门攻击这次修复，最后开一张附上证据的 PR。':
    'healloop es un agente de corrección automática de código abierto y autoalojado. Cuando algo falla en producción, reproduce el error con una prueba, escribe la corrección, pide a otra IA que la ataque y abre un PR con las evidencias.',
  '打开官网': 'Abrir el sitio web',
  '看文档': 'Leer la documentación',
  '一个报错，从头到尾': 'Un error, de principio a fin',
  '一次真实运行的记录：healloop 用 OpenCode 和 DeepSeek Flash 处理一个小演示项目，全程 5 分 02 秒。':
    'Registro de una ejecución real: healloop trabajando en un pequeño proyecto de demostración con OpenCode y DeepSeek Flash. En total, 5 minutos y 2 segundos.',
  '接住@@about': 'Recepción',
  '结算接口连着崩了六次。healloop 把它们算成一个事件，不会响六次告警。':
    'El proceso de pago falla seis veces seguidas. healloop las agrupa en una sola incidencia, así que nadie recibe seis alertas.',
  '分诊@@about': 'Triaje',
  '它读代码，判断这是代码缺陷，要修。同一批里的数据库连接超时改代码没用，直接跳过。':
    'Lee el código y decide que es un defecto que hay que corregir. Omite un tiempo de espera de la base de datos recibido a la vez, porque cambiar el código no lo resolvería.',
  '复现@@about': 'Reproducción',
  '把旧代码换回来跑新写的测试，必须和线上以同样的方式失败；换回修好的代码，必须通过。':
    'Vuelve al código anterior y ejecuta la prueba nueva: debe fallar igual que en producción. Con el código corregido debe pasar.',
  '攻击@@about': 'Ataque',
  '另一个没参与修复的 AI 写测试来攻破它，还真找到了：订单里没有商品时，照样会崩。':
    'Otra IA que no participó en la corrección escribe pruebas para romperla. Y lo consigue: un pedido sin artículos sigue fallando.',
  '补修@@about': 'Ajuste',
  '修复被退回去补好，再把检查全部跑一遍。攻击用的测试一起提交，以后就是回归测试。':
    'La corrección se devuelve, se ajusta y vuelve a pasar todas las comprobaciones. Las pruebas del ataque se confirman con ella y quedan como pruebas de regresión.',
  '交付@@about': 'Entrega',
  '只读审查通过，分支推送出去。配好访问令牌，healloop 会直接开 PR。':
    'Una revisión de solo lectura da el visto bueno y se sube la rama. Con un token de acceso, healloop abre el PR directamente.',
  'AI 说修好了，不算数': 'Que la IA diga que está corregido no basta',
  '每次修复都要过四道关。没过，就带着原因退回去重修。重修后还有疑点，PR 上会明明白白写出来。':
    'Cada corrección pasa por cuatro controles. Si no supera uno, se devuelve con el motivo. Si después quedan dudas, el PR lo dice claramente.',
  '做不到：': 'Si no se cumple: ',
  '验证@@about': 'Verificación',
  '你仓库自己的构建、Lint、测试命令全部通过。': 'Los comandos de compilación, lint y pruebas de tu repositorio pasan.',
  '把输出交回编码引擎返修，最多 3 轮。还是不过就停下，不提交任何代码。':
    'La salida vuelve al motor de código, hasta 3 rondas. Si sigue fallando, healloop se detiene y no confirma nada.',
  '复现核实@@about': 'Comprobación de la reproducción',
  '新写的测试在旧代码上失败，异常类型、错误信息、出错文件都和线上一致；在修好的代码上通过。':
    'La prueba nueva falla en el código anterior con la misma excepción, el mismo mensaje y el mismo archivo que en producción, y pasa en el código corregido.',
  '让 AI 修正一次。还不行，PR 会写明「未复现」和原因。': 'La IA tiene un intento para corregirla. Si no basta, el PR indica «no reproducido» y el motivo.',
  '对抗测试@@about': 'Pruebas adversariales',
  '另一个没参与修复的 AI 写新测试，攻不破这次修复。': 'Otra IA que no participó en la corrección no consigue romperla con pruebas nuevas.',
  '攻破了就补修。双方仍有分歧，这些测试会在 PR 里列为「有争议」。': 'La corrección se ajusta. Si sigue habiendo desacuerdo, esas pruebas aparecen en el PR como discutidas.',
  '独立审查@@about': 'Revisión independiente',
  '全新的只读会话确认：根因真的修掉了，其他调用方不受影响。':
    'Una sesión nueva de solo lectura confirma que la causa raíz ha desaparecido y que el resto del código que la usa sigue funcionando.',
  '返工一次。仍不通过，PR 标题直接写「审查未通过」。': 'Se rehace una vez. Si vuelve a fallar, el título del PR dice «revisión no superada».',
  '复现核实和对抗测试需要仓库配好测试命令。没有的话，PR 会写明改动未经测试。':
    'La comprobación de la reproducción y las pruebas adversariales necesitan un comando de pruebas en el repositorio. Sin él, el PR indica que el cambio no se ha probado.',
  '不止修 Bug': 'Más que corregir errores',
  '这些功能都在控制台里，点进去就能用。': 'Todo esto está en la consola, listo para usar.',
  '越用越懂你的仓库': 'Aprende de tu repositorio',
  '你在 AI 的 PR 上改过的地方，合并时会总结成这个仓库的规范。你确认后，以后的修复都照着来。':
    'Lo que cambias en los PR de la IA se resume en convenciones del repositorio al fusionar. Cuando las confirmas, las siguientes correcciones las siguen.',
  '在群里就能批': 'Aprueba desde el chat',
  '直接在消息里确认修复、回答 AI 的提问。飞书、钉钉、Slack 是按钮，企业微信和 Discord 是链接。':
    'Confirma correcciones y responde a las preguntas de la IA en el propio mensaje. Feishu, DingTalk y Slack muestran botones; WeCom y Discord, enlaces.',
  '提需求也行': 'También acepta requisitos',
  '新建一个需求，走同一条流水线，最后总是开 PR，不会直推主分支。':
    'Crea un requisito y pasará por el mismo pipeline. Siempre termina en un PR, nunca en un push directo a la rama principal.',
  '用对话查事件、改设置。会改动东西的操作，默认先问过你再执行。':
    'Consulta incidencias o cambia ajustes conversando. Por defecto, todo lo que modifica algo te pide confirmación antes.',

  // 匿名使用统计
  '匿名使用统计': 'Estadísticas de uso anónimas',
  '匿名使用统计默认开启': 'Las estadísticas de uso anónimas están activadas por defecto',
  '每天最多发一次，只有版本、系统、安装方式、自检结果和用量区间，不含代码、日志、报错内容和仓库信息。从你第一次看到这条提示算起，满 24 小时才会开始发，在那之前关掉就什么都不会发。以后可以在「设置 → 版本」里改。':
    'Se envían como máximo una vez al día: versión, sistema operativo, método de instalación, resultado de la autoprueba y rangos de uso. Nunca código, registros, contenido de errores ni datos del repositorio. No se envía nada hasta 24 horas después de que veas este aviso por primera vez; si las desactivas antes, no se enviará nada. Puedes cambiarlo más adelante en Ajustes → Versión.',
  '知道了': 'Entendido',
  '关闭统计': 'Desactivar',
  '看看会发什么': 'Ver qué se enviaría',
  'id 随机生成，和你的机器、账号无关，关闭后删除。统计不保存 IP，托管商 Cloudflare 会短期保留请求记录，见{link}。':
    'El id es aleatorio, no está vinculado a tu equipo ni a tu cuenta y se borra al desactivar las estadísticas. Las estadísticas no guardan direcciones IP. Nuestro proveedor de alojamiento, Cloudflare, conserva los registros de solicitudes durante un tiempo breve; consulta {link}.',
  '隐私说明': 'Privacidad',
  '每天最多发一次到 healloop.dev，帮我们了解有多少人在用、用的是哪些版本。不含代码、日志、报错内容和仓库信息。':
    'Se envían a healloop.dev como máximo una vez al día para saber cuántas personas usan healloop y qué versiones. Nunca incluyen código, registros, contenido de errores ni datos del repositorio.',
  '环境变量 {name} 已设置，统计保持关闭。': 'La variable de entorno {name} está definida, así que las estadísticas siguen desactivadas.',
  '已开启匿名统计': 'Estadísticas anónimas activadas',
  '匿名统计已关闭': 'Estadísticas anónimas desactivadas',
} satisfies Messages
