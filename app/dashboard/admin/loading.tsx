// Shown at once when the admin tab is opened, while the server loads users and reports.
export default function AdminLoading() {
  return (
    <main className="container section" aria-busy="true" aria-label="관리자 대시보드 불러오는 중">
      <div className="skeleton" style={{ height: 28, width: 220, marginBottom: 16 }} aria-hidden="true" />
      <div className="skeleton" style={{ height: 120, marginBottom: 12 }} aria-hidden="true" />
      <div className="skeleton" style={{ height: 120, marginBottom: 12 }} aria-hidden="true" />
      <div className="skeleton" style={{ height: 120 }} aria-hidden="true" />
    </main>
  )
}
