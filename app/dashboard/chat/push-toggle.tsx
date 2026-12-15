'use client'
// Turns chat push notifications on or off for this browser (Android Chrome, or an iPhone home-screen app).
import { useEffect, useState } from 'react'

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ''

function toBytes(base64: string): Uint8Array {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(padded)
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

type State = 'checking' | 'unsupported' | 'needs-install' | 'off' | 'on' | 'blocked'

export default function PushToggle() {
  const [state, setState] = useState<State>('checking')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    ;(async () => {
      if (!KEY || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        setState('unsupported')
        return
      }
      // iPhone only allows web push from a home-screen app.
      const iOS = /iphone|ipad|ipod/i.test(navigator.userAgent)
      const standalone =
        window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
      if (iOS && !standalone) {
        setState('needs-install')
        return
      }
      if (Notification.permission === 'denied') {
        setState('blocked')
        return
      }
      const reg = await navigator.serviceWorker.getRegistration('/')
      const sub = reg ? await reg.pushManager.getSubscription() : null
      setState(sub ? 'on' : 'off')
    })()
  }, [])

  const enable = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'blocked' : 'off')
        return
      }
      await navigator.serviceWorker.register('/sw.js')
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(KEY) as BufferSource })
      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON() }),
      })
      if (!res.ok) throw new Error('save')
      setState('on')
    } catch {
      setMsg('알림을 켜지 못했어요. 잠시 뒤 다시 눌러 주세요.')
    } finally {
      setBusy(false)
    }
  }

  const disable = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const reg = await navigator.serviceWorker.getRegistration('/')
      const sub = reg ? await reg.pushManager.getSubscription() : null
      if (sub) {
        await fetch('/api/push/subscribe', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        })
        await sub.unsubscribe()
      }
      setState('off')
    } catch {
      setMsg('알림을 끄지 못했어요. 잠시 뒤 다시 눌러 주세요.')
    } finally {
      setBusy(false)
    }
  }

  if (state === 'checking' || state === 'unsupported') return null

  const label =
    state === 'on' ? '🔔 새 메시지 알림: 켜짐' :
    state === 'needs-install' ? '🔔 새 메시지 알림 (홈 화면에 추가 후 사용)' :
    state === 'blocked' ? '🔔 새 메시지 알림: 브라우저에서 차단됨' :
    '🔔 새 메시지 알림: 꺼짐'

  const clickable = state === 'on' || state === 'off'

  return (
    <div>
      <button
        type="button"
        onClick={() => (state === 'on' ? disable() : enable())}
        disabled={!clickable || busy}
        aria-pressed={state === 'on'}
        style={{ display: 'flex', justifyContent: 'space-between', width: '100%', background: 'none', border: 0, padding: 0, cursor: clickable ? 'pointer' : 'default', textAlign: 'left', fontSize: 14, color: 'inherit' }}
      >
        <span>{busy ? '처리 중…' : label}</span>
        {clickable && <span aria-hidden="true">›</span>}
      </button>
      {state === 'blocked' && (
        <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>폰 설정에서 이 앱의 알림을 허용해 주세요.</div>
      )}
      {msg && <div style={{ fontSize: 12, color: '#d32f2f', marginTop: 2 }}>{msg}</div>}
    </div>
  )
}
