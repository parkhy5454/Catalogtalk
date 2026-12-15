'use client'
// Chat: list of conversations.
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import PushToggle from './push-toggle'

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
  // Swipe-left actions on each row (same actions as the room's ⋯ menu).
  const [openId, setOpenId] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ id: string; startX: number; startY: number; base: number; dx: number; axis: 'h' | 'v' | null } | null>(null)
  const [actionMsg, setActionMsg] = useState<string | null>(null)

  const renameThread = async (t: Thread) => {
    const input = window.prompt('이 대화방에서만 보일 이름을 입력해 주세요 (비우면 원래 이름)', t.alias ?? '')
    if (input === null) return
    const { error } = await supabase.rpc('set_chat_alias', { p_thread: t.thread_id, p_alias: input })
    if (error) return setActionMsg('이름을 바꾸지 못했어요')
    setActionMsg(null)
    await load()
  }

  const leaveThread = async (t: Thread) => {
    const ok = t.is_group
      ? window.confirm('이 단체 대화방에서 나갈까요?\n나가면 대화 내용이 보이지 않아요. 다른 사람에게는 알리지 않아요.')
      : window.confirm('이 대화방을 목록에서 나갈까요?\n상대방 쪽 대화는 그대로 남아요. 새 메시지가 오면 다시 나타나요.')
    if (!ok) return
    const { error } = await supabase.rpc('leave_chat', { p_thread: t.thread_id })
    if (error) return setActionMsg('나가지 못했어요')
    setActionMsg(null)
    await load()
  }

  const blockThread = async (t: Thread) => {
    if (!t.partner_id) return
    const ok = window.confirm('이 회원을 차단할까요?\n서로 메시지를 보낼 수 없고, 목록에서도 사라져요. 차단 해제는 설정 > 차단한 회원에서 할 수 있어요.')
    if (!ok) return
    const { error } = await supabase.rpc('block_user', { p_user: t.partner_id })
    if (error) return setActionMsg('차단하지 못했어요')
    setActionMsg(null)
    await load()
  }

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

  // Swipe handling: horizontal drags reveal the action strip, vertical drags scroll the list.
  const ACTION_W = 260
  const clamp = (v: number) => Math.min(0, Math.max(-ACTION_W, v))
  const onTouchStart = (id: string, e: React.TouchEvent) => {
    const p = e.touches[0]
    setDrag({ id, startX: p.clientX, startY: p.clientY, base: openId === id ? -ACTION_W : 0, dx: 0, axis: null })
  }
  const onTouchMove = (e: React.TouchEvent) => {
    if (!drag) return
    const p = e.touches[0]
    const dx = p.clientX - drag.startX
    const dy = p.clientY - drag.startY
    let axis = drag.axis
    if (!axis && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) axis = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v'
    setDrag({ ...drag, dx, axis })
  }
  const onTouchEnd = (id: string) => {
    if (drag && drag.axis === 'h') {
      setOpenId(clamp(drag.base + drag.dx) < -ACTION_W / 2 ? id : null)
    }
    setDrag(null)
  }
  const faceOffset = (id: string) => {
    if (drag && drag.id === id && drag.axis === 'h') return clamp(drag.base + drag.dx)
    return openId === id ? -ACTION_W : 0
  }
  const actionBtn = (bg: string): React.CSSProperties => ({
    flex: 1,
    border: 0,
    background: bg,
    color: '#fff',
    fontSize: 12,
    fontWeight: 700,
    padding: '0 4px',
    cursor: 'pointer',
    lineHeight: 1.3,
    whiteSpace: 'pre-line',
  })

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
            <PushToggle />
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
          <>
          {actionMsg && <div className="notice notice-error" style={{ marginTop: 12 }}>{actionMsg}</div>}
          <ul style={{ listStyle: 'none', padding: 0, margin: '4px 0 0' }}>
            {mergeThreads(threads).map((t) => {
              // Person first (their name), company as a subtitle. Groups show their title.
              const person = t.alias || t.partner_name || t.partner_company || (t.is_group ? '단체 대화' : '회원')
              const company = !t.is_group && t.partner_name && t.partner_company && t.partner_company !== t.partner_name ? t.partner_company : null
              const name = person
              return (
                <li
                  key={t.thread_id}
                  style={{ position: 'relative', overflow: 'hidden', borderBottom: '1px solid #f1f1f1' }}
                  onTouchStart={(e) => onTouchStart(t.thread_id, e)}
                  onTouchMove={onTouchMove}
                  onTouchEnd={() => onTouchEnd(t.thread_id)}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '12px 0',
                      background: '#fff',
                      position: 'relative',
                      // Above the action strip, which sits behind the row until it is swiped open.
                      zIndex: 1,
                      transform: `translateX(${faceOffset(t.thread_id)}px)`,
                      transition: drag?.id === t.thread_id ? 'none' : 'transform 0.2s ease',
                    }}
                    // While a row is open, a tap closes it instead of opening the room.
                    onClickCapture={(e) => {
                      if (openId !== null) {
                        e.preventDefault()
                        e.stopPropagation()
                        setOpenId(null)
                      }
                    }}
                  >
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
                  </div>
                  <div style={{ position: 'absolute', top: 0, right: 0, bottom: 0, display: 'flex', width: ACTION_W }}>
                    <button type="button" style={actionBtn('#8a8a8a')} onClick={() => { setOpenId(null); void togglePin(t) }}>
                      {t.pinned ? '고정\n해제' : '고정'}
                    </button>
                    <button type="button" style={actionBtn('#5f6b7a')} onClick={() => { setOpenId(null); void renameThread(t) }}>
                      {'이름\n바꾸기'}
                    </button>
                    {!t.is_group && (
                      <button type="button" style={actionBtn('#c62828')} onClick={() => { setOpenId(null); void blockThread(t) }}>
                        차단
                      </button>
                    )}
                    <button type="button" style={actionBtn('#d32f2f')} onClick={() => { setOpenId(null); void leaveThread(t) }}>
                      나가기
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
          </>
        )}
      </section>
    </main>
  )
}
