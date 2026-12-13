import {
  CpuIcon,
  GearSixIcon,
  LightningIcon,
  ListChecksIcon,
  PackageIcon,
  SignOutIcon,
  UsersIcon,
  type Icon,
} from '@phosphor-icons/react'
import { cn } from '@/lib/utils'
import { Card, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { FirmwareTable } from '@/components/firmware-table'
import { api, type Permission } from '@/lib/api'
import { href, useRoute } from '@/lib/route'
import { roleLabel, useSession, useStaff } from '@/lib/session'
import { Button } from '@/components/ui/button'
import { ErrorNotice } from '@/components/feedback'
import { SignInPage } from '@/pages/SignInPage'
import { SettingsPage } from '@/pages/SettingsPage'
import { useLoad } from '@/lib/use-load'
import { CustomerDetailPage } from '@/pages/CustomerDetailPage'
import { CustomersPage } from '@/pages/CustomersPage'
import { DevicesPage } from '@/pages/DevicesPage'
import { FlashPage } from '@/pages/FlashPage'

type Section = { id: string; label: string; icon: Icon; tabs: string[]; needs?: Permission }

/**
 * Sidebar sections, each shown only to roles that may use it (services/api/src/lib/staff.ts).
 * Placeholder tabs only for sections the API doesn't serve yet.
 */
const sections: Section[] = [
  { id: 'customers', label: 'Customers', icon: UsersIcon, tabs: [], needs: 'customers.view' },
  { id: 'devices', label: 'Devices', icon: CpuIcon, tabs: [], needs: 'devices.view' },
  { id: 'flash', label: 'Flash a board', icon: LightningIcon, tabs: [], needs: 'firmware.view' },
  { id: 'firmware', label: 'Firmware', icon: PackageIcon, tabs: [], needs: 'firmware.view' },
  { id: 'audit', label: 'Audit log', icon: ListChecksIcon, tabs: ['All', 'By admin'], needs: 'staff.manage' },
  { id: 'settings', label: 'Settings', icon: GearSixIcon, tabs: [] },
]

/** Signed in: the admin. Signed out: the sign-in page. */
export default function App() {
  const { state, retry } = useSession()
  if (state.kind === 'checking') {
    return (
      <div className="flex min-h-screen items-center justify-center" aria-busy>
        <span className="sr-only">Loading</span>
        <span className="size-3 animate-pulse rounded-full bg-brand" aria-hidden />
      </div>
    )
  }
  if (state.kind === 'error') {
    return (
      <div className="mx-auto flex min-h-screen max-w-lg items-center p-6">
        <div className="w-full">
          <ErrorNotice error={state.error} title="Couldn’t reach the admin API" onRetry={retry} />
        </div>
      </div>
    )
  }
  if (state.kind === 'signedOut') return <SignInPage expired={state.expired} />
  return <AdminApp />
}

function AdminApp() {
  const route = useRoute()
  const { staff, can } = useStaff()
  const { signOut } = useSession()
  const visible = sections.filter((s) => !s.needs || can(s.needs))
  const section = visible.find((s) => s.id === route.section) ?? visible[0]!
  const active = section.id

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col gap-1 overflow-y-auto bg-sidebar p-4">
        <div className="mb-6 flex items-center gap-2 px-3 pt-2">
          <span className="text-[22px] font-[560] tracking-tight">ffocws</span>
          <span className="rounded-sm bg-chalk-300 px-2 py-0.5 text-[12px] font-semibold">admin</span>
        </div>
        <nav aria-label="Sections" className="flex flex-col gap-1">
          {visible.map((s) => {
            const current = s.id === active
            return (
              <a
                key={s.id}
                href={href(s.id)}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'relative flex h-10 items-center gap-3 rounded-md px-3 text-left font-medium',
                  current ? 'bg-chalk-100' : 'text-ink-muted hover:bg-chalk-300',
                )}
              >
                {current && <span aria-hidden className="absolute left-0 h-5 w-1 rounded-full bg-brand" />}
                <s.icon size={20} aria-hidden />
                {s.label}
              </a>
            )
          })}
        </nav>
        <div className="mt-auto flex flex-col gap-2 rounded-md bg-chalk-100 p-3">
          <div className="min-w-0">
            <p className="truncate font-semibold">{staff.name}</p>
            <p className="truncate text-[13px] text-ink-muted">
              {roleLabel[staff.role]} · {staff.email}
            </p>
          </div>
          <Button variant="secondary" size="sm" className="bg-chalk-200" onClick={() => void signOut()}>
            <SignOutIcon aria-hidden /> Sign out
          </Button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 p-8">
        <h1 className="mb-6 text-[28px] font-[720] tracking-[-0.03em]">{section.label}</h1>
        {section.id === 'customers' ? (
          route.id ? (
            <CustomerDetailPage key={route.id} id={route.id} />
          ) : (
            <CustomersPage />
          )
        ) : section.id === 'devices' ? (
          <DevicesPage />
        ) : section.id === 'flash' ? (
          <FlashPage />
        ) : section.id === 'firmware' ? (
          <FirmwarePage />
        ) : section.id === 'settings' ? (
          <SettingsPage />
        ) : (
          <Tabs key={section.id} defaultValue={section.tabs[0]}>
            <TabsList>
              {section.tabs.map((t) => (
                <TabsTrigger key={t} value={t}>
                  {t}
                </TabsTrigger>
              ))}
            </TabsList>
            {section.tabs.map((t) => (
              <TabsContent key={t} value={t}>
                <Card>
                  <CardTitle>{t}</CardTitle>
                  <p className="mt-2 text-ink-muted">Nothing here yet. This tab is a placeholder.</p>
                </Card>
              </TabsContent>
            ))}
          </Tabs>
        )}
      </main>
    </div>
  )
}

function FirmwarePage() {
  const load = useLoad(() => api.listFirmware(), [])
  return <FirmwareTable load={load} />
}
