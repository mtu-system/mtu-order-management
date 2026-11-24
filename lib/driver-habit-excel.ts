// Excel "Habit Driver Harian". Client only (xlsx di-lazy-load).
import type { DriverHabitReport } from '@/lib/driver-habit'
import {
  DAILY_RED_MIN,
  DRIVE_RED_MIN,
  NIGHT_END_HOUR,
  NIGHT_GRACE_MIN,
  NIGHT_START_HOUR,
  OVERSPEED_LONG_SEC,
  OVERSPEED_MIN_SEC,
  SPEED_LIMIT_KMH,
} from '@/lib/alert-rules'

const WIB_MS = 7 * 3600e3

const HEADERS = [
  'NO',
  'Plat Number',
  'Unit Type',
  'Driver Name',
  'Phone',
  'Customer',
  'No Request',
  'No PK',
  'Mulai Jalan',
  'Terakhir Jalan',
  'Total Mengemudi',
  'Jarak (km)',
  'Kecepatan Maks (km/j)',
  'Overspeed (x)',
  'Overspeed Lama (x)',
  'Lama Overspeed (menit)',
  'Jalan Malam (x)',
  'Jalan Malam (menit)',
  'Nonstop > 4 Jam (x)',
  'Nonstop Terlama',
  'Skor',
  'Penilaian',
  'Catatan',
] as const

function hm(minutes: number) {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${h} jam ${String(m).padStart(2, '0')} mnt`
}

function clock(iso: string | null) {
  if (!iso) return ''
  const wib = new Date(new Date(iso).getTime() + WIB_MS)
  return `${String(wib.getUTCHours()).padStart(2, '0')}:${String(wib.getUTCMinutes()).padStart(2, '0')}`
}

function displayDate(date: string) {
  const [y, m, d] = date.split('-')
  return `${d}/${m}/${y}`
}

export async function downloadDriverHabitExcel(report: DriverHabitReport) {
  const XLSX = await import('xlsx')

  const body = report.rows.map((row, index) => [
    index + 1,
    row.plate,
    row.vehicleType || '',
    row.driverName || '',
    row.driverPhone || '',
    row.customer || '',
    row.rft || '',
    row.pk || '',
    clock(row.firstMove),
    clock(row.lastMove),
    hm(row.driveMin),
    row.distanceKm,
    row.maxSpeed,
    row.overspeedCount,
    row.overspeedLongCount,
    row.overspeedMin,
    row.nightCount,
    row.nightMin,
    row.longDriveCount,
    hm(row.longestDriveMin),
    row.score,
    row.rating,
    [row.urgent ? 'Urgent' : '', ...row.notes].filter(Boolean).join('; '),
  ])

  const count = (rating: string) => report.rows.filter((row) => row.rating === rating).length
  const summary = `${report.rows.length} unit jalan · Baik ${count('Baik')} · Perlu Perhatian ${count(
    'Perlu Perhatian'
  )} · Buruk ${count('Buruk')}`

  const sheet = XLSX.utils.aoa_to_sheet([
    [`Habit Driver Harian — ${displayDate(report.date)}`],
    [summary],
    report.failed.length ? [`Riwayat GPS gagal diambil: ${report.failed.join(', ')}`] : [],
    [...HEADERS],
    ...body,
  ])
  const HEADER_ROW = 3
  sheet['!cols'] = [5, 13, 16, 18, 15, 26, 12, 16, 10, 10, 15, 10, 10, 10, 10, 10, 10, 10, 10, 15, 7, 15, 40].map(
    (wch) => ({ wch })
  )
  sheet['!autofilter'] = {
    ref: XLSX.utils.encode_range({
      s: { r: HEADER_ROW, c: 0 },
      e: { r: HEADER_ROW + body.length, c: HEADERS.length - 1 },
    }),
  }
  sheet['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 8 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 8 } },
  ]

  const notes = XLSX.utils.aoa_to_sheet([
    ['Keterangan'],
    [],
    ['Sumber data', 'Riwayat rute GPS TrackSolid, 00:00–24:00 WIB.'],
    ['Overspeed (x)', `Melaju di atas ${SPEED_LIMIT_KMH} km/j minimal ${OVERSPEED_MIN_SEC / 60} menit berturut-turut. Skor +1.`],
    ['Overspeed Lama (x)', `Di atas ${SPEED_LIMIT_KMH} km/j minimal ${OVERSPEED_LONG_SEC / 60} menit berturut-turut. Skor +3.`],
    [
      'Jalan Malam (x)',
      `Mengemudi di jam istirahat ${NIGHT_START_HOUR}:00–0${NIGHT_END_HOUR}:00 lebih dari ${NIGHT_GRACE_MIN} menit. Skor +3 (tidak dihitung untuk pengiriman urgent).`,
    ],
    ['Nonstop > 4 Jam (x)', `Mengemudi lebih dari ${DRIVE_RED_MIN / 60} jam tanpa istirahat minimal 30 menit. Skor +3.`],
    ['Total Mengemudi', `Lebih dari ${DAILY_RED_MIN / 60} jam dalam sehari: skor +3.`],
    ['Penilaian', 'Skor 0 = Baik · 1–3 = Perlu Perhatian · 4 ke atas = Buruk.'],
  ])
  notes['!cols'] = [{ wch: 22 }, { wch: 100 }]

  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, sheet, 'Habit Driver')
  XLSX.utils.book_append_sheet(workbook, notes, 'Keterangan')
  XLSX.writeFile(workbook, `Habit Driver Harian - ${report.date}.xlsx`)
}
