import { Truck, Navigation, PackageCheck, Clock } from 'lucide-react'
import { requireRole } from '@/lib/auth'
import { loadCustomerPortal, STAGE_LABEL } from '@/lib/customer-portal'
import DashboardShell from '@/app/components/dashboard-shell'
import PageHeader from '@/app/components/page-header'
import StatCard from '@/app/components/stat-card'
import AutoRefresh from '@/app/components/auto-refresh'
import OrderCard, { STAGE_COLOR, formatWib } from './components/order-card'
import PortalMapClient from './components/portal-map-client'
import type { PortalMarker } from './components/portal-map'

export const dynamic = 'force-dynamic'

export default async function CustomerPortalPage() {
  const user = await requireRole(['customer'])
  const data = await loadCustomerPortal(user.id)

  if (!data.company) {
    return (
      <DashboardShell user={user}>
        <PageHeader title="Pengiriman Aktif" />
        <div className="panel px-4 py-6 text-[13.5px] text-slate-600">
          Akun Anda belum terhubung ke perusahaan. Silakan hubungi tim Mandiri Trans.
        </div>
      </DashboardShell>
    )
  }

  const units = data.active.flatMap((order) => order.units.map((unit) => ({ unit, order })))
  const onTheWay = units.filter(({ unit }) => unit.stage === 'on_the_way' || unit.stage === 'loaded').length
  const toLoading = units.filter(({ unit }) => unit.stage === 'to_loading').length
  const unloaded = units.filter(({ unit }) => unit.stage === 'unloaded' || unit.stage === 'complete').length

  const markers: PortalMarker[] = units
    .filter(({ unit }) => unit.position)
    .map(({ unit, order }) => ({
      id: unit.id,
      lat: unit.position!.lat,
      lng: unit.position!.lng,
      title: unit.plate || '-',
      subtitle: `${STAGE_LABEL[unit.stage]} · ${order.reference}${
        unit.eta ? ` · tiba ${formatWib(unit.eta, true)}` : ''
      }`,
      live: unit.position!.live,
      color: STAGE_COLOR[unit.stage],
    }))

  return (
    <DashboardShell user={user}>
      <AutoRefresh ms={60_000} />
      <PageHeader
        title="Pengiriman Aktif"
        subtitle={`${data.company} · diperbarui ${formatWib(data.fetchedAt)} WIB, otomatis tiap menit`}
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Unit aktif" value={units.length} icon={Truck} />
        <StatCard label="Menuju lokasi muat" value={toLoading} icon={Clock} tone="amber" />
        <StatCard label="Muat / dalam perjalanan" value={onTheWay} icon={Navigation} tone="blue" />
        <StatCard label="Sudah bongkar" value={unloaded} icon={PackageCheck} tone="green" />
      </div>

      {markers.length > 0 && (
        <section className="mb-5">
          <PortalMapClient markers={markers} />
          <p className="mt-1.5 text-[12px] text-slate-500">
            Posisi hanya ditampilkan selama unit menjalankan order Anda (menuju muat sampai selesai bongkar).
            Perkiraan tiba dihitung dari jarak dan kecepatan rata-rata, termasuk jam istirahat malam driver.
          </p>
        </section>
      )}

      {data.active.length === 0 ? (
        <div className="panel px-4 py-8 text-center text-[13.5px] text-slate-500">
          Tidak ada pengiriman yang sedang berjalan.
        </div>
      ) : (
        <div className="space-y-4">
          {data.active.map((order) => (
            <OrderCard key={order.id} order={order} />
          ))}
        </div>
      )}
    </DashboardShell>
  )
}
