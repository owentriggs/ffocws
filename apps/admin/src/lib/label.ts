/**
 * Prints the box label for a dock: its BLE name and the 6-digit setup code, in Welsh and English.
 * Opens a small window holding only the label, sized for a 62 x 40 mm label (it also prints fine
 * on A4: it sits in the top-left corner).
 */
import { dockName, formatDockId } from '@/lib/dock-serial'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** `123456` -> `123 456`, easier to read off a sticker. */
export const groupCode = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`

export function printLabel(dockId: string, setupCode: string): boolean {
  const w = window.open('', 'ffocws-label', 'width=480,height=360')
  if (!w) return false
  w.document.write(`<!doctype html>
<html lang="cy"><head><meta charset="utf-8"><title>${esc(dockName(dockId))}</title>
<style>
  @page { size: 62mm 40mm; margin: 0; }
  * { box-sizing: border-box; margin: 0; }
  body { font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; color: #000; }
  .label { width: 62mm; height: 40mm; padding: 3mm 4mm; display: flex; flex-direction: column; justify-content: space-between; }
  .top { display: flex; justify-content: space-between; align-items: baseline; }
  .brand { font-weight: 700; font-size: 13pt; letter-spacing: -0.02em; }
  .name { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 9pt; }
  .caption { font-size: 7pt; }
  .code { font-family: ui-monospace, Menlo, Consolas, monospace; font-weight: 700; font-size: 22pt; letter-spacing: 0.06em; }
  .id { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 6.5pt; color: #333; }
  @media screen { body { padding: 16px; background: #eee; } .label { background: #fff; outline: 1px dashed #999; } }
</style></head>
<body>
  <div class="label">
    <div class="top"><span class="brand">ffocws</span><span class="name">${esc(dockName(dockId))}</span></div>
    <div>
      <div class="caption">Cod gosod · Setup code</div>
      <div class="code">${esc(groupCode(setupCode))}</div>
    </div>
    <div class="id">${esc(formatDockId(dockId))}</div>
  </div>
  <script>window.onload = () => { window.focus(); window.print(); };</script>
</body></html>`)
  w.document.close()
  return true
}
