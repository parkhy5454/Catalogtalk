'use client'
// Plan and usage card: shown on 내 정보 (profile). Reads the owner's plan and catalog storage.
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { PLANS, formatBytes, planOf, type PlanId } from '@/lib/plans'

export default function PlanCard() {
  const supabase = createClient()
  const [plan, setPlan] = useState<PlanId>('free')
  const [usedBytes, setUsedBytes] = useState(0)
  const [catalogCount, setCatalogCount] = useState(0)
  const [bonusCatalogs, setBonusCatalogs] = useState(0)

  useEffect(() => {
    ;(async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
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

  return (
    <div style={{ marginBottom: 16 }}>
      <section className="info-box" style={{ marginBottom: 16 }} aria-labelledby="plan-title">
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px 16px' }}>
          <div>
            <div className="info-label" id="plan-title">내 요금제</div>
            <div className="info-value">{PLANS[plan].label}</div>
          </div>
          <div>
            <div className="info-label">카탈로그</div>
            <div className="info-value">
              {catalogCount} / {PLANS[plan].catalogs === null ? '무제한' : PLANS[plan].catalogs + bonusCatalogs}개
            </div>
          </div>
          <div>
            <div className="info-label">저장 용량</div>
            <div className="info-value">
              {formatBytes(usedBytes)} / {formatBytes(PLANS[plan].storageBytes)}
            </div>
          </div>
          <div>
            <div className="info-label">카탈로그당 최대 쪽수</div>
            <div className="info-value">{PLANS[plan].maxPages}쪽</div>
          </div>
        </div>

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
    </div>
  )
}
