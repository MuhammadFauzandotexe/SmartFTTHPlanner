import { networkStale } from "./automatic-cables"
import JSZip from "jszip"
import type { Geometry, Position } from "geojson"
import type { AssignmentProject } from "./manual-assignments"
import type { PlanningConfig } from "./planning-config"
import { buildSimulationReview } from "./simulation-review"
import { revalidateDropPlan } from "./drop-plan"
import { measureLine, traversalStyles } from "./distribution-lines"
import { saveAssignmentProject } from "./project-storage"

const xml = (value: unknown) => String(value ?? "").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;")
const coordinates = (positions: Position[]) => positions.map(p => p.slice(0, 3).join(",")).join(" ")
function geometryKml(geometry: Geometry): string {
  if (geometry.type === "Point") return `<Point><coordinates>${coordinates([geometry.coordinates])}</coordinates></Point>`
  if (geometry.type === "LineString") return `<LineString><tessellate>1</tessellate><coordinates>${coordinates(geometry.coordinates)}</coordinates></LineString>`
  if (geometry.type === "Polygon") return `<Polygon>${geometry.coordinates.map((ring, i) => `<${i ? "inner" : "outer"}BoundaryIs><LinearRing><coordinates>${coordinates(ring)}</coordinates></LinearRing></${i ? "inner" : "outer"}BoundaryIs>`).join("")}</Polygon>`
  throw new Error("Geometri tidak didukung")
}
function placemark(id: string, name: string, geometry: Geometry, style: string, data: Record<string, unknown>) {
  return `<Placemark id="p-${Array.from(id).map(c => c.codePointAt(0)!.toString(16)).join("-")}"><name>${xml(name)}</name><styleUrl>#${style}</styleUrl><ExtendedData>${Object.entries(data).map(([key, value]) => `<Data name="${xml(key)}"><value>${xml(typeof value === "object" && value !== null ? JSON.stringify(value) : value)}</value></Data>`).join("")}</ExtendedData>${geometryKml(geometry)}</Placemark>`
}
const folder = (name: string, items: string[], visible = true) => `<Folder><name>${xml(name)}</name><visibility>${Number(visible)}</visibility>${items.join("")}</Folder>`
const colorStyles: Record<string, string> = { pole: "ff69a320", house: "fff6823b", unserved: "ff2626dc", fat: "ff699605", fdt: "ffd9286d", other: "ffb8a394", verified: "ff699605", estimate: "ffeb6325", problem: "ff2626dc", line1: "ffa16903", return1: "ffed3a7c", line2: "ff0c41c2", return2: "ff5d18be", stale: "ff808080", splitter1: "ff7727db", splitter2: "ffea3393" }
function styles() {
  return Object.entries(colorStyles).map(([id, color]) => `<Style id="${id}"><IconStyle><scale>${id === "fdt" ? 1.3 : 1}</scale><Icon><href>icons/${["fat", "fdt", "pole", "house", "unserved"].includes(id) ? id : "other"}.png</href></Icon><hotSpot x="0.5" y="0.5" xunits="fraction" yunits="fraction"/></IconStyle><LabelStyle><scale>0.7</scale></LabelStyle><LineStyle><color>${color}</color><width>${id.startsWith("return") ? 2 : 4}</width></LineStyle><PolyStyle><color>44808080</color></PolyStyle></Style>`).join("")
}
export function projectKml(project: AssignmentProject, config: PlanningConfig): string {
  const plan = project.plan ? revalidateDropPlan(project.plan, config) : null
  const review = project.simulation ? buildSimulationReview(project.simulation, plan, config) : null
  const owners = new Map(project.simulation?.boxes.flatMap(box => box.splitters.flatMap(s => s.houses.map(item => [item.house.id, { fatId: box.candidate.id, splitterId: s.id, number: s.number }] as const))))
  const surveyed = project.features.map(feature => {
    const owner = owners.get(feature.id)
    const status = feature.category === "Rumah" ? owner ? "Terlayani sementara; lihat status rute" : "Belum terlayani" : undefined
    const style = feature.category === "FDT" ? "fdt" : feature.category === "FAT" ? "fat" : feature.category === "Tiang" ? "pole" : feature.category === "Rumah" ? owner ? `splitter${owner.number}` : "unserved" : "other"
    return placemark(`survey-${feature.id}`, feature.name, feature.geometry, style, { id: feature.id, category: feature.category, source: feature.file, description: feature.description, mounting_pole_id: feature.mountingPoleId, drop_support: feature.dropSupport ?? false, status, fat_id: owner?.fatId, cluster_id: owner?.splitterId, manual_decision: project.decisions[feature.id], distribution_stale: project.distributionStaleFdtIds?.includes(feature.id) ?? false })
  })
  const fats = (project.simulation?.boxes ?? []).map(box => folder(`FAT · ${box.candidate.id}`, [
    placemark(`fat-${box.candidate.id}`, `FAT · ${box.candidate.pole.name}`, box.candidate.pole.geometry, "fat", { fat_id: box.candidate.id, pole_id: box.candidate.pole.id, approved: project.approvedFatIds.includes(box.candidate.id), used_ports: box.houses.length, capacity: box.candidate.maxCapacity, house_ids: box.houses.map(h => h.house.id) }),
    folder("Splitter / cluster (metadata)", box.splitters.map(s => placemark(`splitter-${s.id}`, `Splitter ${s.number} · ${s.id}`, box.candidate.pole.geometry, `splitter${s.number}`, { splitter_id: s.id, fat_id: box.candidate.id, ports: 8, used_ports: s.houses.length, house_ids: s.houses.map(h => h.house.id) })), false),
  ]))
  const drops = (review?.drops ?? []).map(drop => {
    const box = project.simulation!.boxes.find(b => b.candidate.id === drop.fatId)!
    const geometry: Geometry = drop.coordinates ? { type: "LineString", coordinates: drop.coordinates } : !drop.route ? { type: "LineString", coordinates: [[box.candidate.pole.coords[1], box.candidate.pole.coords[0]], [drop.house.coords[1], drop.house.coords[0]]] } : drop.house.geometry
    return placemark(`drop-${drop.id}`, `${drop.coordinates || !drop.route ? drop.basis === "estimate" ? "Estimasi drop" : "Drop" : "Masalah drop"} · ${drop.house.name}`, geometry, drop.status === "verified" ? "verified" : drop.status === "violation" || drop.status === "unresolved" ? "problem" : "estimate", { route_id: drop.id, house_id: drop.house.id, fat_id: drop.fatId, splitter_id: drop.splitterId, status: drop.status, basis: drop.basis, length_m: drop.lengthMeters, last_span_m: drop.lastSpanMeters, max_drop_m: config.maxDropLengthMeters, reason: drop.route?.reason, field_verified: false })
  })
  const oldDrops = (project.plan?.routes ?? []).filter(route => route.coordinates && !plan?.routes.find(current => current.id === route.id)?.coordinates).map(route => placemark(`old-drop-${route.id}`, `STALE · Drop ${route.house.name}`, { type: "LineString", coordinates: route.coordinates! }, "stale", { route_id: route.id, house_id: route.house.id, fat_id: route.fatId, stale: true, length_m: route.lengthMeters, active_limit_m: config.maxDropLengthMeters, status: "Referensi lama; tidak memenuhi konfigurasi aktif" }))
  const active: string[] = [], stale: string[] = []
  for (const line of project.distributionLines ?? []) {
    const measurement = measureLine(project, line), traversals = traversalStyles(measurement.segments)
    const data = { line_id: line.id, fdt_id: line.fdtId, line_number: line.number, pole_ids: line.poleIds, total_length_m: measurement.total, stale: measurement.stale, basis: "Estimasi geodesik antar-ti­ang; belum termasuk cadangan/lendutan", origin: line.origin }
    const contents = [placemark(`distribution-${line.id}`, `Line ${line.number} · Total ${measurement.total.toFixed(1)} m${measurement.stale ? " · PERLU DIGAMBAR ULANG" : " · estimasi"}`, { type: "LineString", coordinates: measurement.points }, measurement.stale ? "stale" : `line${line.number}`, data), folder("Ruas masuk / keluar", measurement.segments.map((segment, i) => placemark(`segment-${line.id}-${i}`, `L${line.number} R${i + 1} · ${traversals[i].returning ? "Masuk" : "Keluar"} · ${segment.meters.toFixed(1)} m`, { type: "LineString", coordinates: segment.coordinates }, measurement.stale ? "stale" : `${traversals[i].returning ? "return" : "line"}${line.number}`, { ...data, from_id: segment.from, to_id: segment.to, segment_index: i + 1, length_m: segment.meters, direction: traversals[i].returning ? "return" : "outbound" }))) ]
    ;(measurement.stale ? stale : active).push(folder(`${line.fdtId} · Line ${line.number}`, contents))
  }
  const automatic = (project.automaticNetworks ?? []).map(network => {
    const isStale = networkStale(project, network)
    return folder(`Pohon otomatis · ${network.fdtId}${isStale ? " · STALE" : ""}`, network.edges.filter(edge => !edge.manual).map(edge => placemark(`auto-${network.id}-${edge.id}`, `Distribusi otomatis · ${edge.meters.toFixed(1)} m`, { type: "LineString", coordinates: edge.coordinates }, isStale ? "stale" : "verified", { network_id: network.id, fdt_id: network.fdtId, from_id: edge.from, to_id: edge.to, length_m: edge.meters, total_physical_m: network.edges.reduce((sum,e)=>sum+e.meters,0), basis: network.basis, optimality: network.status, field_verified: false, stale: isStale })), !isStale)
  })
  const chosen = new Set(project.simulation?.boxes.map(b => b.candidate.id))
  const candidates = (project.candidates ?? []).filter(c => !chosen.has(c.id)).map(c => placemark(`candidate-${c.id}`, `Kandidat FAT · ${c.pole.name}`, c.pole.geometry, "other", { candidate_id: c.id, status: "Provisional; bukan alokasi aktif", potential_houses: c.potentialCount }))
  return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Smart FTTH · Proyek lengkap</name><description>Seluruh komponen tersimpan, tanpa filter tampilan. Draft belum disimpan tidak disertakan. Panjang estimasi bukan verifikasi pemasangan lapangan.</description>${styles()}${folder("Data survei dan FDT", surveyed)}${folder("Rancangan FAT dan cluster", fats)}${folder("Layanan rumah dan kabel drop", drops)}${folder("Referensi drop lama — STALE", oldDrops, false)}${folder("Line distribusi manual", active)}${folder("Pohon distribusi otomatis", automatic)}${folder("Referensi distribusi lama — STALE", stale, false)}${folder("Kandidat FAT — bukan layanan aktif", candidates, false)}</Document></kml>`
}
export async function exportProjectKmz(project: AssignmentProject, config: PlanningConfig): Promise<ArrayBuffer> {
  const zip = new JSZip()
  zip.file("doc.kml", projectKml(project, config))
  saveAssignmentProject({ setItem: (_key, value) => { zip.file("project.json", value) } }, project, config)
  zip.file("README.txt", "Smart FTTH: doc.kml berisi seluruh komponen tersimpan. project.json adalah snapshot cadangan aplikasi; impor KML/KMZ saat ini hanya membaca geometri KML, bukan memulihkan snapshot proyek. Folder referensi stale dan kandidat dinonaktifkan secara default. Estimasi bukan jalur terverifikasi lapangan. Koordinat asli dipertahankan; offset visual Leaflet tidak diekspor.")
  for (const [name, png] of Object.entries(KMZ_ICONS)) zip.file(`icons/${name}.png`, png, { base64: true })
  return zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" })
}
const KMZ_ICONS: Record<string, string> = {"pole": "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAiElEQVR4nO3TQQ6AMAhE0R7F83mtHlT3pAiFARrDJG79rzaO0dvYo1xZGA7hXnzNe/lAIdqoFpMadyFQcTMCGV8h0uNbiKg4RaSfXvUVjgFExcVraEADjgGU/4ZlgIxr+IxHfwXx9JEIdZwCEAg6EYBEmOIohCvOISQMN1NcA5HmDlsh8PCv9wLawuo7g/IYawAAAABJRU5ErkJggg==", "house": "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAh0lEQVR4nO3TQQ6AMAhE0d7L23nobnVPilAYoDFM4tb/auMYvY09ypWF4RDuxdc9lw8Uoo1qMalxFwIVNyOQ8RUiPb6FiIpTRPrpVV/hGEBUXLyGBjTgGED5b1gGyLiGz3j0VxBPH4lQxykAgaATAUiEKY5CuOIcQsJwM8U1EGnusBUCD/96L6EP1Mp8j4cLAAAAAElFTkSuQmCC", "unserved": "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAh0lEQVR4nO3TQQ6AMAhE0Z6m9z+Qd9E9KYXCAI1hErf+VxvH6B3sVa4sDIdwL37mXD5QiDaqxaTGXQhU3IxAxleI9PgRIipOEemnV32FawBRcfEaGtCAawDlv2EZIOMatvHoryCePhKhjlMAAkEnApAIUxyFcMU5hIThZoprINLcYSsEHv71PgZm4Xs8oaIoAAAAAElFTkSuQmCC", "fat": "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAh0lEQVR4nO3TQQ6AMAhE0W48rBfqdXVPilAYoDFM4tb/auMYvY09ypWF4RDuxde8lw8Uoo1qMalxFwIVNyOQ8RUiPb6FiIpTRPrpVV/hGEBUXLyGBjTgGED5b1gGyLiGz3j0VxBPH4lQxykAgaATAUiEKY5CuOIcQsJwM8U1EGnusBUCD/96L+t1onskP9m3AAAAAElFTkSuQmCC", "fdt": "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAiElEQVR4nO3TQQ6AMAhE0R7Hy3ngnkb3pAiFARrDJG79rzaO0dvYo1xZGA7hXnxfc/lAIdqoFpMadyFQcTMCGV8h0uNbiKg4RaSfXvUVjgFExcVraEADjgGU/4ZlgIxr+IxHfwXx9JEIdZwCEAg6EYBEmOIohCvOISQMN1NcA5HmDlsh8PCv9wIp7FwK4yEkHwAAAABJRU5ErkJggg==", "other": "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAiUlEQVR4nO3TQQ6AMAhE0d5/7Q28RG+ne1KEwgCNYRK3/lcbx+ht7FGuLAyHcC++7rl8oBBtVItJjbsQqLgZgYyvEOnxLURUnCLST6/6CscAouLiNTSgAccAyn/DMkDGNXzGo7+CePpIhDpOAQgEnQhAIkxxFMIV5xAShpsproFIc4etEHj413sBn3892clnxJAAAAAASUVORK5CYII="}
