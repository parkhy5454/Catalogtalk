'use client'
// Chat: list of conversations.
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'

type Thread = {
  thread_id: string
  partner_id: string
  partner_company: string | null
  alias: string | null
  last_message_at: string | null
  last_body: string | null
  unread: number
  pinned: boolean
  is_group: boolean
  partner_name: string | null
}

function when(iso: string | null) {
  if (!iso) return ''
  return new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

// Several 1:1 threads can exist with the same partner: show one row (the latest), keep pin and unread.
function mergeThreads(list: Thread[]): Thread[] {
  const byKey = new Map<string, Thread>()
  for (const t of list) {
    const key = t.is_group ? `g:${t.thread_id}` : `p:${t.partner_id}`
    const prev = byKey.get(key)
    if (!prev) {
      byKey.set(key, { ...t })
      continue
    }
    const newer = (t.last_message_at ?? '') > (prev.last_message_at ?? '') ? t : prev
    byKey.set(key, {
      ...newer,
      unread: prev.unread + t.unread,
      pinned: prev.pinned || t.pinned,
      alias: newer.alias ?? prev.alias,
      partner_company: newer.partner_company ?? prev.partner_company,
    })
  }
  return [...byKey.values()].sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.last_message_at ?? '').localeCompare(a.last_message_at ?? ''))
}

const iconBtn: React.CSSProperties = {
  width: 36,
  height: 36,
  border: 0,
  background: 'transparent',
  borderRadius: 10,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  color: 'inherit',
}

// Use the first letter of the real name: skip a leading "(주)"-style prefix.
function initial(name: string) {
  const core = name.trim().replace(/^\([^)]*\)\s*/, '').replace(/^\[[^\]]*\]\s*/, '') || name.trim()
  return core.charAt(0) || '?'
}

export default function ChatListPage() {
  const supabase = createClient()
  const [loaded, setLoaded] = useState(false)
  const [threads, setThreads] = useState<Thread[]>([])
  const [error, setError] = useState<string | null>(null)
  const [discoverable, setDiscoverable] = useState(true)
  const [readReceipts, setReadReceipts] = useState(true)
  const [showSettings, setShowSettings] = useState(false)

  const togglePin = async (t: Thread) => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    if (t.pinned) {
      await supabase.from('chat_pins').delete().eq('user_id', user.id).eq('thread_id', t.thread_id)
    } else {
      await supabase.from('chat_pins').insert({ user_id: user.id, thread_id: t.thread_id })
    }
    await load()
  }

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('list_chat_threads')
    if (error) setError('대화 목록을 불러오지 못했어요')
    else setThreads((data as Thread[]) ?? [])
  }, [supabase])

  const toggleReceipts = async () => {
    const next = !readReceipts
    const { error } = await supabase.rpc('set_read_receipts', { p_on: next })
    if (!error) setReadReceipts(next)
  }

  const toggleDiscoverable = async () => {
    const next = !discoverable
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    const { error } = await supabase.from('customers').update({ discoverable: next }).eq('user_id', user.id)
    if (!error) setDiscoverable(next)
  }

  useEffect(() => {
    ;(async () => {
      await load()
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        const { data: me } = await supabase.from('customers').select('discoverable').eq('user_id', user.id).maybeSingle()
        setDiscoverable(me?.discoverable !== false)
      }
      const { data: receiptOn } = await supabase.rpc('get_my_read_receipts')
      setReadReceipts(receiptOn !== false)
      setLoaded(true)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <main className="container section">
      <section style={{ background: "#fff" }}>
        <div className="panel-head" style={{ alignItems: 'center' }}>
          <h1 className="panel-title" style={{ margin: 0 }}>대화</h1>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              aria-expanded={showSettings}
              aria-label="대화 설정"
              style={iconBtn}
            >
              ⚙️
            </button>
            <Link href="/dashboard/chat/new" aria-label="새 대화" style={{ ...iconBtn, textDecoration: 'none', fontSize: 22, fontWeight: 700 }}>
              +
            </Link>
          </div>
        </div>

        {loaded && showSettings && (
          <div style={{ marginTop: 8, display: 'grid', gap: 4, borderBottom: '1px solid #eee', paddingBottom: 8 }}>
            <button
              type="button"
              onClick={toggleDiscoverable}
              aria-pressed={discoverable}
              style={{ display: 'flex', justifyContent: 'space-between', background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left', fontSize: 14 }}
            >
              <span>{discoverable ? '🔎 회원 검색에 나오기: 켜짐' : '🔎 회원 검색에 나오기: 꺼짐'}</span>
              <span aria-hidden="true">›</span>
            </button>
            <button
              type="button"
              onClick={toggleReceipts}
              aria-pressed={readReceipts}
              style={{ display: 'flex', justifyContent: 'space-between', background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left', fontSize: 14 }}
            >
              <span>{readReceipts ? '👀 읽음 표시: 켜짐' : '👀 읽음 표시: 꺼짐'}</span>
              <span aria-hidden="true">›</span>
            </button>
            <Link href="/dashboard/chat/blocked" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, color: 'inherit', textDecoration: 'none' }}>
              <span>🚫 차단한 회원 관리</span>
              <span aria-hidden="true">›</span>
            </Link>
          </div>
        )}

        {!loaded ? (
          <div className="skeleton" style={{ height: 160 }} aria-hidden="true" />
        ) : null}

        {!loaded ? null : error ? (
          <div className="notice notice-error" style={{ marginTop: 12 }}>{error}</div>
        ) : threads.length === 0 ? (
          <div className="notice notice-info" style={{ marginTop: 12 }}>
            아직 대화가 없어요. 친구·단체 버튼으로 친구를 찾아 대화를 시작해 보세요.
          </div>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, margin: '4px 0 0' }}>
            {mergeThreads(threads).map((t) => {
              // Person first (their name), company as a subtitle. Groups show their title.
              const person = t.alias || t.partner_name || t.partner_company || (t.is_group ? '단체 대화' : '회원')
              const company = !t.is_group && t.partner_name && t.partner_company && t.partner_company !== t.partner_name ? t.partner_company : null
              const name = person
              return (
                <li key={t.thread_id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', borderBottom: '1px solid #f1f1f1' }}>
                  <Link href={`/dashboard/chat/${t.thread_id}`} style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, textDecoration: 'none', color: 'inherit' }}>
                    <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 16, background: t.is_group ? '#e9ecf3' : '#fee500', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, flexShrink: 0 }}>
                      {t.is_group ? '👥' : initial(name)}
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                        <span className="truncate" style={{ minWidth: 0 }}>
                          <strong style={{ fontSize: 15 }}>{name}</strong>
                          {company && <span style={{ fontSize: 12, color: 'var(--muted)', marginLeft: 6 }}>{company}</span>}
                        </span>
                        <span style={{ fontSize: 12, color: 'var(--muted)', flexShrink: 0 }}>{when(t.last_message_at)}</span>
                      </span>
                      <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 2 }}>
                        <span className="truncate" style={{ fontSize: 13, color: 'var(--muted)' }}>{t.last_body ?? ''}</span>
                        {t.unread > 0 && (
                          <span style={{ background: '#ff5a5f', color: '#fff', borderRadius: 999, fontSize: 11, fontWeight: 700, padding: '1px 7px', flexShrink: 0 }}>
                            {t.unread}
                          </span>
                        )}
                      </span>
                    </span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => togglePin(t)}
                    aria-pressed={t.pinned}
                    aria-label={t.pinned ? '고정 해제' : '고정'}
                    title={t.pinned ? '고정 해제' : '고정'}
                    style={{ ...iconBtn, width: 28, height: 28, fontSize: 14, opacity: t.pinned ? 1 : 0.35, flexShrink: 0 }}
                  >
                    📌
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </main>
  )
}
