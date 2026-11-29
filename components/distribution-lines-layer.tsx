"use client"
import { useEffect, useMemo, useState } from "react"
import { Polyline, Tooltip, useMap } from "react-leaflet"
import L from "leaflet"
import type { AssignmentProject } from "@/lib/manual-assignments"
import { measureLine, traversalStyles, type CableDraft } from "@/lib/distribution-lines"
import { formatDropMeters } from "@/lib/drop-plan"

export default function DistributionLinesLayer({ project, draft }: { project: AssignmentProject; draft: CableDraft | null }) {
  const map = useMap()
  const [viewport, setViewport] = useState(0)
  useEffect(() => {
    let frame = 0
    const refresh = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => setViewport(v => v + 1)) }
    map.on("zoomend moveend resize", refresh)
    return () => { map.off("zoomend moveend resize", refresh); cancelAnimationFrame(frame) }
  }, [map])
  const lines = useMemo(() => [...(project.distributionLines ?? []).filter(l => !draft || l.fdtId === draft.fdtId && l.number !== draft.number), ...(draft ? [{ ...draft, id: "draft" }] : [])].flatMap(line => {
    try { const measurement = measureLine(project, line); return measurement.stale ? [] : [{ line, measurement, styles: traversalStyles(measurement.segments) }] } catch { return [] }
  }), [project, draft])
  // Offset only the drawn paths in screen pixels. Survey geometry and measured
  // cable lengths always use the original coordinates, including the return leg.
  const rendered = useMemo(() => lines.map(item => ({ ...item, paths: item.measurement.segments.map((segment, index) => {
    const style = item.styles[index]
    if (!style.paired) return segment.coordinates.map(p => [p[1], p[0]] as [number, number])
    const a = map.latLngToLayerPoint([segment.coordinates[0][1], segment.coordinates[0][0]])
    const b = map.latLngToLayerPoint([segment.coordinates[1][1], segment.coordinates[1][0]])
    const length = a.distanceTo(b)
    if (!length) return segment.coordinates.map(p => [p[1], p[0]] as [number, number])
    const sign = (style.canonicalForward ? 1 : -1) * (style.returning ? -1 : 1)
    const shift = L.point(-(b.y - a.y) / length * 4 * sign, (b.x - a.x) / length * 4 * sign)
    return [a, b].map(point => map.layerPointToLatLng(point.add(shift)))
  }) })), [lines, map, viewport])
  return <>{rendered.map(({ line, measurement, styles, paths }) => measurement.segments.map((segment, index) => {
    const returning = styles[index].returning
    return <Polyline key={`${line.id}:${index}`} positions={paths[index]} interactive={!draft} pathOptions={{ color: line.number === 1 ? returning ? "#7c3aed" : "#0369a1" : returning ? "#be185d" : "#c2410c", weight: line.id === "draft" ? 5 : 4, dashArray: returning ? "3 6" : line.id === "draft" ? "6 5" : "12 3" }}><Tooltip permanent={!!draft || index === measurement.segments.length - 1} direction={returning ? "bottom" : "top"} offset={[0, returning ? 5 : -5]}>Line {line.number} · {returning ? "Kembali / masuk" : "Pergi / keluar"} · ruas {index + 1} · {formatDropMeters(segment.meters)}{index === measurement.segments.length - 1 ? ` · Total ${formatDropMeters(measurement.total)}` : ""} · estimasi</Tooltip></Polyline>
  }))}</>
}
