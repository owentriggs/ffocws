import {
  CpuIcon,
  GearSixIcon,
  LightningIcon,
  ListChecksIcon,
  PackageIcon,
  UsersIcon,
  type Icon,
} from '@phosphor-icons/react'
import { cn } from '@/lib/utils'
import { Card, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { FirmwareTable } from '@/components/firmware-table'
import { api } from '@/lib/api'
import { href, useRoute } from '@/lib/route'
import { useLoad } from '@/lib/use-load'
import { CustomerDetailPage } from '@/pages/CustomerDetailPage'
import { CustomersPage } from '@/pages/CustomersPage'
import { DevicesPage } from '@/pages/DevicesPage'
import { FlashPage } from '@/pages/FlashPage'

type Section = { id: string; label: string; icon: Icon; tabs: string[] }

/** Sidebar sections. Placeholder tabs only for sections the API doesn't serve yet. */
const sections: Section[] = [
  { id: 'customers', label: 'Customers', icon: UsersIcon, tabs: [] },
  { id: 'devices', label: 'Devices', icon: CpuIcon, tabs: [] },
  { id: 'flash', label: 'Flash a board', icon: LightningIcon, tabs: [] },
  { id: 'firmware', label: 'Firmware', icon: PackageIcon, tabs: [] },
  { id: 'audit', label: 'Audit log', icon: ListChecksIcon, tabs: ['All', 'By admin'] },
  { id: 'settings', label: 'Settings', icon: GearSixIcon, tabs: ['Admins', 'Email templates'] },
]

export default function App() {
  const route = useRoute()
  const section = sections.find((s) => s.id === route.section) ?? sections[0]!
  const active = section.id

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-60 shrink-0 flex-col gap-1 bg-sidebar p-4">
        <div className="mb-6 flex items-center gap-2 px-3 pt-2">
          <span className="text-[22px] font-[560] tracking-tight">ffocws</span>
          <span className="rounded-sm bg-chalk-300 px-2 py-0.5 text-[12px] font-semibold">admin</span>
        </div>
        <nav aria-label="Sections" className="flex flex-col gap-1">
          {sections.map((s) => {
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
