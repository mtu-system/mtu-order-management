'use client'

import { useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import { useToast } from '@/app/components/toast-provider'
import type { DriverHabitReport } from '@/lib/driver-habit'

function wibDate(offsetDays: number) {
  return new Date(Date.now() + 7 * 3600e3 + offsetDays * 86400e3).toISOString().slice(0, 10)
}

// Download Excel habit driver untuk satu hari (default: kemarin).
export default function DriverHabitDownload() {
  const toast = useToast()
  const [date, setDate] = useState(() => wibDate(-1))
  const [busy, setBusy] = useState(false)

  async function download() {
    setBusy(true)
    try {
      const response = await fetch(`/api/reports/driver-habit?date=${date}`, { cache: 'no-store' })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) {
        toast.error('Gagal Membuat Report', json.error || 'Coba lagi sebentar lagi.')
        return
      }
      const report = json as DriverHabitReport
      if (report.rows.length === 0) {
        toast.error('Tidak Ada Data', 'Tidak ada unit yang jalan di tanggal itu.')
        return
      }
      const { downloadDriverHabitExcel } = await import('@/lib/driver-habit-excel')
      await downloadDriverHabitExcel(report)
      toast.success('Report Siap', `${report.rows.length} unit dimasukkan ke Excel.`)
    } catch {
      toast.error('Gagal Membuat Report', 'Periksa koneksi lalu coba lagi.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 bg-white p-4">
      <div className="min-w-[200px] flex-1">
        <p className="text-sm font-bold text-gray-900">Report Harian Habit Driver</p>
        <p className="text-xs text-gray-500">
          Per driver: jam mengemudi, jarak, overspeed, jalan malam, nonstop &gt; 4 jam, dan skor. Dihitung dari riwayat GPS
          (±20 detik).
        </p>
      </div>
      <input
        type="date"
        value={date}
        max={wibDate(0)}
        onChange={(event) => setDate(event.target.value)}
        disabled={busy}
        className="h-9 rounded-md border border-gray-300 px-2 text-sm"
      />
      <button type="button" onClick={download} disabled={busy || !date} className="btn btn-primary h-9 px-3">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
        {busy ? 'Menghitung...' : 'Download Excel'}
      </button>
    </div>
  )
}
