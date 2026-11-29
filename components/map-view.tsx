"use client"

import { useEffect, useMemo } from "react"
import { LayersControl, MapContainer, Pane, Polygon, Polyline, TileLayer, Tooltip, useMap } from "react-leaflet"
import L from "leaflet"
import type { FeatureItem } from "@/lib/import-survey"
import type { FatCandidate } from "@/lib/fat-candidates"
import type { FatSimulation } from "@/lib/fat-simulation"
import type { DropPlan, DropRoute } from "@/lib/drop-plan"
import { dropDistanceLabel, type SimulationReview } from "@/lib/simulation-review"
import AutomaticCableLayer from "@/components/automatic-cable-layer"
import type { AutoPreview } from "@/lib/automatic-cables"
import DistributionLinesLayer from "@/components/distribution-lines-layer"
import type { AssignmentProject } from "@/lib/manual-assignments"
import type { CableDraft } from "@/lib/distribution-lines"
import FdtPoleLayer from "@/components/fdt-pole-layer"
import SurveyPointMarker from "@/components/survey-point-marker"
import DropRoutesLayer from "@/components/drop-routes-layer"
import type { FeatureCollection } from "geojson"
import "leaflet/dist/leaflet.css"

type MapViewProps = {
  autoPreview?: AutoPreview | null
  fdtSelection?: { cableMode?: boolean; poles: FeatureItem[]; originId: string | null; targetId: string; onSelect: (id: string) => void }
  previewRoute?: DropRoute | null
  editingHouseId?: string
  showServiceLinks?: boolean
  distributionProject?: AssignmentProject
  cableDraft?: CableDraft | null
  selectedFeatureId?: string
  fitFeatures?: FeatureItem[]
  features: FeatureItem[]
  onSelect: (feature: FeatureItem) => void
  onReady?: (map: L.Map) => void
  showLabels?: boolean
  markerScale?: number
  candidates?: FatCandidate[]
  simulation?: FatSimulation | null
  review: SimulationReview | null
  selectedCandidate?: FatCandidate | null
  onSelectCandidate?: (candidate: FatCandidate) => void
  dropPlan?: DropPlan | null
  showDropLabels?: boolean
  selectedDropRouteId?: string
  selectedHouseId?: string
  onSelectDropRoute: (route: DropRoute) => void
}

function MapInitializer({ onReady, features }: { onReady?: (map: L.Map) => void; features: FeatureItem[] }) {
  const map = useMap()
  useEffect(() => { onReady?.(map) }, [map, onReady])
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => map.invalidateSize({ pan: false }))
    })
    observer.observe(map.getContainer())
    return () => { observer.disconnect(); cancelAnimationFrame(frame) }
  }, [map])
  const ids = features.map(feature => feature.id).join("|")
  useEffect(() => {
    if (!features.length) return
    const collection: FeatureCollection = { type: "FeatureCollection", features: features.map(feature => ({
      type: "Feature", properties: {}, geometry: feature.geometry,
    })) }
    const bounds = L.geoJSON(collection).getBounds()
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 18 })
  }, [map, ids])
  return null
}

const colors: Record<string, string> = { Tiang: "#20a36a", Rumah: "#3b82f6", FAT: "#f59e0b", FDT: "#8b5cf6", "Jalur kabel": "#ef5b5b", "Belum dikategorikan": "#94a3b8" }

export default function MapView({ autoPreview, distributionProject, cableDraft, selectedFeatureId, fdtSelection, previewRoute, editingHouseId, showServiceLinks = true, fitFeatures, features, onSelect, onReady, showLabels, markerScale = 1, candidates = [], simulation, review, selectedCandidate, onSelectCandidate, dropPlan, showDropLabels = false, selectedDropRouteId, selectedHouseId, onSelectDropRoute }: MapViewProps) {
  const previewing = !!autoPreview
  const displayedFeatures = previewing
    ? (distributionProject?.features ?? features).filter(feature => feature.geometry.type === "Point" && ["Tiang", "FAT", "FDT"].includes(feature.category))
    : features
  const permanentLabels = !!showLabels && !previewing
  const chosenBox = simulation?.boxes.find(box => box.candidate.id === selectedCandidate?.id)
  const focusFatId = chosenBox?.candidate.id
  const visibleIds = new Set(displayedFeatures.map(feature => feature.id))
  const highlightedHouses = new Set((chosenBox?.houses ?? selectedCandidate?.houses)?.map(item => item.house.id))
  const splitterByHouse = new Map(simulation?.boxes.flatMap(box => box.splitters.flatMap(splitter => splitter.houses.map(h => [h.house.id, splitter.number] as const))))
  const servedHouses = new Set(simulation?.boxes.flatMap(box => box.houses.map(h => h.house.id)))
  const unservedHouses = new Set(features.filter(f => f.category === "Rumah" && !servedHouses.has(f.id)).map(h => h.id))
  const chosenPoles = new Set(simulation?.boxes.map(box => box.candidate.id))
  const otherCandidates = previewing ? [] : candidates.filter(candidate => !chosenPoles.has(candidate.id) && visibleIds.has(candidate.pole.id))
  const candidatePoles = new Set([...otherCandidates.map(candidate => candidate.pole.id), ...(simulation?.boxes.map(box => box.candidate.pole.id) ?? [])])
  const reviewByHouse = useMemo(() => new Map(review?.drops.map(drop => [drop.house.id, drop])), [review])
  const visibleDrops = useMemo(() => {
    const ids = new Set(features.map(feature => feature.id))
    return (review?.drops ?? []).filter(drop => ids.has(drop.house.id))
  }, [features, review])
  return <MapContainer center={[-6.9147, 107.6098]} zoom={14} maxZoom={22} zoomControl={false} className="relative isolate z-0 h-full w-full">
    <LayersControl position="bottomleft" collapsed={false}>
      <LayersControl.BaseLayer name="Peta jalan">
        <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" maxNativeZoom={19} maxZoom={22} />
      </LayersControl.BaseLayer>
      <LayersControl.BaseLayer checked name="Citra satelit">
        <TileLayer
          attribution='Tiles &copy; <a href="https://www.arcgis.com/home/item.html?id=50c23e4987a44de4ab163e1baeab4a46">Esri</a> &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community'
          url="https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
          maxNativeZoom={19}
          maxZoom={22}
        />
      </LayersControl.BaseLayer>
    </LayersControl>
    <MapInitializer onReady={onReady} features={fitFeatures ?? features} />
    {distributionProject && !fdtSelection && <AutomaticCableLayer project={distributionProject} preview={autoPreview ?? null} />}
    {!previewing && distributionProject && (!fdtSelection || cableDraft) && <DistributionLinesLayer project={distributionProject} draft={cableDraft ?? null} />}
    {fdtSelection ? <FdtPoleLayer {...fdtSelection} /> : <>
    <Pane name="survey-point-markers" style={{ zIndex: 430 }} />
    {!previewing && dropPlan && <DropRoutesLayer drops={visibleDrops} showLabels={showDropLabels} markerScale={markerScale} selectedFatId={focusFatId} selectedHouseId={selectedHouseId} selectedRouteId={selectedDropRouteId} onSelect={onSelectDropRoute} />}
    {!previewing && showServiceLinks && <Pane name="service-estimates" style={{ zIndex: 404 }}>
      {simulation?.boxes.flatMap(box => box.splitters.flatMap(splitter => splitter.houses.map(({ house }) => {
        if (!visibleIds.has(house.id) || reviewByHouse.get(house.id)?.route) return null
        return <Polyline key={JSON.stringify([box.candidate.id, splitter.id, house.id])} positions={[box.candidate.pole.coords, house.coords]} pathOptions={{ color: "#2563eb", dashArray: "5 7", weight: 2, opacity: 0.65 }} eventHandlers={{ click: () => onSelect(house) }}><Tooltip sticky>{reviewByHouse.has(house.id) ? dropDistanceLabel(reviewByHouse.get(house.id)!) : "Hubungan layanan"} · estimasi jarak lurus, belum validasi rute</Tooltip></Polyline>
      })))}
    </Pane>}
    {!previewing && previewRoute?.coordinates && <Pane name="assignment-preview" style={{ zIndex: 425, pointerEvents: "none" }}><Polyline key={previewRoute.id} interactive={false} positions={previewRoute.coordinates.map(p => [p[1], p[0]])} pathOptions={{ color: "#0284c7", dashArray: "3 8", weight: 5, opacity: 0.9 }}><Tooltip permanent>Preview · {previewRoute.status === "estimate" ? "estimasi jarak lurus" : "jalur penyangga terdata"}</Tooltip></Polyline></Pane>}
    {displayedFeatures.map(feature => {
      if (candidatePoles.has(feature.id)) return null
      const focused = feature.id === selectedFeatureId || feature.id === selectedHouseId || feature.id === editingHouseId
      const highlighted = focused || highlightedHouses.has(feature.id)
      const dimmed = !previewing && !!focusFatId && !highlighted && !unservedHouses.has(feature.id)
      const color = splitterByHouse.get(feature.id) === 2 ? "#9333ea" : splitterByHouse.get(feature.id) === 1 ? "#db2777" : highlighted ? (chosenBox ? "#db2777" : "#d97706") :
        unservedHouses.has(feature.id) ? "#dc2626" : servedHouses.has(feature.id) ? "#10b981" : colors[feature.category] ?? colors["Belum dikategorikan"]
      const pathOptions = { color, fillColor: color, opacity: dimmed ? 0.2 : 1, fillOpacity: dimmed ? 0.15 : 0.85, weight: highlighted ? 4 : 2 }
      const eventHandlers = { click: () => onSelect(feature) }
      const label = <Tooltip key={`${permanentLabels && !dimmed}-${markerScale}`} permanent={permanentLabels && !dimmed} className="survey-map-label">{feature.name}{splitterByHouse.has(feature.id) ? ` · Splitter ${splitterByHouse.get(feature.id)}` : unservedHouses.has(feature.id) ? " · Belum terlayani" : servedHouses.has(feature.id) ? " · Terlayani sementara" : ""}</Tooltip>
      const { geometry } = feature
      if (geometry.type === "LineString") return <Polyline key={feature.id} positions={geometry.coordinates.map(p => [p[1], p[0]])} pathOptions={pathOptions} eventHandlers={eventHandlers}>{label}</Polyline>
      if (geometry.type === "Polygon") return <Polygon key={feature.id} positions={geometry.coordinates.map(ring => ring.map(p => [p[1], p[0]] as [number, number]))} pathOptions={{ ...pathOptions, fillOpacity: 0.25 }} eventHandlers={eventHandlers}>{label}</Polygon>
      return <SurveyPointMarker focused={focused} scale={markerScale} key={feature.id} kind={feature.category === "Rumah" ? "house" : feature.category === "Tiang" ? "pole" : feature.category === "FAT" ? "fat" : feature.category === "FDT" ? "fdt" : "other"}
        position={feature.coords} color={color} highlighted={highlighted} dimmed={dimmed} unserved={unservedHouses.has(feature.id)} title={`${feature.name}${unservedHouses.has(feature.id) ? " · Belum terlayani" : ""}`} onClick={() => onSelect(feature)}>{label}</SurveyPointMarker>
    })}
    {otherCandidates.map((candidate, index) => <SurveyPointMarker scale={markerScale} key={`candidate-${candidate.id}`} kind="candidate" position={candidate.pole.coords}
      color="#b45309" highlighted={selectedCandidate?.id === candidate.id} dimmed={!!focusFatId} title={candidate.pole.name} onClick={() => onSelectCandidate?.(candidate)}>
      <Tooltip key={`${permanentLabels && !focusFatId}-${markerScale}`} permanent={permanentLabels && !focusFatId} direction="top" offset={[0, -12 * markerScale]} className="survey-map-label">
        #{index + 1} Kandidat FAT · {candidate.pole.name}
      </Tooltip>
    </SurveyPointMarker>)}
    {simulation?.boxes.filter(box => visibleIds.has(box.candidate.pole.id) || box.houses.some(h => visibleIds.has(h.house.id))).map((box, index) => <SurveyPointMarker scale={markerScale} key={`selected-fat-${box.candidate.id}`} kind="fat" position={box.candidate.pole.coords}
      color="#059669" highlighted={focusFatId === box.candidate.id} dimmed={!previewing && !!focusFatId && focusFatId !== box.candidate.id} title={`FAT ${box.candidate.id}`} onClick={() => onSelectCandidate?.(box.candidate)}>
      <Tooltip key={`${permanentLabels && (!focusFatId || focusFatId === box.candidate.id)}-${markerScale}`} permanent={permanentLabels && (!focusFatId || focusFatId === box.candidate.id)} direction="top" offset={[0, -14 * markerScale]} className="survey-map-label">
        FAT {index + 1} · {box.candidate.pole.name}
      </Tooltip>
    </SurveyPointMarker>)}
    </>}
  </MapContainer>
}
