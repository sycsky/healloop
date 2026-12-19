import { useEffect, useState } from 'react'
import { fmtTime, get, post, del, SELFTEST_REPO_ID, type AuditRow, type EventRow, type Incident, type Run } from '../api.js'
import { Card, DiffView, StatusBadge } from '../components.js'
import Markdown from './Markdown.js'

interface Detail {
  incident: Incident
  events: EventRow[]
  runs: Run[]
  audit: AuditRow[]
  live: Record<string, string[]>
  question: { question: string; options: string[] } | null
}

function ReviewResult({ review }: { review: string }) {
  const v = JSON.parse(review) as { pass: boolean; summary: string; issues: string[] }
  return (
    <div className={v.pass ? 'ok-text' : 'error-text'} style={{ marginBottom: 8 }}>
      AI 审查{v.pass ? '通过' : '未通过'}：{v.summary}
      {v.issues.map((issue, i) => <div key={i}>- {issue}</div>)}
    </div>
  )
}

function ReproResult({ repro }: { repro: string }) {
  const r = JSON.parse(repro) as { status: string; reason: string; command?: string; files?: string[]; output?: string }
  const title = r.status === 'reproduced' ? '已复现' : r.status === 'skipped' ? '未复现（AI 判断无法用测试复现）' : '未复现'
  return (
    <div style={{ marginBottom: 8 }}>
      <div className={r.status === 'reproduced' ? 'ok-text' : 'warn-text'}>复现：{title}。{r.reason}</div>
      {r.command && <div className="muted mono" style={{ fontSize: 12 }}>命令：{r.command}{r.files?.length ? `　测试文件：${r.files.join(', ')}` : ''}</div>}
      {r.output && <details><summary>修复前代码上的运行输出</summary><pre className="pre-box">{r.output}</pre></details>}
    </div>
  )
}

const ATTACK_TITLE: Record<string, string> = {
  held: '没有攻破', found_and_fixed: '发现漏洞，已补修', disputed: '有争议，需要人判断', skipped: '没有写测试', errored: '没做成'
}

function AttackResult({ attack }: { attack: string }) {
  const a = JSON.parse(attack) as {
    status: string; reason: string; command?: string; files?: string[]; dropped?: string[]
    findings?: string[]; snippets?: Record<string, string>; output?: string
  }
  const cls = a.status === 'held' || a.status === 'found_and_fixed' ? 'ok-text' : a.status === 'disputed' ? 'error-text' : 'warn-text'
  return (
    <div style={{ marginBottom: 8 }}>
      <div className={cls}>对抗测试：{ATTACK_TITLE[a.status] ?? a.status}。{a.reason}</div>
      {a.findings?.map((f, i) => <div key={i} className="muted">- {f}</div>)}
      {a.command && <div className="muted mono" style={{ fontSize: 12 }}>命令：{a.command}{a.files?.length ? `　已提交：${a.files.join(', ')}` : ''}{a.dropped?.length ? `　未提交：${a.dropped.join(', ')}` : ''}</div>}
      {Object.entries(a.snippets ?? {}).map(([f, c]) => (
        <details key={f}><summary>未提交的测试 {f}</summary><pre className="pre-box">{c}</pre></details>
      ))}
      {a.output && <details><summary>{a.status === 'disputed' ? '补修后的运行输出' : '最初失败时的运行输出'}</summary><pre className="pre-box">{a.output}</pre></details>}
    </div>
  )
}

// 复盘报告：根据处理记录拼出来，不调用 AI
function Postmortem({ id, tick }: { id: string; tick: number }) {
  const [md, setMd] = useState('')
  const [open, setOpen] = useState(false)
  const [msg, setMsg] = useState('')
  const load = () => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    get<{ markdown: string }>(`/api/incidents/${id}/postmortem?tz=${encodeURIComponent(tz)}`)
      .then(r => { setMd(r.markdown); setMsg('') })
      .catch(e => setMsg(String(e)))
  }
  // 展开时跟着事件更新
  useEffect(() => { if (open) load() }, [id, tick, open])
  const copy = async () => {
    try { await navigator.clipboard.writeText(md); setMsg('已复制 Markdown') } catch { setMsg('复制失败，请手动选择文本复制') }
  }
  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }))
    a.download = `postmortem-${id}.md`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  return (
    <Card title="事故复盘" extra={open
      ? <span className="btn-row"><button className="btn" onClick={copy} disabled={!md}>复制 Markdown</button><button className="btn" onClick={download} disabled={!md}>下载 .md</button></span>
      : <button className="btn" onClick={() => setOpen(true)}>生成复盘</button>}>
      {!open && <div className="muted">根据这个事件的处理记录生成复盘报告：影响、根因、处理过程、修复、验证、预防措施和待跟进事项。不调用 AI。</div>}
      {open && (md ? <div className="chat-msg"><Markdown text={md} /></div> : <div className="muted">生成中…</div>)}
      {msg && <div className="muted" style={{ marginTop: 6 }}>{msg}</div>}
    </Card>
  )
}

export default function IncidentDetail({ id, tick }: { id: string; tick: number }) {
  const [data, setData] = useState<Detail | null>(null)
  const [liveLogs, setLiveLogs] = useState<Record<string, string[]>>({})
  const [msg, setMsg] = useState('')
  const [reply, setReply] = useState('')

  useEffect(() => {
    get<Detail>(`/api/incidents/${id}`).then(d => {
      setData(d)
      setLiveLogs(d.live)
    }).catch(e => setMsg(String(e)))
  }, [id, tick])

  useEffect(() => {
    const fn = (e: Event) => {
      const entry = (e as CustomEvent).detail as { runId: string; incidentId: string; line: string }
      if (entry.incidentId !== id) return
      setLiveLogs(prev => ({ ...prev, [entry.runId]: [...(prev[entry.runId] ?? []), entry.line] }))
    }
    window.addEventListener('ad-log', fn)
    return () => window.removeEventListener('ad-log', fn)
  }, [id])

  const act = async (action: string) => {
    try {
      await post(`/api/incidents/${id}/${action}`)
      setMsg('操作成功')
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '操作失败')
    }
  }

  const answer = async (text: string) => {
    try {
      await post(`/api/incidents/${id}/answer`, { answer: text })
      setReply('')
      setMsg('已提交，AI 继续修复')
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '提交失败')
    }
  }

  const remove = async () => {
    if (!confirm('删除该事件及其日志/运行记录？不可恢复。')) return
    await del(`/api/incidents/${id}`)
    location.hash = '#/incidents'
  }

  if (!data) return <div className="empty">加载中… {msg}</div>
  const inc = data.incident
  const canFix = ['escalated', 'skipped', 'failed', 'notified'].includes(inc.status)
  const canClose = !['preparing', 'fixing', 'verifying', 'reviewing', 'committing', 'triaging', 'resolved'].includes(inc.status)

  return (
    <div>
      <div className="detail-head">
        <a href="#/incidents">← 返回</a>
        <h2>{inc.repo_id === SELFTEST_REPO_ID && <span className="badge gray tag">测试</span>}{inc.title}</h2>
        <StatusBadge status={inc.status} />
        {inc.pr_url && <a className="btn" href={inc.pr_url} target="_blank" rel="noreferrer">查看 PR</a>}
        {canFix && <button className="btn primary" onClick={() => act('fix')}>手动修复</button>}
        {canClose && <button className="btn" onClick={() => act('skip')}>跳过</button>}
        {canClose && <button className="btn" onClick={() => act('resolve')}>关闭</button>}
        <button className="btn danger" onClick={remove}>删除</button>
      </div>
      {msg && <div className="ok-text" style={{ marginBottom: 12 }}>{msg}</div>}

      {inc.status === 'waiting' && data.question && (
        <Card title="AI 需要你选择">
          <div style={{ marginBottom: 10, whiteSpace: 'pre-wrap' }}>{data.question.question}</div>
          {data.question.options.map((o, i) => (
            <div key={i} style={{ marginBottom: 6 }}><button className="btn" onClick={() => answer(o)}>{i + 1}. {o}</button></div>
          ))}
          <div className="copy-url" style={{ marginTop: 10 }}>
            <input value={reply} placeholder="都不合适？直接写你的要求" onChange={e => setReply(e.target.value)} />
            <button className="btn primary" disabled={!reply.trim()} onClick={() => answer(reply)}>发送</button>
          </div>
        </Card>
      )}

      <Card title="基本信息">
        <div className="kv">
          <dt>ID</dt><dd className="mono">{inc.id}</dd>
          <dt>服务</dt><dd>{inc.service}</dd>
          <dt>指纹</dt><dd className="mono">{inc.fingerprint}</dd>
          <dt>分支</dt><dd className="mono">{inc.branch || '-'}</dd>
          <dt>累计事件</dt><dd>{inc.event_count}</dd>
          <dt>创建</dt><dd className="mono">{fmtTime(inc.created_at)}</dd>
        </div>
      </Card>

      {(() => {
        // 编码引擎分诊的过程：进行中看实时日志，结束后看落库的日志
        const live = liveLogs[`triage_${inc.id}`]
        const saved = data.audit.filter(a => a.kind === 'triage_log').pop()
        let log = live?.length ? live.join('\n') : ''
        let extra = ''
        if (!log && saved) {
          try {
            const d = JSON.parse(saved.detail) as { log?: string; cost?: number }
            log = d.log ?? ''
            extra = typeof d.cost === 'number' ? `$${d.cost.toFixed(4)}` : ''
          } catch { /* ignore */ }
        }
        if (!log) return null
        return (
          <Card title="分诊过程（读代码判断）" extra={extra ? <span>{extra}</span> : undefined}>
            <pre className="pre-box">{log}</pre>
          </Card>
        )
      })()}

      {inc.decision && (
        <Card title="决策模型结论">
          <div className="kv">
            <dt>动作</dt><dd>{inc.decision.action}（置信度 {inc.decision.confidence}，{inc.decision.severity}）</dd>
            <dt>根因假设</dt><dd>{inc.decision.hypothesis || '-'}</dd>
            <dt>理由</dt><dd>{inc.decision.reason || '-'}</dd>
            <dt>疑似文件</dt><dd className="mono">{inc.decision.suspected_files.join(', ') || '-'}</dd>
          </div>
        </Card>
      )}

      {data.runs.map(run => (
        <Card key={run.id} title={`修复运行 ${run.id.slice(-8)}`}
          extra={<span>{run.status} · tokens {run.tokens} · ${run.cost.toFixed(4)} · {fmtTime(run.started_at)}</span>}>
          {run.error && <div className="error-text" style={{ marginBottom: 8 }}>{run.error}</div>}
          {run.repro && <ReproResult repro={run.repro} />}
          {run.attack && <AttackResult attack={run.attack} />}
          {run.review && <ReviewResult review={run.review} />}
          <div className="section-sub">实时日志</div>
          <pre className="pre-box">{(liveLogs[run.id]?.length ? liveLogs[run.id].join('\n') : run.log) || '（无日志）'}</pre>
          <div className="section-sub">代码改动</div>
          <DiffView diff={run.diff} />
          {run.test_output && <>
            <div className="section-sub">验证输出</div>
            <pre className="pre-box">{run.test_output}</pre>
          </>}
        </Card>
      ))}

      <Card title={`原始日志（${data.events.length}）`}>
        {data.events.map(e => (
          <details key={e.id} style={{ marginBottom: 8 }}>
            <summary>[{e.level}] {fmtTime(e.received_at)} — {e.message.slice(0, 100)}</summary>
            <pre className="pre-box" style={{ marginTop: 6 }}>{e.payload}</pre>
          </details>
        ))}
      </Card>

      <Postmortem id={id} tick={tick} />

      <Card title="时间线">
        <ul className="timeline">
          {data.audit.map(a => {
            let note = ''
            try {
              const d = JSON.parse(a.detail) as { reason?: string; note?: string }
              note = d.reason || d.note || ''
            } catch { /* ignore */ }
            return <li key={a.id}><b>{a.kind}</b> · {fmtTime(a.created_at)}{note ? ` — ${note}` : ''}</li>
          })}
        </ul>
      </Card>
    </div>
  )
}