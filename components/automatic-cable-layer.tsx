"use client"
import { CircleMarker, Polyline, Tooltip } from "react-leaflet"
import type { AssignmentProject } from "@/lib/manual-assignments"
import { networkStale, type AutoPreview } from "@/lib/automatic-cables"
import { formatDropMeters } from "@/lib/drop-plan"
export default function AutomaticCableLayer({project,preview}:{project:AssignmentProject;preview:AutoPreview|null}) {
 const networks=preview ? preview.network ? [preview.network] : [] : (project.automaticNetworks??[]).filter(n=>!networkStale(project,n))
 const branches = new Set(preview?.designs?.find(d=>d.network===preview.network)?.metrics.branchIds)
 return <>{networks.flatMap(n=>n.edges.filter(e=>!e.manual||preview?.network===n).map(e=><Polyline key={`${n.id}:${e.id}`} positions={e.coordinates.map(p=>[p[1],p[0]])} pathOptions={{color:preview?.network===n?"#0891b2":"#0f766e",weight:4,dashArray:preview?.network===n?"4 7":undefined}}><Tooltip sticky>{e.manual ? "Ruas manual digunakan kembali" : "Distribusi otomatis"} · {formatDropMeters(e.meters)} · {n.basis==="corridor"?"koridor terdata":"estimasi"}</Tooltip></Polyline>))}{preview?.network?.nodes.filter(node=>branches.has(node.id)).map(node=>
   <CircleMarker key={`branch:${node.id}`} center={[node.coordinates[1],node.coordinates[0]]} radius={17}
     pathOptions={{color:"#b45309",weight:4,fill:false}}><Tooltip>Tiang bercabang · {node.id}</Tooltip></CircleMarker>
 )}{preview?.terminalIds?.map(id=>{
   const pole=project.features.find(f=>f.id===id)
   return pole && <CircleMarker key={`terminal:${id}`} center={pole.coords} radius={16} pathOptions={{color:"#b45309",fill:false,weight:4,dashArray:"5 3"}}>
     <Tooltip>Ujung wajib · {pole.name}</Tooltip></CircleMarker>
 })}{preview?.isolated.map(id=>{const f=project.features.find(f=>f.id===id);return f?<CircleMarker key={id} center={f.coords} radius={15} pathOptions={{color:"#dc2626",fill:false,weight:3}}><Tooltip>Tiang tidak terjangkau · {id}</Tooltip></CircleMarker>:null})}</>
}
