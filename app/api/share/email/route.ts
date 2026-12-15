// Sends one catalog link by email to addresses the owner typed in (share sheet).
// The mail has a real button to the catalog, so it opens with one tap on phones.
import 'server-only'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { SITE_NAME, SITE_URL } from '@/lib/site'
import { sendEmails } from '@/lib/notify/send'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_TO = 20

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}

export async function POST(req: Request) {
  if (!process.env.RESEND_API_KEY || !process.env.NOTIFY_FROM_EMAIL) {
    return NextResponse.json({ error: '이메일 발송을 아직 준비 중이에요' }, { status: 503 })
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: '로그인이 필요해요' }, { status: 401 })

  const body = (await req.json().catch(() => null)) as { flipbook_id?: string; to?: string; message?: string } | null
  const flipbookId = body?.flipbook_id ?? ''
  const message = (body?.message ?? '').trim().slice(0, 500)

  const { data: book } = await supabase
    .from('flipbooks')
    .select('id, title, slug, user_id')
    .eq('id', flipbookId)
    .maybeSingle()
  if (!book || book.user_id !== user.id) {
    return NextResponse.json({ error: '카탈로그를 찾을 수 없어요' }, { status: 404 })
  }

  const typed = (body?.to ?? '')
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  const unique = [...new Set(typed)]
  const invalid = unique.filter((a) => !EMAIL_RE.test(a))
  if (invalid.length > 0) {
    return NextResponse.json({ error: `이메일 형식이 맞지 않아요: ${invalid.slice(0, 3).join(', ')}` }, { status: 400 })
  }
  if (unique.length === 0) return NextResponse.json({ error: '받는 사람 이메일을 입력해 주세요' }, { status: 400 })
  if (unique.length > MAX_TO) {
    return NextResponse.json({ error: `한 번에 ${MAX_TO}명까지 보낼 수 있어요` }, { status: 400 })
  }

  const link = `${SITE_URL}/b/${book.slug}?src=mail`
  const subject = `[카탈로그톡] ${book.title}`
  const html =
    `<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.7;color:#111;max-width:520px">` +
    (message ? `<p style="white-space:pre-line">${esc(message)}</p>` : '') +
    `<p style="margin:20px 0"><a href="${link}" style="display:inline-block;background:#33487a;color:#ffe500;` +
    `text-decoration:none;font-weight:700;padding:14px 22px;border-radius:10px">${esc(book.title)} 보기</a></p>` +
    `<p style="font-size:13px;color:#555">버튼이 안 열리면 이 주소를 눌러 주세요: <a href="${link}" style="color:#1a56db">${link}</a></p>` +
    `<hr style="border:none;border-top:1px solid #eee;margin:24px 0">` +
    `<p style="font-size:12px;color:#777">${esc(SITE_NAME)}으로 보낸 카탈로그 메일이에요.</p></div>`

  const result = await sendEmails(unique.map((to) => ({ to, subject, html })))
  if (result.ok === 0) {
    return NextResponse.json({ error: '메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요' }, { status: 502 })
  }
  return NextResponse.json({ ok: result.ok, failed: result.failed })
}
