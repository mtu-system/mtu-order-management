import { Phone, Navigation, Clock } from 'lucide-react'
import { STAGE_LABEL, type PortalOrder, type PortalStage, type PortalUnit } from '@/lib/customer-portal'

export const STAGE_COLOR: Record<PortalStage, string> = {
  preparing: '#94a3b8',
  to_loading: '#d97706',
  loaded: '#2563eb',
  on_the_way: '#082868',
  unloaded: '#059669',
  complete: '#059669',
}

const STAGE_BADGE: Record<PortalStage, string> = {
  preparing: 'bg-slate-100 text-slate-600',
  to_loading: 'bg-amber-50 text-amber-700',
  loaded: 'bg-blue-50 text-blue-700',
  on_the_way: 'bg-[#082868]/10 text-[#082868]',
  unloaded: 'bg-emerald-50 text-emerald-700',
  complete: 'bg-emerald-50 text-emerald-700',
}

const STEPS: { stage: PortalStage; label: string }[] = [
  { stage: 'to_loading', label: 'Menuju muat' },
  { stage: 'loaded', label: 'Muat' },
  { stage: 'on_the_way', label: 'Jalan' },
  { stage: 'unloaded', label: 'Bongkar' },
]
const STEP_INDEX: Record<PortalStage, number> = {
  preparing: -1,
  to_loading: 0,
  loaded: 1,
  on_the_way: 2,
  unloaded: 3,
  complete: 3,
}

const WIB = 'Asia/Jakarta'

export function formatWib(value: string | null, withDate = false) {
  if (!value) return null
  const date = new Date(value.includes('T') || value.endsWith('Z') ? value : value.replace(' ', 'T') + 'Z')
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleString('id-ID', {
    timeZone: WIB,
    hour: '2-digit',
    minute: '2-digit',
    ...(withDate ? { day: 'numeric', month: 'short' } : {}),
  })
}

export function StageBadge({ stage }: { stage: PortalStage }) {
  return (
    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[12px] font-semibold ${STAGE_BADGE[stage]}`}>
      {STAGE_LABEL[stage]}
    </span>
  )
}

function Steps({ stage }: { stage: PortalStage }) {
  const current = STEP_INDEX[stage]
  return (
    <div className="flex items-center gap-1" aria-label={`Tahap: ${STAGE_LABEL[stage]}`}>
      {STEPS.map((step, index) => (
        <div key={step.stage} className="flex items-center gap-1">
          <span
            title={step.label}
            className={`h-1.5 w-7 rounded-full ${index <= current ? 'bg-[#082868]' : 'bg-slate-200'}`}
          />
        </div>
      ))}
    </div>
  )
}

function UnitRow({ unit }: { unit: PortalUnit }) {
  const times = [
    unit.loadedAt && `Muat ${formatWib(unit.loadedAt, true)}`,
    unit.departedAt && `Jalan ${formatWib(unit.departedAt, true)}`,
    unit.unloadedAt && `Bongkar ${formatWib(unit.unloadedAt, true)}`,
  ].filter(Boolean)

  return (
    <div className="grid gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.2fr)] sm:items-center">
      <div className="min-w-0">
        <div className="font-semibold text-slate-900">{unit.plate || 'Plat belum diisi'}</div>
        <div className="text-[12.5px] text-slate-500">{unit.vehicleType || '-'}</div>
      </div>

      <div className="min-w-0 text-[13px]">
        {unit.driverName ? (
          <>
            <div className="truncate text-slate-800">{unit.driverName}</div>
            {unit.driverPhone && (
              <a
                href={`tel:${unit.driverPhone.replace(/[^\d+]/g, '')}`}
                className="inline-flex items-center gap-1 text-[#082868] hover:underline"
              >
                <Phone className="h-3.5 w-3.5" />
                {unit.driverPhone}
              </a>
            )}
          </>
        ) : (
          <span className="text-slate-400">Driver belum ditentukan</span>
        )}
      </div>

      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <StageBadge stage={unit.stage} />
          <Steps stage={unit.stage} />
        </div>
        {unit.eta && (
          <div className="flex items-center gap-1 text-[12.5px] font-medium text-slate-800">
            <Clock className="h-3.5 w-3.5 text-slate-500" />
            Perkiraan tiba {formatWib(unit.eta, true)}
            {unit.destination && <span className="font-normal text-slate-500">di {unit.destination}</span>}
            {unit.distKm !== null && <span className="font-normal text-slate-500">· {unit.distKm} km</span>}
          </div>
        )}
        {!unit.eta && unit.destination && (
          <div className="text-[12.5px] text-slate-500">Tujuan: {unit.destination}</div>
        )}
        {unit.position && (
          <div className="flex items-center gap-1 text-[12px] text-slate-500">
            <Navigation className="h-3 w-3" />
            {unit.position.live
              ? unit.position.speed >= 5
                ? `Bergerak ${Math.round(unit.position.speed)} km/jam`
                : 'Berhenti'
              : `Posisi terakhir ${formatWib(unit.position.gpsTime, true) || '-'}`}
          </div>
        )}
        {['to_loading', 'loaded', 'on_the_way'].includes(unit.stage) && !unit.gpsAvailable && (
          <div className="text-[12px] text-slate-400">Posisi GPS tidak tersedia</div>
        )}
        {times.length > 0 && <div className="text-[12px] text-slate-500">{times.join(' · ')}</div>}
      </div>
    </div>
  )
}

export default function OrderCard({ order }: { order: PortalOrder }) {
  return (
    <section className="panel overflow-hidden">
      <header className="panel-header flex-wrap">
        <div className="min-w-0">
          <div className="panel-title">{order.reference}</div>
          <div className="text-[12.5px] text-slate-500">
            {order.trip || '-'} · dibuat {formatWib(order.createdAt, true)}
          </div>
        </div>
        <span className="text-[12.5px] text-slate-500">
          {order.units.length} / {order.quantity ?? order.units.length} unit
        </span>
      </header>
      {order.units.length === 0 ? (
        <p className="px-4 py-4 text-[13px] text-slate-500">Unit sedang disiapkan oleh tim kami.</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {order.units.map((unit) => (
            <UnitRow key={unit.id} unit={unit} />
          ))}
        </div>
      )}
    </section>
  )
}
