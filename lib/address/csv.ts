// Parse a BizCard (or any) CSV export and map its columns to address book rows.

export type AddressRow = {
  name: string
  company: string | null
  department: string | null
  title: string | null
  email: string | null
  phone: string | null
  extra: Record<string, string>
}

/** Minimal RFC 4180 parser: quoted fields, doubled quotes, CRLF/LF, optional BOM. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '')
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++ } else quoted = false
      } else field += ch
    } else if (ch === '"') {
      quoted = true
    } else if (ch === ',') {
      row.push(field); field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(field); field = ''
      if (row.some((c) => c.trim() !== '')) rows.push(row)
      row = []
    } else {
      field += ch
    }
  }
  row.push(field)
  if (row.some((c) => c.trim() !== '')) rows.push(row)
  return rows
}

// Korean and English header names -> our fields.
const FIELD_MAP: Record<string, keyof Omit<AddressRow, 'extra'>> = {
  이름: 'name', name: 'name',
  회사명: 'company', 회사: 'company', company: 'company',
  부서: 'department', department: 'department',
  직책: 'title', title: 'title',
  이메일: 'email', email: 'email',
  핸드폰: 'phone', 휴대폰: 'phone', 연락처: 'phone', 전화번호: 'phone', phone: 'phone', mobile: 'phone',
}

const normalizeEmail = (v: string) => v.trim().toLowerCase()
const clean = (v: string | undefined) => (v ?? '').trim() || null

export function mapRows(table: string[][]): { rows: AddressRow[]; skippedNoName: number; detectedFields: string[] } {
  if (table.length < 2) return { rows: [], skippedNoName: 0, detectedFields: [] }
  const headers = table[0].map((h) => h.trim())
  const idx: Partial<Record<keyof Omit<AddressRow, 'extra'>, number>> = {}
  const extraCols: { i: number; label: string }[] = []
  headers.forEach((h, i) => {
    const key = FIELD_MAP[h] ?? FIELD_MAP[h.toLowerCase()]
    if (key) { if (idx[key] === undefined) idx[key] = i }
    else if (h) extraCols.push({ i, label: h })
  })
  const get = (r: string[], key: keyof Omit<AddressRow, 'extra'>) => (idx[key] === undefined ? undefined : r[idx[key]!])

  const rows: AddressRow[] = []
  let skippedNoName = 0
  for (const r of table.slice(1)) {
    const name = (get(r, 'name') ?? '').trim()
    if (!name) { skippedNoName++; continue }
    const extra: Record<string, string> = {}
    for (const c of extraCols) {
      const v = (r[c.i] ?? '').trim()
      if (v) extra[c.label] = v
    }
    const email = clean(get(r, 'email'))
    rows.push({
      name: name.slice(0, 60),
      company: clean(get(r, 'company')),
      department: clean(get(r, 'department')),
      title: clean(get(r, 'title')),
      email: email ? normalizeEmail(email) : null,
      phone: clean(get(r, 'phone')),
      extra,
    })
  }
  return { rows, skippedNoName, detectedFields: Object.keys(idx) }
}
