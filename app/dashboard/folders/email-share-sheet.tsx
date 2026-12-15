'use client'
// Share sheet step: type recipient emails and send the catalog as a mail with a button.
import { useState } from 'react'

export default function EmailShareSheet({ flipbookId, title, onClose }: { flipbookId: string; title: string; onClose: () => void }) {
  const [to, setTo] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const send = async () => {
    setBusy(true)
    setResult(null)
    try {
      const res = await fetch('/api/share/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ flipbook_id: flipbookId, to, message: note }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: number; failed?: number; error?: string }
      if (!res.ok) throw new Error(data.error ?? '메일을 보내지 못했어요')
      setResult({ kind: 'ok', text: `${data.ok ?? 0}명에게 보냈어요${data.failed ? ` (실패 ${data.failed}명)` : ''}.` })
    } catch (e) {
      setResult({ kind: 'error', text: e instanceof Error ? e.message : '메일을 보내지 못했어요' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <div className="sheet" role="dialog" aria-modal="true" aria-label="이메일로 보내기">
        <div className="sheet-grip" aria-hidden="true" />
        <div className="sheet-title">이메일로 보내기 · {title}</div>
        <div className="form-stack" style={{ padding: '4px 4px 12px' }}>
          <label className="field">
            <span className="field-label">받는 사람 이메일 (여러 명이면 쉼표로 구분, 최대 20명)</span>
            <textarea className="input" rows={2} value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@company.com" />
          </label>
          <label className="field">
            <span className="field-label">메일 내용 (선택)</span>
            <textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="안녕하세요, 요청하신 카탈로그를 보내드려요." />
          </label>
          <button type="button" className="btn btn-coral btn-block" onClick={send} disabled={busy || !to.trim()}>
            {busy ? '보내는 중...' : '메일 보내기'}
          </button>
          {result && (
            <div className={`notice${result.kind === 'error' ? ' notice-error' : ''}`} role={result.kind === 'error' ? 'alert' : 'status'}>
              {result.text}
            </div>
          )}
        </div>
      </div>
    </>
  )
}
