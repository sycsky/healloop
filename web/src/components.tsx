import type { ReactNode } from 'react'

export const STATUS_META: Record<string, { label: string; color: string }> = {
  received: { label: '已接收', color: 'gray' },
  triaging: { label: '分诊中', color: 'blue' },
  queued: { label: '排队中', color: 'blue' },
  skipped: { label: '已跳过', color: 'gray' },
  escalated: { label: '待人工', color: 'orange' },
  notified: { label: '仅通知', color: 'gray' },
  preparing: { label: '准备中', color: 'blue' },
  fixing: { label: '修复中', color: 'purple' },
  verifying: { label: '验证中', color: 'blue' },
  reviewing: { label: '审查中', color: 'purple' },
  committing: { label: '提交中', color: 'blue' },
  waiting: { label: '等你选择', color: 'orange' },
  pr_opened: { label: '已开PR', color: 'green' },
  pushed: { label: '已推送', color: 'green' },
  resolved: { label: '已解决', color: 'green' },
  failed: { label: '失败', color: 'red' }
}

export function StatusBadge({ status }: { status: string }) {
  const meta = STATUS_META[status] ?? { label: status, color: 'gray' }
  return <span className={`badge ${meta.color}`}>{meta.label}</span>
}

export function Card({ title, children, extra }: { title?: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="card">
      {title && <div className="card-title">{title}{extra && <span className="card-extra">{extra}</span>}</div>}
      {children}
    </div>
  )
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-title">{title}<button className="btn ghost" onClick={onClose}>关闭</button></div>
        {children}
      </div>
    </div>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  )
}

export function DiffView({ diff }: { diff: string }) {
  if (!diff) return <div className="muted">无改动</div>
  return (
    <pre className="diff">
      {diff.split('\n').map((line, i) => (
        <div key={i} className={line.startsWith('+') && !line.startsWith('+++') ? 'add' : line.startsWith('-') && !line.startsWith('---') ? 'del' : ''}>{line || ' '}</div>
      ))}
    </pre>
  )
}

export function Empty({ text }: { text: string }) {
  return <div className="empty">{text}</div>
}