import { useState } from 'react'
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
import { FlashPage } from '@/pages/FlashPage'

type Section = { id: string; label: string; icon: Icon; tabs: string[] }

/** Sidebar sections and their tabs, from the stack plan. */
const sections: Section[] = [
  { id: 'customers', label: 'Customers', icon: UsersIcon, tabs: ['Overview', 'Sessions', 'Docks', 'Account'] },
  { id: 'devices', label: 'Devices', icon: CpuIcon, tabs: ['All boards', 'Recently flashed'] },
  { id: 'flash', label: 'Flash a board', icon: LightningIcon, tabs: ['Connect', 'Choose firmware', 'Flash', 'Verify'] },
  { id: 'firmware', label: 'Firmware', icon: PackageIcon, tabs: ['Releases', 'Upload notes'] },
  { id: 'audit', label: 'Audit log', icon: ListChecksIcon, tabs: ['All', 'By admin'] },
  { id: 'settings', label: 'Settings', icon: GearSixIcon, tabs: ['Admins', 'Email templates'] },
]

export default function App() {
  const [active, setActive] = useState(sections[0]!.id)
  const section = sections.find((s) => s.id === active)!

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
              <button
                key={s.id}
                onClick={() => setActive(s.id)}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'relative flex h-10 items-center gap-3 rounded-md px-3 text-left font-medium',
                  current ? 'bg-chalk-100' : 'text-ink-muted hover:bg-chalk-300',
                )}
              >
                {current && <span aria-hidden className="absolute left-0 h-5 w-1 rounded-full bg-brand" />}
                <s.icon size={20} aria-hidden />
                {s.label}
              </button>
            )
          })}
        </nav>
      </aside>

      <main className="flex-1 p-8">
        <h1 className="mb-6 text-[28px] font-[720] tracking-[-0.03em]">{section.label}</h1>
        {section.id === 'flash' ? (
          <FlashPage />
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
