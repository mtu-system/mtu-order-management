'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { useToast } from '@/app/components/toast-provider'
import { useConfirm } from '@/app/components/confirm-dialog-provider'
import {
  RefreshCw,
  Ban,
  Building2,
  Loader2,
  AlertTriangle,
} from 'lucide-react'
import { logOrderHistory, logUnitHistory } from '@/lib/history'
import { syncOrderStatus } from '@/lib/sync-order-status'
import { upperValue } from '@/lib/upper-value'
import DriverAutocomplete from './driver-autocomplete'

type FailedUnitResolutionProps = {
  truck: {
    id: string
    order_id: string
    vehicle_type: string
    plate_number: string | null
    driver_name: string | null
    driver_phone: string | null
  }
}
type Mode = null | 'replace'

export default function FailedUnitResolution({
  truck,
}: FailedUnitResolutionProps) {
  const router = useRouter()
  const supabase = createClient()
  const toast = useToast()
  const confirm = useConfirm()

  const [mode, setMode] = useState<Mode>(null)
    const [plateNumber, setPlateNumber] = useState('')
  const [driverName, setDriverName] = useState('')
  const [driverPhone, setDriverPhone] = useState('')
  const [saving, setSaving] = useState(false)

   async function getHseReason() {
    const { data: inspection } = await supabase
      .from('inspections')
      .select('notes')
      .eq('truck_id', truck.id)
      .maybeSingle()

    const notes = inspection?.notes?.trim()

    return notes
      ? `Alasan HSE: ${notes}`
      : 'Alasan HSE: tidak ada catatan.'
  }

  // Tulis ulang snapshot alokasi terbaru dengan jumlah internal/vendor
  // yang sudah disesuaikan -- supaya form "Detail Unit Internal" di
  // halaman detail order tidak lagi minta isi unit yang sebenarnya
  // sudah dialihkan ke Vendor atau dibatalkan.
  async function adjustAllocationLog(
    vehicleType: string,
    delta: { internal?: number; vendor?: number }
  ) {
    const { data: latestLog } = await supabase
      .from('activity_logs')
      .select('new_value')
      .eq('order_id', truck.order_id)
      .eq('action', 'UNIT_ALLOCATION')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    let allocations: {
      vehicle_type: string
      internal: number
      vendor: number
      unavailable: number
    }[] = []

    if (latestLog?.new_value) {
      try {
        const parsed =
          typeof latestLog.new_value === 'string'
            ? JSON.parse(latestLog.new_value)
            : latestLog.new_value

        if (Array.isArray(parsed)) {
          allocations = parsed.map((item: any) => ({
            vehicle_type: String(item.vehicle_type || ''),
            internal: Number(item.internal || 0),
            vendor: Number(item.vendor || 0),
            unavailable: Number(item.unavailable || 0),
          }))
        }
      } catch (error) {
        console.error('PARSE ALLOCATION LOG ERROR:', error)
      }
    }

    const index = allocations.findIndex(
      (item) => item.vehicle_type === vehicleType
    )

    if (index >= 0) {
      allocations[index] = {
        ...allocations[index],
        internal: Math.max(
          0,
          allocations[index].internal + (delta.internal || 0)
        ),
        vendor: Math.max(0, allocations[index].vendor + (delta.vendor || 0)),
      }
    }

    const {
      data: { user },
    } = await supabase.auth.getUser()

    await supabase.from('activity_logs').insert({
      order_id: truck.order_id,
      user_id: user?.id,
      action: 'UNIT_ALLOCATION',
      old_value: null,
      new_value: JSON.stringify(allocations),
    })
  }

  async function handleReplace() {
    if (saving) return

       if (!plateNumber.trim() || !driverName.trim() || !driverPhone.trim()) {
      toast.error(
        'Data Belum Lengkap',
        'Plat nomor, nama driver, dan No. HP wajib diisi.'
      )
      return
    }

    setSaving(true)

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) {
        toast.error('Sesi Login Tidak Ditemukan', 'Silakan login ulang.')
        return
      }

      const hseReason = await getHseReason()

      const { error } = await supabase
        .from('order_trucks')
                      .update({
          plate_number: plateNumber.trim(),
          driver_name: driverName.trim(),
          driver_phone: driverPhone.trim(),
          status: 'waiting_hse',
          updated_at: new Date().toISOString(),
        })
        .eq('id', truck.id)
        .eq('status', 'failed')

            if (error) {
        console.error('REPLACE FAILED UNIT ERROR:', error)
        toast.error('Gagal Mengganti Detail Truk', error.message)
        return
      }
      const { error: syncError } = await syncOrderStatus(truck.order_id)

      if (syncError) {
        toast.error('Gagal Memperbarui Status Order', syncError.message)
        return
      }

      await supabase.from('activity_logs').insert({
        order_id: truck.order_id,
        user_id: user.id,
        action: 'REPLACE_FAILED_UNIT',
        old_value: JSON.stringify({
          plate_number: truck.plate_number,
          driver_name: truck.driver_name,
          driver_phone: truck.driver_phone,
        }),
        new_value: JSON.stringify({
          plate_number: plateNumber.trim(),
          driver_name: driverName.trim(),
          driver_phone: driverPhone.trim(),
        }),
        truck_id: truck.id,
      })

      await logUnitHistory({
        truckId: truck.id,
        orderId: truck.order_id,
        action: 'replace_failed_unit',
        fieldName: 'plate_number',
        oldValue: `${truck.plate_number || '-'} · ${truck.driver_name || '-'}`,
        newValue: `${plateNumber.trim()} · ${driverName.trim()}`,
        reason: `${hseReason} Tindakan Operational: detail truk diganti, dikirim ulang ke HSE.`,
        changedBy: user.id,
      })

      toast.success(
        'Detail Truk Diganti',
        'Unit dikirim ulang ke HSE untuk pemeriksaan.'
      )

      router.refresh()
    } catch (error) {
      console.error('REPLACE FAILED UNIT ERROR:', error)
      toast.error(
        'Terjadi Kesalahan',
        'Gagal mengganti detail truk. Silakan coba lagi.'
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleUseVendor() {
    if (saving) return

    const confirmed = await confirm({
      title: 'Alihkan ke Vendor / VM?',
      message: `Unit ${truck.vehicle_type} ini akan diganti menjadi Vendor / VM dan tidak akan masuk pemeriksaan HSE.`,
      confirmLabel: 'Ya, Alihkan',
    })

    if (!confirmed) return

    setSaving(true)

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) {
        toast.error('Sesi Login Tidak Ditemukan', 'Silakan login ulang.')
        return
      }

      const hseReason = await getHseReason()

      const { error } = await supabase
        .from('order_trucks')
        .update({
          source: 'vendor',
          status: 'vm',
          vendor_name: 'Vendor / VM',
          plate_number: null,
          driver_name: null,
          driver_phone: null,
          no_buntut: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', truck.id)
        .eq('status', 'failed')

            if (error) {
        console.error('USE VENDOR FOR FAILED UNIT ERROR:', error)
        toast.error('Gagal Mengalihkan ke Vendor', error.message)
        return
      }

           const { error: syncError } = await syncOrderStatus(truck.order_id)

      if (syncError) {
        toast.error('Gagal Memperbarui Status Order', syncError.message)
        return
      }

      await adjustAllocationLog(truck.vehicle_type, {
        internal: -1,
        vendor: 1,
      })

      await supabase.from('activity_logs').insert({
        order_id: truck.order_id,
        user_id: user.id,
        action: 'FAILED_UNIT_TO_VENDOR',
        old_value: JSON.stringify({
          vehicle_type: truck.vehicle_type,
          plate_number: truck.plate_number,
          driver_name: truck.driver_name,
        }),
        new_value: JSON.stringify({ source: 'vendor', status: 'vm' }),
        truck_id: truck.id,
      })

      await logUnitHistory({
        truckId: truck.id,
        orderId: truck.order_id,
        action: 'failed_unit_to_vendor',
        fieldName: 'source',
        oldValue: `Internal (Failed) · ${truck.plate_number || '-'}`,
        newValue: 'Vendor / VM',
        reason: `${hseReason} Tindakan Operational: dialihkan ke Vendor / VM.`,
        changedBy: user.id,
      })

      toast.success(
        'Unit Dialihkan ke Vendor',
        `${truck.vehicle_type} sekarang tercatat sebagai Vendor / VM.`
      )

      router.refresh()
    } catch (error) {
      console.error('USE VENDOR FOR FAILED UNIT ERROR:', error)
      toast.error(
        'Terjadi Kesalahan',
        'Gagal mengalihkan unit ke Vendor. Silakan coba lagi.'
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleCancel() {
    if (saving) return

    const confirmed = await confirm({
      title: 'Batalkan Unit Ini?',
      message: `Unit ${truck.vehicle_type} akan dibatalkan dan kebutuhan kendaraan dikurangi 1. Tindakan ini tidak dapat dibatalkan.`,
      confirmLabel: 'Ya, Batalkan',
      danger: true,
    })

    if (!confirmed) return

    setSaving(true)

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) {
        toast.error('Sesi Login Tidak Ditemukan', 'Silakan login ulang.')
        return
      }

      const hseReason = await getHseReason()

      const { error: truckError } = await supabase
        .from('order_trucks')
        .update({
          status: 'cancelled',
          cancelled_by: user.id,
          cancelled_at: new Date().toISOString(),
          cancel_reason: hseReason,
        })
        .eq('id', truck.id)
        .eq('status', 'failed')

           if (truckError) {
        console.error('CANCEL FAILED UNIT ERROR:', truckError)
        toast.error('Gagal Membatalkan Unit', truckError.message)
        return
      }

          const { error: syncError } = await syncOrderStatus(truck.order_id)

      if (syncError) {
        toast.error('Gagal Memperbarui Status Order', syncError.message)
        return
      }

      await adjustAllocationLog(truck.vehicle_type, { internal: -1 })

      const { data: requirement, error: requirementFetchError } =
        await supabase
          .from('order_requirements')
          .select('id, quantity')
          .eq('order_id', truck.order_id)
          .eq('vehicle_type', truck.vehicle_type)
          .maybeSingle()

      if (requirementFetchError) {
        console.error('FETCH REQUIREMENT ERROR:', requirementFetchError)
      }

      if (requirement) {
        const newQuantity = Math.max(0, requirement.quantity - 1)

        const { error: requirementUpdateError } = await supabase
          .from('order_requirements')
          .update({ quantity: newQuantity })
          .eq('id', requirement.id)

        if (requirementUpdateError) {
          console.error(
            'UPDATE REQUIREMENT ERROR:',
            requirementUpdateError
          )
        }
      }

      const { data: orderData, error: orderFetchError } = await supabase
        .from('orders')
        .select('quantity')
        .eq('id', truck.order_id)
        .single()

      let newOrderQuantity: number | null = null

      if (!orderFetchError && orderData) {
        newOrderQuantity = Math.max(0, orderData.quantity - 1)

        const { error: orderUpdateError } = await supabase
          .from('orders')
          .update({ quantity: newOrderQuantity })
          .eq('id', truck.order_id)

        if (orderUpdateError) {
          console.error('UPDATE ORDER QUANTITY ERROR:', orderUpdateError)
        }
      }

      await supabase.from('activity_logs').insert({
        order_id: truck.order_id,
        user_id: user.id,
        action: 'CANCEL_FAILED_UNIT',
        old_value: JSON.stringify({
          vehicle_type: truck.vehicle_type,
          plate_number: truck.plate_number,
        }),
        new_value: 'cancelled',
        truck_id: truck.id,
      })

      await logUnitHistory({
        truckId: truck.id,
        orderId: truck.order_id,
        action: 'cancel_failed_unit',
        fieldName: 'status',
        oldValue: `Failed · ${truck.vehicle_type} · ${truck.plate_number || '-'}`,
        newValue: 'Cancelled',
        reason: `${hseReason} Tindakan Operational: unit dibatalkan, kebutuhan dikurangi 1.`,
        changedBy: user.id,
      })

      if (orderData && newOrderQuantity !== null) {
        await logOrderHistory({
          orderId: truck.order_id,
          action: 'cancel_failed_unit',
          fieldName: 'quantity',
          oldValue: String(orderData.quantity),
          newValue: String(newOrderQuantity),
          reason: `${hseReason} Tindakan Operational: unit dibatalkan, kebutuhan dikurangi 1.`,
          changedBy: user.id,
        })
      }

      toast.success(
        'Unit Dibatalkan',
        `${truck.vehicle_type} berhasil dibatalkan.`
      )

      router.refresh()
    } catch (error) {
      console.error('CANCEL FAILED UNIT ERROR:', error)
      toast.error(
        'Terjadi Kesalahan',
        'Gagal membatalkan unit. Silakan coba lagi.'
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-xl border border-red-200 bg-red-50/40 p-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <p className="font-bold text-gray-900">{truck.vehicle_type}</p>
          <p className="text-sm text-gray-600">
            {truck.plate_number || '-'}
            {' · '}
            {truck.driver_name || '-'}
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-md bg-red-100 px-3 py-1 text-xs font-bold text-red-700">
          <AlertTriangle className="h-3 w-3" />
          Failed
        </span>
      </div>

      {mode !== 'replace' ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button
            type="button"
            disabled={saving}
            onClick={() => setMode('replace')}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#2563EB]/20 bg-white px-3 py-2 text-xs font-bold text-[#2563EB] transition hover:bg-[#2563EB]/5 disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Ganti Detail Truk
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={handleUseVendor}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-violet-200 bg-white px-3 py-2 text-xs font-bold text-violet-700 transition hover:bg-violet-50 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Building2 className="h-3.5 w-3.5" />
            )}
            Pakai Vendor
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={handleCancel}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-700 transition hover:bg-red-50 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Ban className="h-3.5 w-3.5" />
            )}
            Batalkan
          </button>
        </div>
      ) : (
        <div className="rounded-lg border border-[#2563EB]/20 bg-white p-4">
          <p className="mb-3 text-sm font-bold text-gray-900">
            Detail Truk Pengganti
          </p>

                   <div className="grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              value={plateNumber}
                          onChange={(event) => setPlateNumber(upperValue(event))}
              placeholder="Plat Nomor"
              disabled={saving}
              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none transition focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/10"
            />
            <DriverAutocomplete
              value={driverName}
              onChange={setDriverName}
              onSelect={(driver) => {
                if (driver.phone) setDriverPhone(driver.phone)
                if (driver.plate_number && !plateNumber.trim()) setPlateNumber(driver.plate_number.toUpperCase())
              }}
              placeholder="Nama Driver"
              disabled={saving}
              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none transition focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/10"
            />
            <input
              type="text"
              value={driverPhone}
              onChange={(event) => setDriverPhone(event.target.value)}
              placeholder="No. HP Driver"
              disabled={saving}
              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none transition focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/10"
            />
          </div>

          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setMode(null)}
              className="rounded-lg border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleReplace}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#2563EB]/85 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Simpan & Kirim ke HSE
            </button>
          </div>
        </div>
      )}
    </div>
  )
}