// Saves or removes this browser's push subscription for the signed-in user.
import 'server-only'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'

export const runtime = 'nodejs'

type Sub = { endpoint?: string; keys?: { p256dh?: string; auth?: string } }

export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'login required' }, { status: 401 })

  const body = (await req.json().catch(() => null)) as { subscription?: Sub } | null
  const sub = body?.subscription
  const endpoint = sub?.endpoint
  const p256dh = sub?.keys?.p256dh
  const auth = sub?.keys?.auth
  if (!endpoint || !p256dh || !auth || endpoint.length > 2000) {
    return NextResponse.json({ error: 'bad subscription' }, { status: 400 })
  }

  // Service role: the same browser may have been used by another account before.
  const svc = createServiceClient()
  const { error } = await svc.from('push_subscriptions').upsert(
    {
      user_id: user.id,
      endpoint,
      p256dh,
      auth,
      user_agent: (req.headers.get('user-agent') ?? '').slice(0, 300),
    },
    { onConflict: 'endpoint' }
  )
  if (error) return NextResponse.json({ error: '저장하지 못했어요' }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'login required' }, { status: 401 })

  const body = (await req.json().catch(() => null)) as { endpoint?: string } | null
  if (!body?.endpoint) return NextResponse.json({ error: 'bad request' }, { status: 400 })

  const { error } = await supabase
    .from('push_subscriptions')
    .delete()
    .eq('user_id', user.id)
    .eq('endpoint', body.endpoint)
  if (error) return NextResponse.json({ error: '해제하지 못했어요' }, { status: 500 })
  return NextResponse.json({ ok: true })
}
