'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { CONTRACT_FEATURE_ON } from '@/lib/contracts/flags'
import { PLANS, formatBytes, planOf, type PlanId } from '@/lib/plans'

// Settings tab: account and operator entries, plus sign-out.
export default function SettingsPage() {
  const router = useRouter()
  const supabase = createClient()
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [isAdmin, setIsAdmin] = useState(false)
  const [withdrawOpen, setWithdrawOpen] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [withdrawing, setWithdrawing] = useState(false)
  const [withdrawError, setWithdrawError] = useState<string | null>(null)
  const [plan, setPlan] = useState<PlanId>('free')
  const [usedBytes, setUsedBytes] = useState(0)
  const [catalogCount, setCatalogCount] = useState(0)
  const [bonusCatalogs, setBonusCatalogs] = useState(0)

  useEffect(() => {
    ;(async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      setEmail(user.email ?? '')
      const { data } = await supabase
        .from('customers')
        .select('name, is_admin')
        .eq('user_id', user.id)
        .maybeSingle()
      setName(data?.name ?? '')
      setIsAdmin(data?.is_admin === true)
      const { data: cust } = await supabase
        .from('customers')
        .select('plan, bonus_flipbooks')
        .eq('user_id', user.id)
        .maybeSingle()
      setPlan(planOf(cust?.plan))
      setBonusCatalogs(cust?.bonus_flipbooks ?? 0)
      const { data: books } = await supabase
        .from('flipbooks')
        .select('storage_bytes')
        .eq('user_id', user.id)
        .is('team_id', null)
      setCatalogCount(books?.length ?? 0)
      setUsedBytes((books ?? []).reduce((sum, b) => sum + Number(b.storage_bytes ?? 0), 0))
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleLogout = async () => {
    await supabase.auth.signOut()
    router.replace('/')
    router.refresh()
  }

  const handleWithdraw = async () => {
    if (confirmText !== '탈퇴' || withdrawing) return
    setWithdrawing(true)
    setWithdrawError(null)
    try {
      const res = await fetch('/api/account/delete', { method: 'POST' })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error ?? '탈퇴 처리에 실패했어요')
      }
      await supabase.auth.signOut()
      router.replace('/')
      router.refresh()
    } catch (e) {
      setWithdrawError(e instanceof Error ? e.message : '탈퇴 처리에 실패했어요')
      setWithdrawing(false)
    }
  }

  return (
    <main className="container section">
      <section className="panel" aria-labelledby="settings-title">
        <div className="panel-head">
          <h1 className="panel-title" id="settings-title">설정</h1>
        </div>

        <div className="info-box" style={{ marginBottom: 16 }}>
          <div className="info-label">계정</div>
          <div className="info-value">{name || '이름 미입력'}</div>
          <div className="info-label" style={{ marginTop: 8 }}>이메일</div>
          <div className="info-value truncate" style={{ fontWeight: 500 }}>{email || '-'}</div>
        </div>

        <section className="info-box" style={{ marginBottom: 16 }} aria-labelledby="plan-title">
          <div className="info-label" id="plan-title">내 요금제</div>
          <div className="info-value">{PLANS[plan].label}</div>
          <div className="info-label" style={{ marginTop: 8 }}>카탈로그</div>
          <div className="info-value">
            {catalogCount} / {PLANS[plan].catalogs === null ? '무제한' : PLANS[plan].catalogs + bonusCatalogs}개
          </div>
          <div className="info-label" style={{ marginTop: 8 }}>저장 용량</div>
          <div className="info-value">
            {formatBytes(usedBytes)} / {formatBytes(PLANS[plan].storageBytes)}
          </div>
          <div className="info-label" style={{ marginTop: 8 }}>카탈로그당 최대 쪽수</div>
          <div className="info-value">{PLANS[plan].maxPages}쪽</div>

          <details style={{ marginTop: 12 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>요금제 비교 (결제 준비 중, 안내용)</summary>
            <table style={{ width: '100%', marginTop: 8, fontSize: 13, borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', padding: '4px 2px' }}>구분</th>
                  {(['free', 'starter', 'pro', 'team'] as PlanId[]).map((id) => (
                    <th key={id} style={{ textAlign: 'left', padding: '4px 2px' }}>{PLANS[id].label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ padding: '4px 2px' }}>카탈로그</td>
                  {(['free', 'starter', 'pro', 'team'] as PlanId[]).map((id) => (
                    <td key={id} style={{ padding: '4px 2px' }}>{PLANS[id].catalogs === null ? '무제한' : `${PLANS[id].catalogs}개`}</td>
                  ))}
                </tr>
                <tr>
                  <td style={{ padding: '4px 2px' }}>저장 용량</td>
                  {(['free', 'starter', 'pro', 'team'] as PlanId[]).map((id) => (
                    <td key={id} style={{ padding: '4px 2px' }}>{formatBytes(PLANS[id].storageBytes)}</td>
                  ))}
                </tr>
                <tr>
                  <td style={{ padding: '4px 2px' }}>최대 쪽수</td>
                  {(['free', 'starter', 'pro', 'team'] as PlanId[]).map((id) => (
                    <td key={id} style={{ padding: '4px 2px' }}>{PLANS[id].maxPages}쪽</td>
                  ))}
                </tr>
                <tr>
                  <td style={{ padding: '4px 2px' }}>월 요금</td>
                  {(['free', 'starter', 'pro', 'team'] as PlanId[]).map((id) => (
                    <td key={id} style={{ padding: '4px 2px' }}>{PLANS[id].priceWon === 0 ? '0원' : `${PLANS[id].priceWon.toLocaleString('ko-KR')}원`}</td>
                  ))}
                </tr>
              </tbody>
            </table>
            <p style={{ fontSize: 12, color: '#666', marginTop: 8 }}>
              팀 요금은 5명 포함, 추가 1명당 9,900원입니다. 결제 기능은 준비 중이라 지금은 무료 플랜으로 이용하실 수 있어요.
            </p>
          </details>
        </section>

        <nav className="menu-list" aria-label="설정 메뉴">
          <Link className="menu-item" href="/dashboard/profile">
            <span>👤 내 정보</span>
            <span aria-hidden="true">›</span>
          </Link>
          <Link className="menu-item" href="/dashboard/referral">
            <span>🎁 친구 추천</span>
            <span aria-hidden="true">›</span>
          </Link>
          <Link className="menu-item" href="/dashboard/address-book">
            <span>📇 주소록 가져오기</span>
            <span aria-hidden="true">›</span>
          </Link>
          <Link className="menu-item" href="/dashboard/team">
            <span>👥 팀</span>
            <span aria-hidden="true">›</span>
          </Link>
          {CONTRACT_FEATURE_ON && (
            <Link className="menu-item" href="/dashboard/contracts">
              <span>📝 계약서</span>
              <span aria-hidden="true">›</span>
            </Link>
          )}
          <Link className="menu-item" href="/dashboard/pipeline">
            <span>📋 고객 파이프라인</span>
            <span aria-hidden="true">›</span>
          </Link>
          <Link className="menu-item" href="/dashboard/deals">
            <span>💼 거래 기록</span>
            <span aria-hidden="true">›</span>
          </Link>
          {/* 외부 연동 (웹훅): hidden for now. The page at /dashboard/integrations is kept. */}
          {isAdmin && (
            <Link className="menu-item" href="/dashboard/admin">
              <span>🛠 관리자 보드</span>
              <span aria-hidden="true">›</span>
            </Link>
          )}
        </nav>

        <button type="button" className="btn btn-danger btn-block" style={{ marginTop: 20 }} onClick={handleLogout}>
          로그아웃
        </button>

        <div style={{ marginTop: 28, borderTop: '1px solid var(--line, #eee)', paddingTop: 16 }}>
          {!withdrawOpen ? (
            <button type="button" className="btn btn-ghost btn-block" onClick={() => setWithdrawOpen(true)}>
              회원 탈퇴
            </button>
          ) : (
            <div className="form-stack">
              <div className="notice notice-error">
                탈퇴하면 모든 카탈로그, 공유 링크, 조회 통계가 삭제되고 되돌릴 수 없어요.
              </div>
              <label className="field">
                <span className="field-label">탈퇴하려면 아래 칸에 &quot;탈퇴&quot;라고 입력해 주세요</span>
                <input
                  className="input"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  disabled={withdrawing}
                  autoComplete="off"
                />
              </label>
              {withdrawError && <div className="notice notice-error" role="alert">{withdrawError}</div>}
              <button
                type="button"
                className="btn btn-danger btn-block"
                disabled={confirmText !== '탈퇴' || withdrawing}
                onClick={handleWithdraw}
              >
                {withdrawing ? '탈퇴 처리 중...' : '탈퇴하고 모든 데이터 삭제'}
              </button>
            </div>
          )}
        </div>
      </section>
    </main>
  )
}
