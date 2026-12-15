'use client'
// Address book: import contacts from a CSV export (e.g. BizCard Pro) and see the list.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { mapRows, parseCsv, type AddressRow } from '@/lib/address/csv'

const MAX_BYTES = 5 * 1024 * 1024
const BATCH = 200

type Saved = { name: string; company: string | null; department: string | null; title: string | null; email: string | null; phone: string | null; extra: Record<string, string> | null }

export default function AddressBookPage() {
  const supabase = createClient()
  const [userId, setUserId] = useState<string | null>(null)
  const [list, setList] = useState<Saved[] | null>(null)
  const [total, setTotal] = useState(0)
  const [preview, setPreview] = useState<{ rows: AddressRow[]; skippedNoName: number; fileName: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = async (uid: string) => {
    const { data, count } = await supabase
      .from('address_book')
      .select('name, company, department, title, email, phone, extra', { count: 'exact' })
      .eq('owner_id', uid)
      .order('created_at', { ascending: false })
      .limit(100)
    setList((data as Saved[]) ?? [])
    setTotal(count ?? 0)
  }

  useEffect(() => {
    ;(async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      setUserId(user.id)
      await load(user.id)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onPick = async (file: File | undefined) => {
    setResult(null)
    setError(null)
    setPreview(null)
    if (!file) return
    if (!/\.csv$/i.test(file.name)) return setError('CSV 파일(.csv)만 가져올 수 있어요')
    if (file.size > MAX_BYTES) return setError('파일이 너무 커요. 5MB 이하로 나누어 주세요')
    const text = await file.text()
    const { rows, skippedNoName } = mapRows(parseCsv(text))
    if (rows.length === 0) return setError('가져올 고객이 없어요. 첫 줄이 열 이름인지 확인해 주세요')
    setPreview({ rows, skippedNoName, fileName: file.name })
  }

  const doImport = async () => {
    if (!preview || !userId) return
    setBusy(true)
    setError(null)
    try {
      const withEmail = preview.rows.filter((r) => r.email)
      const withoutEmail = preview.rows.filter((r) => !r.email)
      const toRow = (r: AddressRow) => ({
        owner_id: userId,
        name: r.name,
        company: r.company,
        department: r.department,
        title: r.title,
        email: r.email,
        phone: r.phone,
        extra: r.extra,
        source: 'import',
        updated_at: new Date().toISOString(),
      })
      // Existing contacts: keep old values where the file leaves a blank, and merge extra columns.
      const existing = new Map<string, Saved>()
      const emails = withEmail.map((r) => r.email as string)
      for (let i = 0; i < emails.length; i += BATCH) {
        const { data: found, error: findErr } = await supabase
          .from('address_book')
          .select('name, company, department, title, email, phone, extra')
          .eq('owner_id', userId)
          .in('email', emails.slice(i, i + BATCH))
        if (findErr) throw findErr
        for (const f of (found as Saved[]) ?? []) if (f.email) existing.set(f.email, f)
      }
      const mergeRow = (r: AddressRow) => {
        const old = r.email ? existing.get(r.email) : undefined
        if (!old) return toRow(r)
        return {
          ...toRow(r),
          name: r.name || old.name,
          company: r.company ?? old.company,
          department: r.department ?? old.department,
          title: r.title ?? old.title,
          phone: r.phone ?? old.phone,
          extra: { ...(old.extra ?? {}), ...r.extra },
        }
      }
      for (let i = 0; i < withEmail.length; i += BATCH) {
        const { error: err } = await supabase
          .from('address_book')
          .upsert(withEmail.slice(i, i + BATCH).map(mergeRow), { onConflict: 'owner_id,email' })
        if (err) throw err
      }
      for (let i = 0; i < withoutEmail.length; i += BATCH) {
        const { error: err } = await supabase.from('address_book').insert(withoutEmail.slice(i, i + BATCH).map(toRow))
        if (err) throw err
      }
      setResult(`${preview.rows.length}명을 가져왔어요. (이메일 있음 ${withEmail.length}명, 없음 ${withoutEmail.length}명)`)
      setPreview(null)
      await load(userId)
    } catch (e) {
      setError(`가져오기에 실패했어요: ${(e as { message?: string })?.message ?? '알 수 없는 오류'}`)
    } finally {
      setBusy(false)
    }
  }

  const withEmailCount = preview?.rows.filter((r) => r.email).length ?? 0

  return (
    <main className="container section">
      <h1 className="panel-title">주소록 가져오기</h1>
      <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
        비즈카드 프로 등에서 내보낸 CSV 파일을 올리면 주소록에 추가돼요. 같은 이메일은 한 명으로 합쳐져요.
      </p>

      <div className="panel" style={{ marginTop: 14, padding: 14 }}>
        <input type="file" accept=".csv,text/csv" onChange={(e) => onPick(e.target.files?.[0])} disabled={busy} />

        {preview && (
          <div className="info-box" style={{ marginTop: 12 }}>
            <div style={{ fontWeight: 600 }}>{preview.fileName}</div>
            <div style={{ fontSize: 13, marginTop: 4 }}>
              가져올 고객 {preview.rows.length}명 · 이메일 있음 {withEmailCount}명 · 이메일 없음 {preview.rows.length - withEmailCount}명
              {preview.skippedNoName > 0 && ` · 이름 없는 행 ${preview.skippedNoName}줄 제외`}
            </div>
            <p style={{ fontSize: 12, color: 'var(--muted)', margin: '6px 0 0' }}>
              이메일이 없는 고객은 메일 발송 대상에서 빠져요.
            </p>
            <button type="button" className="btn btn-coral btn-block" style={{ marginTop: 10 }} onClick={doImport} disabled={busy}>
              {busy ? '가져오는 중...' : `${preview.rows.length}명 가져오기`}
            </button>
          </div>
        )}

        {result && <div className="notice" role="status" style={{ marginTop: 12 }}>{result}</div>}
        {error && <div className="notice notice-error" role="alert" style={{ marginTop: 12 }}>{error}</div>}
      </div>

      <h2 style={{ fontSize: 15, marginTop: 20 }}>주소록 <span style={{ color: 'var(--muted)' }}>{total}명</span></h2>
      {list === null ? (
        <div className="skeleton" style={{ height: 120, marginTop: 10 }} aria-hidden="true" />
      ) : list.length === 0 ? (
        <p style={{ fontSize: 13, color: 'var(--muted)' }}>아직 가져온 고객이 없어요.</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: '10px 0 0', display: 'grid', gap: 8 }}>
          {list.map((c, i) => (
            <li key={`${c.email ?? c.name}-${i}`} className="info-box" style={{ display: 'grid', gap: 4 }}>
              <span style={{ fontWeight: 600 }}>
                {c.name}{c.company ? ` · ${c.company}` : ''}{c.title ? ` · ${c.title}` : ''}
              </span>
              <span style={{ fontSize: 13, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                {c.email ? (
                  <a href={`mailto:${c.email}`} style={{ color: '#1a56db' }}>✉️ {c.email}</a>
                ) : (
                  <span style={{ color: 'var(--muted)' }}>이메일 없음</span>
                )}
                {c.phone && (
                  <a href={`sms:${c.phone.replace(/[^0-9+]/g, '')}`} style={{ color: '#1a56db' }}>💬 {c.phone}</a>
                )}
              </span>
              {(c.department || (c.extra && Object.keys(c.extra).length > 0)) && (
                <details style={{ fontSize: 12, color: 'var(--muted)' }}>
                  <summary style={{ cursor: 'pointer' }}>자세히 보기</summary>
                  <div style={{ display: 'grid', gap: 2, marginTop: 4 }}>
                    {c.department && <span>부서: {c.department}</span>}
                    {Object.entries(c.extra ?? {}).map(([k, v]) => (
                      <span key={k}>{k}: {v}</span>
                    ))}
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {total > 100 && <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>최근 100명만 표시해요.</p>}
    </main>
  )
}
