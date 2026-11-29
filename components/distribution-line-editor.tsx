"use client"
import { Button } from "@/components/ui/button"
import { Cable, Undo2 } from "lucide-react"
import { measureLine, traversalStyles, type CableDraft } from "@/lib/distribution-lines"
import type { AssignmentProject } from "@/lib/manual-assignments"
import type { FeatureItem } from "@/lib/import-survey"
import { formatDropMeters } from "@/lib/drop-plan"
export default function DistributionLineEditor({ project, fdt, draft, disabled, onStart, onDraft, onSave, onCancel }: { project: AssignmentProject; fdt?: FeatureItem; draft: CableDraft | null; disabled: boolean; onStart: (n: 1 | 2) => void; onDraft: (d: CableDraft) => void; onSave: () => void; onCancel: () => void }) {
  if (!fdt && !draft) return null
  const measurements = draft ? measureLine(project, draft) : null
  const styles = measurements ? traversalStyles(measurements.segments) : []
  return <section aria-label="Jalur kabel distribusi" className="shrink-0 border-b bg-white px-4 py-2 text-xs">
    <div className="flex flex-wrap items-center gap-2"><b>Distribusi · {fdt?.name ?? draft?.fdtId}</b>{!draft ? ([1, 2] as const).map(n => <Button key={n} size="sm" variant="outline" disabled={disabled} onClick={() => onStart(n)}><Cable />{project.distributionLines?.some(l => l.fdtId === fdt?.id && l.number === n) ? "Edit" : "Buat"} Line {n}</Button>) : <><span role="status">Line {draft.number}: klik tiang berurutan dari FDT · Total {formatDropMeters(measurements?.total ?? 0)}{measurements?.segments.length ? ` · Ruas terakhir ${formatDropMeters(measurements.segments.at(-1)!.meters)}` : ""}</span><Button size="sm" variant="outline" disabled={!draft.poleIds.length} onClick={() => onDraft({ ...draft, poleIds: draft.poleIds.slice(0, -1) })}><Undo2 />Urungkan tiang</Button><Button size="sm" disabled={!draft.poleIds.length || disabled} onClick={onSave}>Simpan Line {draft.number}</Button><Button size="sm" variant="outline" onClick={onCancel}>Batal</Button></>}</div>
    {draft && <p className="mt-1 text-slate-600">Maksimal dua kunjungan per tiang (sekali bolak-balik). Pergi: biru/jingga; kembali: ungu/merah muda dengan garis titik. Escape untuk batal. Estimasi jarak antar-ti­ang; belum termasuk cadangan kabel/lendutan dan verifikasi lapangan.</p>}
    {draft && !!measurements?.segments.length && <details className="mt-1"><summary className="cursor-pointer text-slate-600">Rincian ruas ({measurements.segments.length})</summary><ol className="mt-1 flex max-h-24 flex-wrap gap-x-4 gap-y-1 overflow-auto">{measurements.segments.map((s, i) => <li key={i}>{i + 1}. {styles[i]?.returning ? "Kembali / masuk" : "Pergi / keluar"} · {project.features.find(f => f.id === s.to)?.name} · {formatDropMeters(s.meters)}</li>)}</ol></details>}
    {!draft && project.distributionLines?.filter(l => l.fdtId === fdt?.id).map(line => { const m = measureLine(project, line); return <p key={line.id} className={m.stale ? "text-amber-800" : "text-slate-600"}>Line {line.number}: {m.stale ? "Lokasi FDT berubah — edit dan simpan ulang jalur" : `${line.poleIds.length} ruas · ${formatDropMeters(m.total)} (estimasi)`}</p> })}
  </section>
}
