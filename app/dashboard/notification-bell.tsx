'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'

// Bell icon in the dashboard header: shows unread lead / quote / order notifications.
// Reads the app_notifications table (v51). If the table is missing or a call fails, the bell stays quiet.
type Note = {
  id: string
  kind: 'lead' | 'quote' | 'order'
  title: string
  body: string | null
  flipbook_id: string | null
  read_at: string | null
  created_at: string
}

const PATH: Record<Note['kind'], string> = { lead: 'leads', quote: 'quotes', order: 'orders' }

function timeAgo(iso: string): string {
  const diff = Math.max(0, Date.now() - new Date(iso).getTime())
  const min = Math.floor(diff / 60000)
  if (min < 1) return '방금'
  if (min < 60) return `${min}분 전`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}시간 전`
  return `${Math.floor(hr / 24)}일 전`
}

export default function NotificationBell() {
  const router = useRouter()
  const supabase = createClient()
  const [items, setItems] = useState<Note[]>([])
  const [open, setOpen] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const load = async (uid: string) => {
    try {
      const { data, error } = await supabase
        .from('app_notifications')
        .select('id, kind, title, body, flipbook_id, read_at, created_at')
        .eq('user_id', uid)
        .order('created_at', { ascending: false })
        .limit(20)
      if (!error && data) setItems(data as Note[])
    } catch {
      // Table not ready or offline: keep the bell empty.
    }
  }

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined
    ;(async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) return
        setUserId(user.id)
        await load(user.id)
        timer = setInterval(() => load(user.id), 30000)
      } catch {
        // ignore
      }
    })()
    return () => {
      if (timer) clearInterval(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const unread = items.filter((n) => !n.read_at).length

  const markAllRead = async () => {
    if (!userId || unread === 0) return
    const now = new Date().toISOString()
    try {
      await supabase.from('app_notifications').update({ read_at: now }).eq('user_id', userId).is('read_at', null)
    } catch {
      // ignore
    }
    setItems((prev) => prev.map((n) => (n.read_at ? n : { ...n, read_at: now })))
  }

  const openItem = async (n: Note) => {
    if (!n.read_at) {
      const now = new Date().toISOString()
      try {
        await supabase.from('app_notifications').update({ read_at: now }).eq('id', n.id)
      } catch {
        // ignore
      }
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read_at: now } : x)))
    }
    setOpen(false)
    if (n.flipbook_id) router.push(`/dashboard/${PATH[n.kind]}/${n.flipbook_id}`)
  }

  return (
    <div ref={panelRef} style={{ position: 'relative' }}>
      <button
        type="button"
        className="btn app-header-btn"
        aria-label={unread > 0 ? `알림 ${unread}개 읽지 않음` : '알림'}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{ position: 'relative', minWidth: 40, padding: '6px 10px' }}
      >
        🔔
        {unread > 0 && (
          <span
            aria-hidden="true"
            style={{
              position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, padding: '0 5px',
              borderRadius: 999, background: '#e5484d', color: '#fff', fontSize: 11, fontWeight: 700,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="알림 목록"
          style={{
            // Fixed to the screen's right edge: the bell sits left of the logout button, so an
            // absolute panel aligned to the bell would run off the left side of the phone.
            position: 'fixed', right: 12, top: 'calc(env(safe-area-inset-top, 0px) + 64px)', zIndex: 50, width: 300, maxWidth: 'calc(100vw - 24px)',
            maxHeight: 380, overflowY: 'auto', background: '#fff', color: '#111', borderRadius: 14,
            boxShadow: '0 10px 30px rgba(0,0,0,0.18)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid #eee' }}>
            <strong style={{ fontSize: 14 }}>알림</strong>
            <button type="button" onClick={markAllRead} disabled={unread === 0}
              style={{ background: 'none', border: 0, color: unread === 0 ? '#aaa' : '#33487a', fontSize: 12, cursor: 'pointer' }}>
              모두 읽음
            </button>
          </div>
          {items.length === 0 ? (
            <p style={{ padding: '18px 14px', fontSize: 13, color: '#666', margin: 0 }}>아직 알림이 없어요.</p>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {items.map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => openItem(n)}
                    style={{
                      width: '100%', textAlign: 'left', border: 0, borderBottom: '1px solid #f1f1f1',
                      background: n.read_at ? '#fff' : '#fff8d6', padding: '10px 14px', cursor: 'pointer', color: '#111',
                    }}>
                    <div style={{ fontSize: 13, fontWeight: n.read_at ? 500 : 700 }}>{n.title}</div>
                    {n.body && <div style={{ fontSize: 12, color: '#555', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.body}</div>}
                    <div style={{ fontSize: 11, color: '#888', marginTop: 2 }}>{timeAgo(n.created_at)}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
