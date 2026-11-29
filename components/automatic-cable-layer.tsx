"use client"

import { Fragment } from "react"
import { CircleMarker, Polyline, Tooltip } from "react-leaflet"
import type { AssignmentProject } from "@/lib/manual-assignments"
import { continuousPaths, networkStale, type AutoPreview } from "@/lib/automatic-cables"
import { formatDropMeters } from "@/lib/drop-plan"

const pathColors = ["#0891b2", "#c026d3"]

export default function AutomaticCableLayer({ project, preview }: { project: AssignmentProject; preview: AutoPreview | null }) {
  const networks = preview
    ? preview.network ? [preview.network] : []
    : (project.automaticNetworks ?? []).filter(network => !networkStale(project, network))

  return <>
    {networks.map(network => {
      const paths = continuousPaths(network.fdtId, network.edges)
      // Older snapshots can store a tree with branches or unoriented edges.
      const displayedPaths = !preview && paths.flat().length !== network.edges.length ? [network.edges] : paths
      return displayedPaths.map((path, index) => {
        const color = pathColors[index % pathColors.length]
        const end = path.at(-1)!
        const [lng, lat] = end.coordinates.at(-1)!
        const label = `Jalur ${index + 1}`
        return <Fragment key={`${network.id}:${path[0].id}`}>
          {path.filter(edge => !edge.manual || !!preview).map(edge =>
            <Polyline key={edge.id} positions={edge.coordinates.map(([x, y]) => [y, x])}
              pathOptions={{ color, weight: 5, dashArray: preview ? index === 0 ? "8 5" : "3 5" : undefined }}>
              <Tooltip sticky>{label} · {formatDropMeters(edge.meters)}{edge.manual && " · Ruas manual digunakan kembali"}</Tooltip>
            </Polyline>
          )}
          {preview && <CircleMarker center={[lat, lng]} radius={18} pathOptions={{ color, fill: false, weight: 4 }}>
            <Tooltip>Ujung {label} · {project.features.find(feature => feature.id === end.to)?.name ?? end.to}</Tooltip>
          </CircleMarker>}
        </Fragment>
      })
    })}
    {preview?.isolated.map(id => {
      const pole = project.features.find(feature => feature.id === id)
      return pole && <CircleMarker key={id} center={pole.coords} radius={16} pathOptions={{ color: "#dc2626", fill: false, weight: 4 }}>
        <Tooltip>Tiang tidak terjangkau · {pole.name}</Tooltip>
      </CircleMarker>
    })}
  </>
}
