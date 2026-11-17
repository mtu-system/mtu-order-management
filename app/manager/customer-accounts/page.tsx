import { requireRole } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import DashboardShell from '@/app/components/dashboard-shell'
import PageHeader from '@/app/components/page-header'
import CustomerAccountsManager, { type CustomerAccount } from './customer-accounts-manager'

export const dynamic = 'force-dynamic'

export default async function CustomerAccountsPage() {
  const user = await requireRole(['manager'])
  const admin = createAdminClient()

  const [{ data: profiles }, { data: customers }] = await Promise.all([
    admin
      .from('profiles')
      .select('id, full_name, email, is_active, created_at, customer_id, customers(name)')
      .eq('role', 'customer')
      .order('created_at', { ascending: false }),
    admin.from('customers').select('id, name').eq('is_active', true).order('name'),
  ])

  const accounts: CustomerAccount[] = (profiles || []).map((row) => {
    const company = row.customers as { name: string } | { name: string }[] | null
    return {
      id: row.id,
      fullName: row.full_name,
      email: row.email,
      active: row.is_active,
      createdAt: row.created_at,
      company: Array.isArray(company) ? company[0]?.name || null : company?.name || null,
    }
  })

  return (
    <DashboardShell user={user}>
      <PageHeader
        title="Akun Customer"
        subtitle="Akun portal untuk customer: mereka hanya melihat order perusahaannya sendiri, posisi unit selama trip berjalan, ETA, dan riwayat."
      />
      <CustomerAccountsManager
        accounts={accounts}
        customers={(customers || []).map((c) => ({ id: String(c.id), name: c.name }))}
      />
    </DashboardShell>
  )
}
