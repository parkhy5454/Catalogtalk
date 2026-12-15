// Called by the database (pg_net) after a chat message is saved. Sends a push to every
// recipient's subscribed devices, except people who muted the sender or are blocked with them.
import 'server-only'
import { NextResponse } from 'next/server'
import webpush from 'web-push'
import { createServiceClient } from '@/lib/supabase/service'

export const runtime = 'nodejs'

type Body = {
  thread_id?: string
  sender_id?: string
  body?: string | null
  catalog_title?: string | null
  file_name?: string | null
  file_type?: string | null
}

function previewOf(b: Body): string {
  if (b.catalog_title) return `📖 카탈로그: ${b.catalog_title}`
  if (b.file_name) return b.file_type?.startsWith('image/') ? '📷 사진' : `📎 ${b.file_name}`
  const text = (b.body ?? '').trim()
  return text ? text.slice(0, 120) : '새 메시지'
}

export async function POST(req: Request) {
  const secret = process.env.PUSH_WEBHOOK_SECRET
  const vapidPublic = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const vapidPrivate = process.env.VAPID_PRIVATE_KEY
  if (!secret || !vapidPublic || !vapidPrivate) {
    return NextResponse.json({ error: 'push not configured' }, { status: 503 })
  }
  if (req.headers.get('x-push-secret') !== secret) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }

  const b = (await req.json().catch(() => null)) as Body | null
  if (!b?.thread_id || !b.sender_id) return NextResponse.json({ error: 'bad request' }, { status: 400 })

  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? 'https://catalogtalk.kr', vapidPublic, vapidPrivate)
  const svc = createServiceClient()

  const { data: thread } = await svc
    .from('chat_threads')
    .select('id, is_group, title, user_a, user_b')
    .eq('id', b.thread_id)
    .maybeSingle()
  if (!thread) return NextResponse.json({ sent: 0 })

  // Recipients: the other side of a 1:1 room, or everyone still in a group.
  let recipients: string[]
  if (thread.is_group) {
    const { data: members } = await svc
      .from('chat_members')
      .select('user_id')
      .eq('thread_id', thread.id)
      .is('left_at', null)
    recipients = (members ?? []).map((m) => m.user_id as string)
  } else {
    recipients = [thread.user_a, thread.user_b].filter((x): x is string => !!x)
  }
  recipients = recipients.filter((uid) => uid !== b.sender_id)
  if (recipients.length === 0) return NextResponse.json({ sent: 0 })

  // Drop people who muted the sender, and anyone blocked in either direction.
  const [{ data: mutes }, { data: blocks }] = await Promise.all([
    svc.from('chat_mutes').select('user_id').eq('muted_id', b.sender_id).in('user_id', recipients),
    svc
      .from('chat_blocks')
      .select('blocker_id, blocked_id')
      .or(`and(blocker_id.eq.${b.sender_id},blocked_id.in.(${recipients.join(',')})),and(blocked_id.eq.${b.sender_id},blocker_id.in.(${recipients.join(',')}))`),
  ])
  const skip = new Set<string>()
  for (const m of mutes ?? []) skip.add(m.user_id as string)
  for (const x of blocks ?? []) {
    skip.add(x.blocker_id as string)
    skip.add(x.blocked_id as string)
  }
  skip.delete(b.sender_id)
  const targets = recipients.filter((uid) => !skip.has(uid))
  if (targets.length === 0) return NextResponse.json({ sent: 0 })

  const { data: subs } = await svc
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .in('user_id', targets)
  if (!subs || subs.length === 0) return NextResponse.json({ sent: 0 })

  const { data: sender } = await svc.from('customers').select('name, company_name').eq('user_id', b.sender_id).maybeSingle()
  const senderName = (sender?.name as string | null) || (sender?.company_name as string | null) || '회원'
  const title = thread.is_group ? thread.title || '단체 대화' : senderName
  const payload = JSON.stringify({
    title,
    body: thread.is_group ? `${senderName}: ${previewOf(b)}` : previewOf(b),
    url: `/dashboard/chat/${thread.id}`,
    tag: `chat-${thread.id}`,
  })

  let sent = 0
  const dead: string[] = []
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint as string, keys: { p256dh: s.p256dh as string, auth: s.auth as string } },
          payload,
          { TTL: 3600 }
        )
        sent += 1
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode
        // 404 / 410: the browser revoked this subscription, so forget it.
        if (code === 404 || code === 410) dead.push(s.id as string)
      }
    })
  )
  if (dead.length > 0) await svc.from('push_subscriptions').delete().in('id', dead)
  return NextResponse.json({ sent, removed: dead.length })
}
