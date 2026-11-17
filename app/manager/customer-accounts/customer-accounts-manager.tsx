'use client'

import { useState, useTransition } from 'react'
import { Copy, KeyRound, Trash2, UserPlus } from 'lucide-react'
import { useConfirm } from '@/app/components/confirm-dialog-provider'
import { useToast } from '@/app/components/toast-provider'
import {
  createCustomerAccount,
  deleteCustomerAccount,
  resetCustomerPassword,
  setCustomerActive,
  type AccountResult,
} from './actions'

export type CustomerAccount = {
  id: string
  fullName: string | null
  email: string | null
  active: boolean
  createdAt: string
  company: string | null
}

const inputClass =
  'h-9 w-full rounded-md border border-[var(--border-strong)] bg-white px-3 text-[13px] outline-none transition placeholder:text-slate-400 focus:border-[#082868] focus:ring-2 focus:ring-[#082868]/10 disabled:bg-slate-50'
const labelClass = 'mb-1 block text-[12.5px] font-medium text-slate-600'

export default function CustomerAccountsManager({
  accounts,
  customers,
}: {
  accounts: CustomerAccount[]
  customers: { id: string; name: string }[]
}) {
  const toast = useToast()
  const confirm = useConfirm()
  const [pending, startTransition] = useTransition()
  const [companyName, setCompanyName] = useState('')
  const [credentials, setCredentials] = useState<{ email: string; password: string } | null>(null)

  const company = customers.find((c) => c.name.toLowerCase() === companyName.trim().toLowerCase())

  function handle(result: AccountResult) {
    if (!result.ok) {
      toast.error('Gagal', result.message)
      return false
    }
    toast.success(result.message)
    if (result.password && result.email) {
      setCredentials({ email: result.email, password: result.password })
    }
    return true
  }

  function onCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (!company) {
      toast.error('Perusahaan belum dipilih', 'Pilih nama perusahaan dari daftar.')
      return
    }
    const formData = new FormData(form)
    formData.set('customer_id', company.id)
    startTransition(async () => {
      if (handle(await createCustomerAccount(formData))) {
        form.reset()
        setCompanyName('')
      }
    })
  }

  async function onReset(account: CustomerAccount) {
    const ok = await confirm({
      title: 'Buat password baru?',
      message: `Password lama ${account.email} tidak bisa dipakai lagi.`,
      confirmLabel: 'Ya, buat baru',
    })
    if (ok) startTransition(async () => void handle(await resetCustomerPassword(account.id)))
  }

  async function onToggle(account: CustomerAccount) {
    if (account.active) {
      const ok = await confirm({
        title: 'Nonaktifkan akun?',
        message: `${account.email} tidak bisa login sampai diaktifkan lagi.`,
        confirmLabel: 'Nonaktifkan',
        danger: true,
      })
      if (!ok) return
    }
    startTransition(async () => void handle(await setCustomerActive(account.id, !account.active)))
  }

  async function onDelete(account: CustomerAccount) {
    const ok = await confirm({
      title: 'Hapus akun?',
      message: `Akun ${account.email} dihapus permanen. Data order tidak terpengaruh.`,
      confirmLabel: 'Hapus',
      danger: true,
    })
    if (ok) startTransition(async () => void handle(await deleteCustomerAccount(account.id)))
  }

  async function copyCredentials() {
    if (!credentials) return
    const text = `Portal Mandiri Trans\nhttps://order.mandiritrans.com/login\nEmail: ${credentials.email}\nPassword: ${credentials.password}\n\nSilakan ganti password setelah login (menu Ganti Password).`
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Disalin', 'Tempel ke WhatsApp / email customer.')
    } catch {
      toast.error('Gagal menyalin', 'Salin manual dari kotak di atas.')
    }
  }

  return (
    <div className="space-y-5">
      {credentials && (
        <div className="panel border-emerald-200 bg-emerald-50/60 px-4 py-3">
          <div className="mb-1 text-[13px] font-semibold text-emerald-800">
            Simpan sekarang -- password ini hanya ditampilkan sekali
          </div>
          <div className="font-mono text-[13px] text-slate-800">
            <div>Email: {credentials.email}</div>
            <div>Password: {credentials.password}</div>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" onClick={copyCredentials}>
              <Copy className="h-4 w-4" /> Salin untuk dikirim
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setCredentials(null)}>
              Tutup
            </button>
          </div>
        </div>
      )}

      <form onSubmit={onCreate} className="panel">
        <div className="panel-header">
          <span className="panel-title">Buat akun baru</span>
        </div>
        <div className="grid gap-3 px-4 py-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end">
          <div>
            <label className={labelClass} htmlFor="ca-company">Perusahaan customer</label>
            <input
              id="ca-company"
              list="ca-company-list"
              value={companyName}
              onChange={(event) => setCompanyName(event.target.value)}
              placeholder="Ketik untuk mencari..."
              className={inputClass}
              disabled={pending}
              autoComplete="off"
            />
            <datalist id="ca-company-list">
              {customers.map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
          </div>
          <div>
            <label className={labelClass} htmlFor="ca-name">Nama pengguna</label>
            <input id="ca-name" name="full_name" required className={inputClass} disabled={pending} placeholder="mis. Budi (Logistik)" />
          </div>
          <div>
            <label className={labelClass} htmlFor="ca-email">Email</label>
            <input id="ca-email" name="email" type="email" required className={inputClass} disabled={pending} />
          </div>
          <button type="submit" className="btn btn-primary" disabled={pending || !company}>
            <UserPlus className="h-4 w-4" /> Buat akun
          </button>
        </div>
        <p className="px-4 pb-3 text-[12px] text-slate-500">
          Satu perusahaan boleh punya beberapa akun. Order dicocokkan dengan nama customer di order, jadi pastikan
          order perusahaan ini memakai nama yang sama persis.
        </p>
      </form>

      <section className="panel overflow-x-auto">
        <table className="w-full min-w-[720px] text-[13px]">
          <thead>
            <tr className="text-left">
              <th className="px-4 py-2">Perusahaan</th>
              <th className="px-4 py-2">Nama</th>
              <th className="px-4 py-2">Email</th>
              <th className="px-4 py-2">Status</th>
              <th className="px-4 py-2 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {accounts.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">Belum ada akun customer.</td>
              </tr>
            )}
            {accounts.map((account) => (
              <tr key={account.id} className="border-t border-slate-100">
                <td className="px-4 py-2 font-medium text-slate-900">{account.company || '-'}</td>
                <td className="px-4 py-2 text-slate-700">{account.fullName || '-'}</td>
                <td className="px-4 py-2 text-slate-700">{account.email}</td>
                <td className="px-4 py-2">
                  <span
                    className={`rounded-md px-2 py-0.5 text-[12px] font-semibold ${
                      account.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {account.active ? 'Aktif' : 'Nonaktif'}
                  </span>
                </td>
                <td className="px-4 py-2">
                  <div className="flex justify-end gap-1.5">
                    <button type="button" className="btn btn-secondary h-8 px-2.5" disabled={pending} onClick={() => onReset(account)}>
                      <KeyRound className="h-3.5 w-3.5" /> Password baru
                    </button>
                    <button type="button" className="btn btn-secondary h-8 px-2.5" disabled={pending} onClick={() => onToggle(account)}>
                      {account.active ? 'Nonaktifkan' : 'Aktifkan'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary h-8 px-2.5 text-red-600"
                      disabled={pending}
                      onClick={() => onDelete(account)}
                      aria-label={`Hapus ${account.email}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}
