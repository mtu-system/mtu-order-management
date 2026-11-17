import { requireRole } from '@/lib/auth'
import { loadCustomerPortal } from '@/lib/customer-portal'
import DashboardShell from '@/app/components/dashboard-shell'
import PageHeader from '@/app/components/page-header'
import { formatWib } from '../components/order-card'

export const dynamic = 'force-dynamic'

export default async function CustomerHistoryPage() {
  const user = await requireRole(['customer'])
  const data = await loadCustomerPortal(user.id)

  return (
    <DashboardShell user={user}>
      <PageHeader
        title="Riwayat Pengiriman"
        subtitle={data.company ? `${data.company} · 100 order selesai terakhir` : undefined}
      />

      {data.history.length === 0 ? (
        <div className="panel px-4 py-8 text-center text-[13.5px] text-slate-500">
          Belum ada pengiriman yang selesai.
        </div>
      ) : (
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-[720px] text-[13px]">
            <thead>
              <tr className="text-left">
                <th className="px-4 py-2">Tanggal order</th>
                <th className="px-4 py-2">PK / RFT</th>
                <th className="px-4 py-2">Trip</th>
                <th className="px-4 py-2">Unit</th>
                <th className="px-4 py-2">Driver</th>
                <th className="px-4 py-2">Selesai muat</th>
                <th className="px-4 py-2">Selesai bongkar</th>
              </tr>
            </thead>
            <tbody>
              {data.history.flatMap((order) =>
                order.units.map((unit, index) => (
                  <tr key={unit.id} className="border-t border-slate-100 align-top">
                    <td className="px-4 py-2 text-slate-600">
                      {index === 0 ? formatWib(order.createdAt, true) : ''}
                    </td>
                    <td className="px-4 py-2 font-medium text-slate-900">{index === 0 ? order.reference : ''}</td>
                    <td className="px-4 py-2 text-slate-600">{index === 0 ? order.trip || '-' : ''}</td>
                    <td className="px-4 py-2">
                      <div className="font-medium text-slate-900">{unit.plate || '-'}</div>
                      <div className="text-[12px] text-slate-500">{unit.vehicleType}</div>
                    </td>
                    <td className="px-4 py-2 text-slate-600">{unit.driverName || '-'}</td>
                    <td className="px-4 py-2 text-slate-600">{formatWib(unit.loadedAt, true) || '-'}</td>
                    <td className="px-4 py-2 text-slate-600">{formatWib(unit.unloadedAt, true) || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </DashboardShell>
  )
}
