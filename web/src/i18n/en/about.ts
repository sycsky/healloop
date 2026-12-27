import type { Entry } from './index'

// 关于页、匿名使用统计
export default {
  // 关于页
  '关于 healloop': 'About healloop',
  '你睡觉，它修 Bug。': 'You sleep. It fixes the bug.',
  'healloop 是开源、自托管的自动修复 Agent。线上一报错，它先写测试复现，再动手修复，再派另一个 AI 专门攻击这次修复，最后开一张附上证据的 PR。':
    'healloop is an open-source, self-hosted agent for production errors. It reproduces each one with a test, writes the fix, sends a second AI to attack that fix, and opens a pull request with the evidence attached.',
  '打开官网': 'Open website',
  '看文档': 'Read the docs',
  '一个报错，从头到尾': 'One error, start to finish',
  '一次真实运行的记录：healloop 用 OpenCode 和 DeepSeek Flash 处理一个小演示项目，全程 5 分 02 秒。':
    'Recorded from a real run: healloop working on a small demo project, with OpenCode and DeepSeek Flash. Start to finish, 5 minutes 2 seconds.',
  '接住@@about': 'Caught',
  '结算接口连着崩了六次。healloop 把它们算成一个事件，不会响六次告警。': 'A checkout crashes six times. healloop files it as one incident, so nobody gets six alerts.',
  '分诊@@about': 'Triaged',
  '它读代码，判断这是代码缺陷，要修。同一批里的数据库连接超时改代码没用，直接跳过。':
    'It reads the code and decides this one is a bug to fix. A database timeout in the same batch is skipped, because no code change would help.',
  '复现@@about': 'Reproduced',
  '把旧代码换回来跑新写的测试，必须和线上以同样的方式失败；换回修好的代码，必须通过。':
    'healloop puts the old code back and runs the new test: it has to fail the way production did. On the fixed code it has to pass.',
  '攻击@@about': 'Attacked',
  '另一个没参与修复的 AI 写测试来攻破它，还真找到了：订单里没有商品时，照样会崩。':
    'A second AI that took no part in the fix writes tests to break it. It finds a way: an order without items still crashes.',
  '补修@@about': 'Patched',
  '修复被退回去补好，再把检查全部跑一遍。攻击用的测试一起提交，以后就是回归测试。':
    'The fix goes back, gets patched, and passes every check again. The attacker’s tests are committed with it and stay as regression tests.',
  '交付@@about': 'Handed over',
  '只读审查通过，分支推送出去。配好访问令牌，healloop 会直接开 PR。':
    'A read-only review passes and the branch is pushed. With an access token, healloop opens the pull request.',
  'AI 说修好了，不算数': 'The AI saying it’s fixed doesn’t count',
  '每次修复都要过四道关。没过，就带着原因退回去重修。重修后还有疑点，PR 上会明明白白写出来。':
    'Every fix goes through four gates. When one fails, the fix goes back with the reason. If doubt remains after that, the pull request says so in plain words.',
  '做不到：': 'If it doesn’t: ',
  '验证@@about': 'Checks',
  '你仓库自己的构建、Lint、测试命令全部通过。': 'Your repository’s own build, lint and test commands pass.',
  '把输出交回编码引擎返修，最多 3 轮。还是不过就停下，不提交任何代码。':
    'The output goes back to the coding engine, up to 3 rounds. If they still fail, healloop stops and commits nothing.',
  '复现核实@@about': 'Reproduction',
  '新写的测试在旧代码上失败，异常类型、错误信息、出错文件都和线上一致；在修好的代码上通过。':
    'The new test fails on the old code with the same exception, message and file as production, and passes on the fixed code.',
  '让 AI 修正一次。还不行，PR 会写明「未复现」和原因。': 'The AI gets one correction. After that the pull request says “not reproduced”, and why.',
  '对抗测试@@about': 'Adversarial tests',
  '另一个没参与修复的 AI 写新测试，攻不破这次修复。': 'A fresh AI that had no part in the fix can’t break it with new tests.',
  '攻破了就补修。双方仍有分歧，这些测试会在 PR 里列为「有争议」。': 'The fix is patched. If the two still disagree, the tests are listed in the pull request as disputed.',
  '独立审查@@about': 'Independent review',
  '全新的只读会话确认：根因真的修掉了，其他调用方不受影响。': 'A new read-only session agrees that the root cause is gone and other callers still work.',
  '返工一次。仍不通过，PR 标题直接写「审查未通过」。': 'One rework. If it fails again, the pull request title says “review failed”.',
  '复现核实和对抗测试需要仓库配好测试命令。没有的话，PR 会写明改动未经测试。':
    'The reproduction and adversarial gates need a test command on your repository. Without one, the pull request says the change is untested.',
  '不止修 Bug': 'More than bug fixes',
  '这些功能都在控制台里，点进去就能用。': 'All of these are in the console, ready to use.',
  '越用越懂你的仓库': 'It learns your repository',
  '你在 AI 的 PR 上改过的地方，合并时会总结成这个仓库的规范。你确认后，以后的修复都照着来。':
    'What you change on the AI’s pull requests is summarized into conventions when you merge. Once you confirm them, later fixes follow them.',
  '在群里就能批': 'Approve from chat',
  '直接在消息里确认修复、回答 AI 的提问。飞书、钉钉、Slack 是按钮，企业微信和 Discord 是链接。':
    'Confirm fixes and answer the AI’s questions right in the message. Feishu, DingTalk and Slack get buttons; WeCom and Discord get links.',
  '提需求也行': 'Requirements work too',
  '新建一个需求，走同一条流水线，最后总是开 PR，不会直推主分支。':
    'Create a requirement and it goes through the same pipeline. It always ends in a pull request, never a direct push to the default branch.',
  '用对话查事件、改设置。会改动东西的操作，默认先问过你再执行。': 'Ask about incidents or change settings in a chat. Anything that changes something asks you first by default.',

  // 匿名使用统计
  '匿名使用统计': 'Anonymous usage statistics',
  '匿名使用统计默认开启': 'Anonymous usage statistics are on by default',
  '每天最多发一次，只有版本、系统、安装方式、自检结果和用量区间，不含代码、日志、报错内容和仓库信息。从你第一次看到这条提示算起，满 24 小时才会开始发，在那之前关掉就什么都不会发。以后可以在「设置 → 版本」里改。':
    'Sent at most once a day: version, operating system, install method, self-test result and usage ranges. Never code, logs, error contents or repository details. Nothing goes out until 24 hours after you first see this notice; turn it off before then and nothing is ever sent. You can change this later in Settings → Version.',
  '知道了': 'Got it',
  '关闭统计': 'Turn off',
  '看看会发什么': 'See what would be sent',
  'id 随机生成，和你的机器、账号无关，关闭后删除。统计不保存 IP，托管商 Cloudflare 会短期保留请求记录，见{link}。':
    'The id is random, isn’t tied to your machine or account, and is deleted when you turn this off. The statistics don’t store IP addresses. Our host, Cloudflare, keeps request records for a short time; see {link}.',
  '隐私说明': 'Privacy',
  '每天最多发一次到 healloop.dev，帮我们了解有多少人在用、用的是哪些版本。不含代码、日志、报错内容和仓库信息。':
    'Sent to healloop.dev at most once a day, to show us how many people use healloop and which versions they run. Never includes code, logs, error contents or repository details.',
  '环境变量 {name} 已设置，统计保持关闭。': 'The environment variable {name} is set, so statistics stay off.',
  '已开启匿名统计': 'Anonymous statistics are on',
  '匿名统计已关闭': 'Anonymous statistics are off',
} satisfies Record<string, Entry>
