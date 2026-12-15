// Browser-side helpers for creating and (re)converting flipbooks.
// Everything here runs with the signed-in user's session, so RLS applies.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { RenderResult } from '@/lib/flipbook/convert'
import { PRIVATE_BUCKET, PRIVATE_PREFIX, PUBLIC_BUCKET, isPrivateRef, privatePathOf } from '@/lib/flipbook/storage'

export const BUCKET = PUBLIC_BUCKET
export const MAX_PDF_BYTES = 50 * 1024 * 1024 // applies to every supported source file

export type SourceKind = 'pdf' | 'docx'
const SOURCE_MIME: Record<SourceKind, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

/** Which converter a file needs, or null if it is not supported (HWP must be saved as PDF first). */
export function sourceKindOf(name: string): SourceKind | null {
  if (/\.pdf$/i.test(name)) return 'pdf'
  if (/\.docx$/i.test(name)) return 'docx'
  return null
}
const UPLOAD_CONCURRENCY = 4
const ASSET_CACHE = '31536000' // 1 year: asset paths are unique per slug + page

export type FlipbookRow = {
  id: string
  title: string
  slug: string
  pdf_url: string | null
  thumb_url: string | null
  page_count: number
  views: number
  created_at: string
  is_public: boolean
  folder_id: string | null
  has_password?: boolean // UI only; the hash itself never reaches the browser
  expires_at?: string | null
}

export function makeSlug(): string {
  // catalog-{timestamp}-{random}: ASCII only, so it is safe in URLs and never collides in practice.
  return `catalog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
}

function pageName(pageNo: number, ext: string) {
  return `p-${String(pageNo).padStart(4, '0')}.${ext}`
}

export function publicUrl(supabase: SupabaseClient, path: string): string {
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
}

/** Run async tasks with a fixed concurrency limit (keeps phones from stalling on many uploads). */
async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      await fn(items[i])
    }
  })
  await Promise.all(workers)
}

type Pages = { pageNo: number; blob: Blob; ext: 'webp' | 'jpg' }[]
type Render = (buf: ArrayBuffer, onPage: (d: number, t: number) => void) => Promise<RenderResult>

/** Upload the JPEG thumbnail used by OpenGraph / Kakao previews. Returns its public URL. */
async function uploadThumb(supabase: SupabaseClient, slug: string, blob: Blob) {
  const path = `${slug}/thumb.jpg`
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, {
    contentType: 'image/jpeg',
    cacheControl: ASSET_CACHE,
    upsert: true,
  })
  if (error) throw new Error(`썸네일 업로드 실패: ${error.message}`)
  return publicUrl(supabase, path)
}

/** Upload rendered page images to the private bucket. Returns stored references in page order. */
// upsert=true is only for re-converting an existing catalog. Upsert also needs a read permission,
// which new catalogs do not have yet (their database row is created after the pages).
async function uploadPages(supabase: SupabaseClient, slug: string, pages: Pages, onProgress?: (done: number, total: number) => void, upsert = true) {
  const urls: Record<number, string> = {}
  let done = 0
  await mapLimit(pages, UPLOAD_CONCURRENCY, async (p) => {
    const path = `${slug}/${pageName(p.pageNo, p.ext)}`
    const { error } = await supabase.storage.from(PRIVATE_BUCKET).upload(path, p.blob, {
      contentType: p.ext === 'webp' ? 'image/webp' : 'image/jpeg',
      cacheControl: ASSET_CACHE,
      upsert,
    })
    if (error) throw new Error(`페이지 ${p.pageNo} 업로드 실패: ${error.message}`)
    urls[p.pageNo] = PRIVATE_PREFIX + path
    done++
    onProgress?.(done, pages.length)
  })
  return pages.map((p) => ({ pageNo: p.pageNo, url: urls[p.pageNo] }))
}

async function insertPages(supabase: SupabaseClient, flipbookId: string, pages: { pageNo: number; url: string }[]) {
  const CHUNK = 100
  for (let i = 0; i < pages.length; i += CHUNK) {
    const rows = pages.slice(i, i + CHUNK).map((p) => ({
      flipbook_id: flipbookId,
      page_no: p.pageNo,
      image_url: p.url,
    }))
    const { error } = await supabase.from('flipbook_pages').upsert(rows, { onConflict: 'flipbook_id,page_no' })
    if (error) throw error
  }
}

/** Convert a brand-new PDF into a flipbook (pages + thumbnail + DB rows). */
export async function createFlipbook(
  supabase: SupabaseClient,
  opts: { userId: string; title: string; file: File; folderId?: string | null },
  render: Render,
  onStatus: (text: string, progress: number) => void
): Promise<FlipbookRow> {
  const kind = sourceKindOf(opts.file.name)
  if (!kind) throw new Error('PDF 또는 Word(.docx) 파일만 올릴 수 있어요')
  const slug = makeSlug()
  const buf = await opts.file.arrayBuffer()

  onStatus('페이지를 이미지로 변환하는 중...', 0)
  const { numPages, pages, thumbJpg } = await render(buf.slice(0), (d, t) => onStatus(`페이지 변환 중 ${d} / ${t}`, d / t * 0.4))

  onStatus('원본 파일 저장 중...', 0.42)
  // The original is public like the page images, but its file name carries an unguessable token,
  // so the address cannot be guessed from the catalog link.
  const originalPath = `${slug}/original-${crypto.randomUUID().replace(/-/g, '')}.${kind}`
  const { error: srcErr } = await supabase.storage.from(PRIVATE_BUCKET).upload(originalPath, opts.file, {
    contentType: SOURCE_MIME[kind],
    cacheControl: ASSET_CACHE,
    upsert: false,
  })
  if (srcErr) throw new Error(`원본 파일 업로드 실패: ${srcErr.message}`)

  onStatus('페이지 이미지 업로드 중...', 0.45)
  const uploaded = await uploadPages(supabase, slug, pages, (d, t) =>
    onStatus(`이미지 업로드 중 ${d} / ${t}`, 0.45 + (d / t) * 0.45), false)

  onStatus('저장 중...', 0.95)
  const pdfUrl = PRIVATE_PREFIX + originalPath
  const thumbUrl = await uploadThumb(supabase, slug, thumbJpg)

  // Storage used by this catalog (original + page images + thumbnail), checked by the plan limit trigger.
  const storageBytes = opts.file.size + thumbJpg.size + pages.reduce((sum, p) => sum + p.blob.size, 0)

  const { data: fb, error } = await supabase
    .from('flipbooks')
    .insert({
      user_id: opts.userId,
      title: opts.title,
      slug,
      pdf_url: pdfUrl,
      thumb_url: thumbUrl,
      page_count: numPages,
      folder_id: opts.folderId ?? null,
      storage_bytes: storageBytes,
    })
    .select('id, title, slug, pdf_url, thumb_url, page_count, views, created_at, folder_id, is_public')
    .single()
  if (error) {
    // Plan limit (or any insert failure): remove the files already uploaded so nothing is orphaned.
    const orphans = [originalPath, ...uploaded.map((u) => u.url.replace(PRIVATE_PREFIX, ''))]
    await supabase.storage.from(PRIVATE_BUCKET).remove(orphans).catch(() => undefined)
    await supabase.storage.from(PUBLIC_BUCKET).remove([`${slug}/thumb.jpg`]).catch(() => undefined)
    throw error
  }

  try {
    await insertPages(supabase, fb.id, uploaded)
  } catch (e) {
    // Roll back so the list never shows a flipbook without pages.
    await supabase.from('flipbooks').delete().eq('id', fb.id)
    throw e
  }

  onStatus('완료!', 1)
  return fb as FlipbookRow
}

/** Build mobile page images for an older catalog that only has its original PDF. */
export async function convertExisting(
  supabase: SupabaseClient,
  fb: FlipbookRow,
  render: Render,
  onStatus: (text: string, progress: number) => void
): Promise<void> {
  if (!fb.pdf_url) throw new Error('원본 PDF 주소가 없어요')
  onStatus('원본 PDF 불러오는 중...', 0)
  let sourceUrl = fb.pdf_url
  if (isPrivateRef(fb.pdf_url)) {
    const { data, error } = await supabase.storage
      .from(PRIVATE_BUCKET)
      .createSignedUrl(privatePathOf(fb.pdf_url), 300)
    if (error || !data) throw new Error('원본 PDF를 불러오지 못했어요')
    sourceUrl = data.signedUrl
  }
  const res = await fetch(sourceUrl)
  if (!res.ok) throw new Error('원본 PDF를 불러오지 못했어요')
  const buf = await res.arrayBuffer()

  const { numPages, pages, thumbJpg } = await render(buf, (d, t) => onStatus(`페이지 변환 중 ${d} / ${t}`, d / t * 0.5))
  // Storage folder = row id (ASCII UUID). Legacy slugs can contain Korean, and Supabase
  // Storage rejects such object keys with 400. The public slug (URL) stays unchanged.
  const folder = fb.id
  const uploaded = await uploadPages(supabase, folder, pages, (d, t) =>
    onStatus(`이미지 업로드 중 ${d} / ${t}`, 0.5 + (d / t) * 0.45)
  )
  const thumbUrl = await uploadThumb(supabase, folder, thumbJpg)

  await insertPages(supabase, fb.id, uploaded)
  const { error } = await supabase
    .from('flipbooks')
    .update({ page_count: numPages, thumb_url: thumbUrl })
    .eq('id', fb.id)
  if (error) throw error
  onStatus('완료!', 1)
}

/** Storage path (inside the bucket) for a public URL created by publicUrl(). */
function pathFromPublicUrl(url: string | null): string | null {
  if (!url) return null
  const marker = `/${BUCKET}/`
  const i = url.indexOf(marker)
  if (i < 0) return null
  try {
    return decodeURIComponent(url.slice(i + marker.length).split('?')[0])
  } catch {
    return null
  }
}

/** List every file under a folder in the bucket (best effort). */
async function listFolder(supabase: SupabaseClient, folder: string, bucket: string): Promise<string[]> {
  const { data, error } = await supabase.storage.from(bucket).list(folder, { limit: 1000 })
  if (error || !data) return []
  return data.filter((f) => f.name && f.id !== null).map((f) => `${folder}/${f.name}`)
}

/**
 * Delete a flipbook: its database row (pages and view logs cascade) and its files in storage.
 * The DB delete is authoritative; storage cleanup is best effort so a leftover file
 * never blocks removing the catalog from the list.
 */
export async function deleteFlipbook(supabase: SupabaseClient, fb: FlipbookRow): Promise<void> {
  const { error } = await supabase.from('flipbooks').delete().eq('id', fb.id)
  if (error) throw error

  // Private files (new catalogs) and public files (thumbnails, legacy catalogs).
  for (const bucket of [PRIVATE_BUCKET, PUBLIC_BUCKET]) {
    const paths: string[] = []
    for (const folder of [fb.slug, fb.id]) {
      paths.push(...(await listFolder(supabase, folder, bucket)))
    }
    if (bucket === PRIVATE_BUCKET && isPrivateRef(fb.pdf_url)) paths.push(privatePathOf(fb.pdf_url))
    if (bucket === PUBLIC_BUCKET) {
      const legacy = pathFromPublicUrl(fb.pdf_url) // legacy PDFs sit at the bucket root
      if (legacy) paths.push(legacy)
    }
    const unique = paths.filter((p, i) => paths.indexOf(p) === i)
    if (unique.length > 0) {
      await supabase.storage.from(bucket).remove(unique).catch(() => undefined)
    }
  }
}

/**
 * Move an older catalog (public files) into the private bucket: re-render its pages there,
 * copy the original, then remove the public copies. Run by the owner from My Book.
 */
export async function migrateToPrivate(
  supabase: SupabaseClient,
  fb: FlipbookRow,
  render: Render,
  onStatus: (text: string, progress: number) => void
): Promise<void> {
  if (!fb.pdf_url || isPrivateRef(fb.pdf_url)) return
  const oldUrl = fb.pdf_url
  const kind: SourceKind = /\.docx(\?|$)/i.test(oldUrl) ? 'docx' : 'pdf'

  // 1. Read the original first, while the public copy still exists.
  onStatus('원본 확인 중...', 0)
  const res = await fetch(oldUrl)
  if (!res.ok) throw new Error('원본 파일을 불러오지 못했어요')
  const original = await res.blob()

  // 2. Pages and thumbnail into the private bucket (convertExisting updates the page rows).
  await convertExisting(supabase, fb, render, (text, p) => onStatus(text, p * 0.9))

  // 3. Copy the original into the private bucket and point the catalog at it.
  onStatus('원본 옮기는 중...', 0.92)
  const path = `${fb.id}/original-${crypto.randomUUID().replace(/-/g, '')}.${kind}`
  const { error: upErr } = await supabase.storage.from(PRIVATE_BUCKET).upload(path, new Blob([original], { type: SOURCE_MIME[kind] }), {
    contentType: SOURCE_MIME[kind],
    cacheControl: ASSET_CACHE,
    upsert: false,
  })
  if (upErr) throw new Error(`원본 옮기기 실패: ${upErr.message}`)
  const { error: updErr } = await supabase.from('flipbooks').update({ pdf_url: PRIVATE_PREFIX + path }).eq('id', fb.id)
  if (updErr) throw updErr

  // 4. Remove public copies: the old slug folder and the legacy root-level original.
  onStatus('이전 공개 파일 정리 중...', 0.97)
  const paths = await listFolder(supabase, fb.slug, PUBLIC_BUCKET)
  const legacy = pathFromPublicUrl(oldUrl)
  if (legacy) paths.push(legacy)
  const unique = paths.filter((p, i) => paths.indexOf(p) === i)
  if (unique.length > 0) {
    await supabase.storage.from(PUBLIC_BUCKET).remove(unique).catch(() => undefined)
  }
  onStatus('완료!', 1)
}
