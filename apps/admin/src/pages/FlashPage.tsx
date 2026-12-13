import { useState } from 'react'
import { ESPLoader, Transport } from 'esptool-js'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { FirmwareTable } from '@/components/firmware-table'
import { api } from '@/lib/api'
import { useLoad } from '@/lib/use-load'

type Board = { chip: string; mac: string }

/**
 * Flash a board over USB with esptool-js (Web Serial). Chrome or Edge on desktop only.
 * Step 1 (Connect) works now: it reads the chip type and MAC.
 * Step 2 (Choose firmware) lists releases from GET /admin/firmware.
 * TODO: Flash (writeFlash + checksum; needs the API to stream the .bin, see routes/firmware.ts),
 *       Verify (send the "CFG feedback=..." line and read the banner), Register in D1.
 */
export function FlashPage() {
  const [board, setBoard] = useState<Board | null>(null)
  const [status, setStatus] = useState('')
  const supported = typeof navigator !== 'undefined' && 'serial' in navigator
  const firmware = useLoad(() => api.listFirmware(), [])
  const [releaseId, setReleaseId] = useState<string>()
  const current = firmware.data?.releases.find((r) => r.isCurrent)
  const chosen = firmware.data?.releases.find((r) => r.id === (releaseId ?? current?.id))

  async function connect() {
    setStatus('Pick the board in the browser’s port list.')
    try {
      const port = await navigator.serial.requestPort()
      const transport = new Transport(port)
      const loader = new ESPLoader({ transport, baudrate: 115200 })
      const chip = await loader.main()
      const mac = await loader.chip.readMac(loader)
      await transport.disconnect()
      setBoard({ chip, mac })
      setStatus('Connected.')
    } catch (err) {
      setStatus(`Couldn’t connect: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return (
    <Tabs defaultValue="connect">
      <TabsList>
        <TabsTrigger value="connect">Connect</TabsTrigger>
        <TabsTrigger value="choose">Choose firmware</TabsTrigger>
        <TabsTrigger value="flash">Flash</TabsTrigger>
        <TabsTrigger value="verify">Verify</TabsTrigger>
      </TabsList>
      <TabsContent value="connect">
        <Card className="flex flex-col items-start gap-3">
          <CardTitle>Connect a board over USB</CardTitle>
          {supported ? (
            <Button onClick={connect}>Connect</Button>
          ) : (
            <p>This browser can’t use USB serial. Open admin in Chrome or Edge on a computer.</p>
          )}
          {status && <p className="text-ink-muted" role="status">{status}</p>}
          {board && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-ink-muted">Chip</dt>
              <dd className="font-semibold">{board.chip}</dd>
              <dt className="text-ink-muted">MAC</dt>
              <dd className="font-semibold tabular-nums">{board.mac}</dd>
            </dl>
          )}
        </Card>
      </TabsContent>
      <TabsContent value="choose">
        <div className="flex flex-col gap-3">
          <p className="text-ink-muted">
            {chosen
              ? `Will flash ${chosen.board} ${chosen.version}${chosen.isCurrent ? ' (current release)' : ''}.`
              : 'Choose the build to flash. The current release is picked by default.'}
          </p>
          <FirmwareTable load={firmware} selected={chosen?.id} onSelect={(r) => setReleaseId(r.id)} />
        </div>
      </TabsContent>
      {(['flash', 'verify'] as const).map((v) => (
        <TabsContent key={v} value={v}>
          <Card>
            <p className="text-ink-muted">Not built yet.</p>
          </Card>
        </TabsContent>
      ))}
    </Tabs>
  )
}
