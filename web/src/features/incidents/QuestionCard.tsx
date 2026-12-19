import { useState } from 'react'
import { MessageCircleQuestion, Send } from 'lucide-react'
import type { Question } from '@/api'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'

// AI 修复到一半停下来问人：选一个选项，或者直接写要求
export function QuestionCard({ question, busy, onAnswer }: { question: Question; busy: boolean; onAnswer: (text: string) => void }) {
  const [reply, setReply] = useState('')
  const send = (text: string) => {
    if (!text.trim() || busy) return
    onAnswer(text.trim())
    setReply('')
  }
  return (
    <section className="rounded-xl border border-warn/40 bg-warn/[0.06] p-5" aria-labelledby="question-title">
      <div className="flex items-center gap-2.5">
        <span className="flex size-7 items-center justify-center rounded-lg bg-warn/15 text-warn [&_svg]:size-4"><MessageCircleQuestion /></span>
        <h2 id="question-title" className="m-0 text-[15px] font-semibold">{t('AI 需要你选择')}</h2>
        <span className="text-xs text-fg-3">{t('修复已暂停，回答后接着跑')}</span>
      </div>
      <p className="mt-3 mb-4 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{question.question}</p>
      <div className="flex flex-col gap-2">
        {question.options.map((o, i) => (
          <button key={i} disabled={busy} onClick={() => send(o)}
            className="group flex items-start gap-3 rounded-lg border border-line-strong bg-surface px-3.5 py-2.5 text-left text-sm hover:border-warn/60 hover:bg-surface-2 disabled:opacity-50">
            <span className="mt-px flex size-5 shrink-0 items-center justify-center rounded-md bg-surface-3 font-mono text-xs text-fg-2 group-hover:text-warn">{i + 1}</span>
            <span className="[overflow-wrap:anywhere]">{o}</span>
          </button>
        ))}
      </div>
      <form className="mt-3 flex gap-2" onSubmit={e => { e.preventDefault(); send(reply) }}>
        <input value={reply} onChange={e => setReply(e.target.value)} placeholder={t('都不合适？直接写你的要求')} aria-label={t('自己写要求')}
          className="h-9 min-w-0 flex-1 rounded-lg border border-line-strong bg-bg px-3 text-sm placeholder:text-fg-3 focus:border-accent focus:outline-none" />
        <Button type="submit" variant="primary" disabled={!reply.trim() || busy}><Send />{t('发送')}</Button>
      </form>
    </section>
  )
}
