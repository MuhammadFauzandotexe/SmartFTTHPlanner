import { distance } from "@turf/turf"
import type { AssignmentProject } from "./manual-assignments"
export type DistributionLine = { id: string; fdtId: string; number: 1 | 2; poleIds: string[]; origin: [number, number] }
export type CableDraft = Omit<DistributionLine, "id">
export function measureLine(project: AssignmentProject, line: CableDraft) {
  const fdt = project.features.find(f => f.id === line.fdtId && f.category === "FDT" && f.geometry.type === "Point")
  if (!fdt || fdt.geometry.type !== "Point") throw new Error("FDT tidak tersedia")
  const points: [number, number][] = [[line.origin[0], line.origin[1]]]
  for (const id of line.poleIds) {
    const pole = project.features.find(f => f.id === id && f.category === "Tiang" && f.geometry.type === "Point")
    if (!pole || pole.geometry.type !== "Point") throw new Error(`Tiang ${id} tidak tersedia`)
    points.push([pole.geometry.coordinates[0], pole.geometry.coordinates[1]])
  }
  const segments = points.slice(1).map((point, i) => ({ from: i === 0 ? line.fdtId : line.poleIds[i - 1], to: line.poleIds[i], coordinates: [points[i], point] as [number, number][], meters: distance(points[i], point, { units: "meters" }) }))
  return { segments, total: segments.reduce((sum, s) => sum + s.meters, 0), points, stale: line.origin.some((v, i) => v !== fdt.geometry.coordinates[i]) }
}
export function saveDistributionLine(project: AssignmentProject, draft: CableDraft): AssignmentProject {
  if (draft.number !== 1 && draft.number !== 2) throw new Error("FDT hanya mendukung Line 1 dan Line 2")
  if (!draft.poleIds.length) throw new Error("Pilih minimal satu tiang")
  const measured = validateCableTraversal(project, draft)
  if (measured.stale) throw new Error("Lokasi FDT berubah; batalkan dan gambar ulang line")
  if (measured.segments.some(s => s.meters < 0.01)) throw new Error("Tiang tujuan harus berbeda dari titik sebelumnya/lokasi FDT")
  const id = `${draft.fdtId}:distribution:${draft.number}`
  const line: DistributionLine = { ...draft, id, poleIds: [...draft.poleIds], origin: [...draft.origin] }
  const lines = [...(project.distributionLines ?? []).filter(l => l.id !== id), line]
  const otherStale = lines.some(l => l.fdtId === draft.fdtId && measureLine(project, l).stale)
  return { ...project, distributionLines: lines, distributionStaleFdtIds: otherStale ? project.distributionStaleFdtIds : project.distributionStaleFdtIds?.filter(f => f !== draft.fdtId), revision: project.revision + 1 }
}
export function parseDistributionLines(value: unknown, project: AssignmentProject): DistributionLine[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error("Data line distribusi tidak valid")
  const ids = new Set<string>()
  return value.map(line => {
    if (!line || typeof line !== "object" || typeof line.fdtId !== "string" || ![1, 2].includes(line.number) || line.id !== `${line.fdtId}:distribution:${line.number}` || ids.has(line.id) || !Array.isArray(line.poleIds) || !line.poleIds.length || !line.poleIds.every((id: unknown) => typeof id === "string") || !Array.isArray(line.origin) || line.origin.length !== 2 || !line.origin.every(Number.isFinite)) throw new Error("Line distribusi tersimpan tidak valid")
    validateCableTraversal(project, line)
    ids.add(line.id)
    return line as DistributionLine
  })
}

// Include the FDT's mounting location in visit counts. An out-and-back traversal
// may visit each physical pole twice, but never create a zero-length span.
export function validateCableTraversal(project: AssignmentProject, line: CableDraft) {
  const measurement = measureLine(project, line)
  const visits = new Map<string, number>()
  for (const point of measurement.points) {
    const key = JSON.stringify(point)
    const count = (visits.get(key) ?? 0) + 1
    if (count > 2) throw new Error("Satu tiang maksimal dilewati dua kali (sekali bolak-balik)")
    visits.set(key, count)
  }
  const edges = new Map<string, { direction: string; count: number }>()
  for (const segment of measurement.segments) {
    if (segment.meters < 0.01) throw new Error("Pilih tiang berbeda dari titik terakhir")
    const [a, b] = segment.coordinates.map(p => JSON.stringify(p))
    const key = JSON.stringify([a, b].sort())
    const previous = edges.get(key)
    if (previous && (previous.count >= 2 || previous.direction === `${a}>${b}`)) throw new Error("Ruas yang sama hanya boleh dilalui kembali dengan arah berlawanan")
    edges.set(key, { direction: `${a}>${b}`, count: (previous?.count ?? 0) + 1 })
  }
  return measurement
}
export function traversalStyles(segments: ReturnType<typeof measureLine>["segments"]) {
  const keys = segments.map(s => JSON.stringify(s.coordinates.map(p => JSON.stringify(p)).sort()))
  const counts = new Map<string, number>()
  keys.forEach(key => counts.set(key, (counts.get(key) ?? 0) + 1))
  const seen = new Set<string>()
  return segments.map((segment, index) => {
    const key = keys[index], returning = seen.has(key)
    seen.add(key)
    return { returning, paired: (counts.get(key) ?? 0) > 1, canonicalForward: JSON.stringify(segment.coordinates[0]) < JSON.stringify(segment.coordinates[1]) }
  })
}
