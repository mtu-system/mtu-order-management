'use server'

import { randomInt } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'

const PATH = '/manager/customer-accounts'

export type AccountResult =
  | { ok: true; message: string; email?: string; password?: string }
  | { ok: false; message: string }

// Password sementara yang mudah dibacakan / dikirim lewat WA (tanpa 0/O/1/l/I).
function tempPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  let out = ''
  for (let i = 0; i < 12; i++) out += chars[randomInt(chars.length)]
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8)}`
}

async function customerAccount(admin: ReturnType<typeof createAdminClient>, id: string) {
  const { data } = await admin.from('profiles').select('id, email, role').eq('id', id).single()
  return data?.role === 'customer' ? data : null
}

export async function createCustomerAccount(formData: FormData): Promise<AccountResult> {
  await requireRole(['manager'])
  const admin = createAdminClient()

  const email = String(formData.get('email') || '').trim().toLowerCase()
  const fullName = String(formData.get('full_name') || '').trim()
  const customerId = String(formData.get('customer_id') || '').trim()

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: 'Email tidak valid.' }
  if (!fullName) return { ok: false, message: 'Nama wajib diisi.' }

  const { data: company } = await admin.from('customers').select('id, name').eq('id', customerId).single()
  if (!company) return { ok: false, message: 'Pilih perusahaan customer dari daftar.' }

  const password = tempPassword()
  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })

  if (error || !created.user) {
    const taken = error?.message.toLowerCase().includes('already')
    return {
      ok: false,
      message: taken ? 'Email ini sudah terdaftar sebagai akun lain.' : error?.message || 'Gagal membuat akun.',
    }
  }

  const { error: profileError } = await admin.from('profiles').upsert({
    id: created.user.id,
    email,
    full_name: fullName,
    role: 'customer',
    customer_id: company.id,
    is_active: true,
  })

  if (profileError) {
    await admin.auth.admin.deleteUser(created.user.id)
    return { ok: false, message: `Gagal menyimpan profil: ${profileError.message}` }
  }

  revalidatePath(PATH)
  return { ok: true, message: `Akun untuk ${company.name} dibuat.`, email, password }
}

export async function resetCustomerPassword(id: string): Promise<AccountResult> {
  await requireRole(['manager'])
  const admin = createAdminClient()
  const account = await customerAccount(admin, id)
  if (!account) return { ok: false, message: 'Akun customer tidak ditemukan.' }

  const password = tempPassword()
  const { error } = await admin.auth.admin.updateUserById(id, { password })
  if (error) return { ok: false, message: error.message }

  return { ok: true, message: 'Password baru dibuat.', email: account.email || undefined, password }
}

export async function setCustomerActive(id: string, active: boolean): Promise<AccountResult> {
  await requireRole(['manager'])
  const admin = createAdminClient()
  const account = await customerAccount(admin, id)
  if (!account) return { ok: false, message: 'Akun customer tidak ditemukan.' }

  const { error } = await admin.from('profiles').update({ is_active: active }).eq('id', id)
  if (error) return { ok: false, message: error.message }

  // Sesi yang sedang login langsung tertolak: getCurrentUser() mengecek
  // is_active di setiap request.
  revalidatePath(PATH)
  return { ok: true, message: active ? 'Akun diaktifkan.' : 'Akun dinonaktifkan.' }
}

export async function deleteCustomerAccount(id: string): Promise<AccountResult> {
  await requireRole(['manager'])
  const admin = createAdminClient()
  const account = await customerAccount(admin, id)
  if (!account) return { ok: false, message: 'Akun customer tidak ditemukan.' }

  await admin.from('profiles').delete().eq('id', id)
  const { error } = await admin.auth.admin.deleteUser(id)
  if (error) return { ok: false, message: error.message }

  revalidatePath(PATH)
  return { ok: true, message: 'Akun dihapus.' }
}
