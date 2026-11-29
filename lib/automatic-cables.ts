import { bearing, distance, length, lineString } from "@turf/turf"
import type { AssignmentProject } from "./manual-assignments"
import { measureLine } from "./distribution-lines"
export type CableNode = { id: string; coordinates: [number, number] }
export type CableEdge = { id: string; from: string; to: string; coordinates: [number, number][]; meters: number; manual?: boolean }
export type AutomaticNetwork = { id: string; fdtId: string; nodes: CableNode[]; poleIds: string[]; edges: CableEdge[]; basis: "corridor" | "estimate"; status: "optimal" | "valid-unproven"; maxSpan: number; constraintsSignature?: string }
export type CableDesign = { labels: DesignLabel[]; network: AutomaticNetwork; metrics: TreeMetrics }
export type AutoPreview = { suggestedMaxSpan?: number; terminalIds?: string[]; designs?: CableDesign[]; status: "optimal" | "valid-unproven" | "infeasible" | "timeout"; reason: string; isolated: string[]; network?: AutomaticNetwork; revision: number }
const key = (p: number[]) => JSON.stringify(p.slice(0, 2))
const equal = (a: number[], b: number[]) => Math.abs(a[0] - b[0]) < 1e-10 && Math.abs(a[1] - b[1]) < 1e-10
const cross = (a: number[], b: number[], c: number[]) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
const on = (p: number[], a: number[], b: number[]) => Math.abs(cross(a,b,p)) < 1e-13 && p[0] >= Math.min(a[0],b[0])-1e-10 && p[0] <= Math.max(a[0],b[0])+1e-10 && p[1] >= Math.min(a[1],b[1])-1e-10 && p[1] <= Math.max(a[1],b[1])+1e-10
// Full polyline intersection test: overlap or contact is only legal at a common
// modeled endpoint ID. Bends are geometry, not implicit splice nodes.
export function cableConflict(a: CableEdge, b: CableEdge): boolean {
  const endpoint = (e: CableEdge, p: number[]) => equal(e.coordinates[0],p) ? e.from : equal(e.coordinates.at(-1)!,p) ? e.to : null
  for(let i=1;i<a.coordinates.length;i++) for(let j=1;j<b.coordinates.length;j++) {
    const p=a.coordinates[i-1], q=a.coordinates[i], r=b.coordinates[j-1], s=b.coordinates[j]
    const contacts=[p,q,r,s].filter(v=>on(v,p,q)&&on(v,r,s))
    const unique=contacts.filter((v,k)=>contacts.findIndex(w=>equal(v,w))===k)
    if(unique.length>1) return true
    if(unique.length===1) { const x=unique[0], id=endpoint(a,x); if(!id || id!==endpoint(b,x)) return true; continue }
    if(cross(p,q,r)*cross(p,q,s)<0 && cross(r,s,p)*cross(r,s,q)<0) return true
  }
  return false
}
function selfConflict(edge:CableEdge) {
  for(let i=1;i<edge.coordinates.length;i++)for(let j=1;j<i-1;j++) {
    const a:CableEdge={...edge,from:`v${i-1}`,to:`v${i}`,coordinates:edge.coordinates.slice(i-1,i+1)}
    const b:CableEdge={...edge,from:`v${j-1}`,to:`v${j}`,coordinates:edge.coordinates.slice(j-1,j+1)}
    if(cableConflict(a,b))return true
  }
  return false
}
function join(parent: number[], a: number, b: number) {
  const root=(x:number):number=>parent[x]===x?x:root(parent[x]); a=root(a); b=root(b)
  if(a===b)return false; parent[b]=a; return true
}
type DesignLabel = "Kabel terpendek" | "Seimbang" | "Cabang minimum"
type TreeMetrics = {
  meters: number
  branchIds: string[]
  newBranches: number
  maxDegree: number
  outlets: number
}
type Tree = { edges: CableEdge[]; metrics: TreeMetrics }
type TreeResult = {
  tryLonger?: boolean
  isolated?: string[]
  terminalIds?: string[]
  status: AutoPreview["status"]
  reason: string
  edges: CableEdge[]
  designs?: (Tree & { labels: DesignLabel[] })[]
}

// Input edges are unique physical spans. External degrees count manual spans
// incident to a target but continuing outside the selected area.
export function treeMetrics(root: string, edges: CableEdge[], external = new Map<string, number>()): TreeMetrics {
  const degrees = new Map(external), manual = new Map(external)
  let meters = 0
  for (const edge of edges) {
    meters += edge.meters
    for (const id of [edge.from, edge.to]) {
      degrees.set(id, (degrees.get(id) ?? 0) + 1)
      if (edge.manual) manual.set(id, (manual.get(id) ?? 0) + 1)
    }
  }
  const poles = [...degrees].filter(([id]) => id !== root)
  const branchIds = poles.filter(([, degree]) => degree >= 3).map(([id]) => id)
  return { meters, branchIds, newBranches: branchIds.filter(id => (manual.get(id) ?? 0) < 3).length,
    maxDegree: Math.max(0, ...poles.map(([, degree]) => degree)), outlets: degrees.get(root) ?? 0 }
}
// Orient physical spans away from the FDT, regardless of survey drawing order.
// Check the initial heading too: a chord can first approach the root even when
// its far endpoint is farther away. Ignore sub-centimetre heading noise.
function outwardSpan(root: CableNode, edge: CableEdge): CableEdge | null {
  const points = edge.coordinates
  const radius = (p: [number, number]) => distance(root.coordinates,p,{units:"meters"})
  const first = radius(points[0]), last = radius(points[points.length-1])
  if (first === last) return null
  const oriented = first < last ? edge : {...edge,from:edge.to,to:edge.from,coordinates:[...points].reverse()}
  let previous = Math.min(first,last)
  for (let i=1;i<points.length;i++) {
    const a=oriented.coordinates[i-1], b=oriented.coordinates[i], next=radius(b)
    if (next < previous - 1e-6) return null
    if (!equal(a,root.coordinates) && !equal(a,b)) {
      const angle = (bearing(a,b) - bearing(a,root.coordinates)) * Math.PI / 180
      // The inward component of the span is not the decrease in radius.
      // At a near-tangent bend the closest point can be only millimetres
      // nearer even when the projected span component is several metres.
      if (Math.cos(angle)>0) {
        const earthRadius=6371008.8
        const nearestRadius=earthRadius*Math.asin(Math.abs(Math.sin(previous/earthRadius)*Math.sin(angle)))
        if(previous-nearestRadius>0.01) return null
      }
    }
    previous=next
  }
  return oriented
}

export function solveCableTree(nodes: CableNode[], candidates: CableEdge[], fixed: CableEdge[] = [], budgetMs=1800,
  _tolerance=10, external=new Map<string, number>()): TreeResult {
  const deadline=Date.now()+budgetMs, root=nodes[0]
  const fail=(reason:string,status:TreeResult["status"]="infeasible"):TreeResult=>({status,reason,edges:[]})
  const timeout=()=>fail("Pencarian berhenti sebelum menemukan jalur maju lengkap.","timeout")
  if(Date.now()>deadline) return timeout()
  const degree=new Map(external)
  const selected:CableEdge[]=[]
  const attached=new Set<string>()
  const index=new Map(nodes.map((n,i)=>[n.id,i]))
  const parent=nodes.map((_,i)=>i)
  for(const edge of fixed) {
    if(!join(parent,index.get(edge.from)!,index.get(edge.to)!)) return fail("Kabel manual membentuk siklus.")
  }
  function changeDegree(e:CableEdge,delta:number) {
    for(const id of [e.from,e.to]) degree.set(id,(degree.get(id)??0)+delta)
  }
  function available(e:CableEdge) {
    return (degree.get(e.from)??0)<2 && (degree.get(e.to)??0)<2 &&
      !selected.some(other=>cableConflict(e,other))
  }
  for(const edge of fixed) {
    const directed=outwardSpan(root,edge)
    if(!directed || selfConflict(edge) || attached.has(directed.to) || !available(directed))
      return fail("Ruas manual wajib membentuk percabangan, persilangan, atau berbalik ke arah FDT.")
    selected.push(directed); attached.add(directed.to); changeDegree(directed,1)
  }
  if([...degree.values()].some(d=>d>2)) return fail("Sambungan existing sudah memiliki lebih dari dua ruas pada satu titik.")
  const incoming=new Map(nodes.filter(n=>n.id!==root.id&&!attached.has(n.id)).map(n=>[n.id,[] as CableEdge[]]))
  for(const candidate of candidates) {
    if(Date.now()>deadline) return timeout()
    const e=outwardSpan(root,candidate)
    if(e && incoming.has(e.to) && !selfConflict(e) && available(e)) incoming.get(e.to)!.push(e)
  }
  // With strictly increasing endpoint radii, one incoming span per pole
  // guarantees reachability from the only parentless node and excludes cycles.
  const isolated=[...incoming].filter(([,options])=>!options.length).map(([id])=>id)
  if(isolated.length) return {...fail(`${isolated.length} tiang tidak memiliki ruas masuk yang maju dari arah FDT. Periksa tiang bertanda merah.`),isolated,tryLonger:true}

  // A line can end at only one pole. The outward DAG also gives a lower
  // bound on the number of lines via minimum vertex-disjoint path cover.
  const successors=new Map(nodes.slice(1).map(n=>[n.id,new Set<string>()]))
  for(const e of selected) successors.get(e.from)?.add(e.to)
  for(const options of incoming.values()) for(const e of options) successors.get(e.from)?.add(e.to)
  const terminalIds=[...successors].filter(([,next])=>!next.size).map(([id])=>id)
  const availableLines=2-(external.get(root.id)??0)
  const matched=new Map<string,string>()
  function augment(id:string,seen:Set<string>):boolean {
    for(const next of successors.get(id)!) {
      if(seen.has(next)) continue
      seen.add(next)
      const previous=matched.get(next)
      if(previous===undefined || augment(previous,seen)) {matched.set(next,id);return true}
    }
    return false
  }
  for(const id of successors.keys()) {
    if(Date.now()>deadline) return timeout()
    augment(id,new Set())
  }
  const required=successors.size-matched.size
  if(required>availableLines) {
    const detail=terminalIds.length ? ` ${terminalIds.length} tiang yang hanya bisa menjadi ujung line ditandai jingga.` : ""
    return {...fail(`Pada kandidat saat ini diperlukan minimal ${required} line maju. FDT menyediakan ${availableLines} keluaran untuk cakupan ini.${detail} Coba persempit cakupan tiang di peta.`),terminalIds,tryLonger:true}
  }
  const groups=[...incoming.values()].sort((a,b)=>a.length-b.length)
  for(const group of groups) group.sort((a,b)=>a.meters-b.meters || a.id.localeCompare(b.id))
  const lower=Array(groups.length+1).fill(0)
  for(let i=groups.length-1;i>=0;i--) lower[i]=lower[i+1]+groups[i][0].meters
  let best:CableEdge[]|undefined, cost=Infinity, bestMax=Infinity, visited=0, stopped=false
  const minimumMax=nodes.length>3 ? 2 : 0
  function search(i:number,meters:number) {
    if(++visited>60000 || Date.now()>deadline) {stopped=true;return}
    if(meters+lower[i]>cost+1e-8 || (bestMax===minimumMax && meters+lower[i]>=cost-1e-8)) return
    if(i===groups.length) {
      const max=treeMetrics(root.id,selected,external).maxDegree
      if(meters<cost-1e-8 || max<bestMax) {best=[...selected];cost=meters;bestMax=max}
      return
    }
    for(const e of groups[i]) {
      if(!available(e)) continue
      selected.push(e);changeDegree(e,1)
      search(i+1,meters+e.meters)
      selected.pop();changeDegree(e,-1)
      if(stopped) return
    }
  }
  search(0,selected.reduce((sum,e)=>sum+e.meters,0))
  if(!best) return stopped ? timeout() : {...fail("Tidak ada kombinasi ruas maju yang dapat mencakup semua tiang sekaligus dengan batas dua line, kapasitas tiang, dan larangan persilangan. Coba persempit cakupan di peta."),tryLonger:true}
  const design={edges:best,metrics:treeMetrics(root.id,best,external),labels:["Kabel terpendek","Seimbang","Cabang minimum"] as DesignLabel[]}
  return {edges:best,designs:[design],status:stopped?"valid-unproven":"optimal",reason:stopped?"Terbaik ditemukan dalam batas pencarian.":"Optimal pada kandidat jalur maju."}
}
export function suggestedSpan(project:AssignmentProject) {
  const poles=project.features.filter(f=>f.category==="Tiang"&&f.geometry.type==="Point")
  const nearest=poles.map(p=>Math.min(...poles.filter(q=>q.id!==p.id).map(q=>distance([p.coords[1],p.coords[0]],[q.coords[1],q.coords[0]],{units:"meters"})).filter(d=>d>0.01))).filter(Number.isFinite).sort((a,b)=>a-b)
  return nearest.length?Math.max(1,Math.ceil(nearest[Math.floor(nearest.length/2)]*3)):150
}
export function buildAutomaticNetwork(project:AssignmentProject,fdtId:string,poleIds:string[],maxSpan:number,tolerance=10):AutoPreview {
  const fail=(reason:string,status:AutoPreview["status"]="infeasible",isolated:string[]=[]):AutoPreview=>({status,reason,isolated,revision:project.revision})
  const fdt=project.features.find(f=>f.id===fdtId&&f.category==="FDT"&&f.geometry.type==="Point")
  if(!fdt||!Number.isFinite(maxSpan)||maxSpan<=0)return fail("Pilih FDT existing dan batas jarak positif.")
  if(!Number.isFinite(tolerance)||tolerance<0)return fail("Toleransi panjang harus nol atau positif.")
  const targets=project.features.filter(f=>poleIds.includes(f.id)&&f.category==="Tiang"&&f.geometry.type==="Point")
  if(!targets.length)return fail("Tidak ada tiang dalam cakupan.")
  const root: CableNode={id:fdtId,coordinates:[fdt.coords[1],fdt.coords[0]]}
  const nodes=[root,...targets.filter(p=>p.id!==fdt.mountingPoleId||!equal([p.coords[1],p.coords[0]],root.coordinates)).map(p=>({id:p.id,coordinates:[p.coords[1],p.coords[0]] as [number,number]}))]
  if(nodes.some((n,i)=>nodes.some((m,j)=>i!==j&&equal(n.coordinates,m.coordinates))))return fail("Ada ID node berbeda pada koordinat identik tanpa hubungan pemasangan FDT yang jelas.")
  const nodeAt=(p:number[])=>nodes.find(n=>equal(n.coordinates,p))
  const edge=(from:string,to:string,coordinates:[number,number][],manual=false):CableEdge=>({id:JSON.stringify([from,to,coordinates]),from,to,coordinates,meters:length(lineString(coordinates),{units:"meters"}),manual})
  const fixed:CableEdge[]=[],obstacles:CableEdge[]=[]
  for(const line of project.distributionLines??[]) {
    const m=measureLine(project,line);if(m.stale)continue
    for(const s of m.segments) {
      const a=nodeAt(s.coordinates[0]),b=nodeAt(s.coordinates.at(-1)!)
      const e=edge(a?.id??`outside:${key(s.coordinates[0])}`,b?.id??`outside:${key(s.coordinates.at(-1)!)}`,s.coordinates,true)
      if(a&&b){if(!fixed.some(f=>equal(f.coordinates[0],e.coordinates[0])&&equal(f.coordinates.at(-1)!,e.coordinates.at(-1)!)||equal(f.coordinates[0],e.coordinates.at(-1)!)&&equal(f.coordinates.at(-1)!,e.coordinates[0])))fixed.push(e)}else obstacles.push(e)
    }
  }
  for(const feature of project.features)if(feature.category==="Jalur kabel"&&feature.geometry.type==="LineString"&&!feature.dropSupport){
    const points=feature.geometry.coordinates.map(p=>[p[0],p[1]] as [number,number])
    obstacles.push(edge(nodeAt(points[0])?.id??`survey:${feature.id}:start`,nodeAt(points.at(-1)!)?.id??`survey:${feature.id}:end`,points))
  }
  for(const network of project.automaticNetworks??[])if(network.fdtId!==fdtId&&!networkStale(project,network))for(const e of network.edges.filter(edge=>!edge.manual))obstacles.push({...e,from:nodeAt(e.coordinates[0])?.id??e.from,to:nodeAt(e.coordinates.at(-1)!)?.id??e.to})
  const corridors=project.features.filter(f=>f.geometry.type==="LineString"&&f.dropSupport===true)
  const candidates:CableEdge[]=[]
  if(corridors.length) {
    for(const feature of corridors)if(feature.geometry.type==="LineString") {
      let start:CableNode|undefined,points:[number,number][]=[]
      for(let i=0;i<feature.geometry.coordinates.length-1;i++) {
        const a=feature.geometry.coordinates[i],b=feature.geometry.coordinates[i+1]
        const touches=nodes.filter(n=>on(n.coordinates,a,b)).sort((x,y)=>distance(a,x.coordinates)-distance(a,y.coordinates))
        const vertices=[a,...touches.map(n=>n.coordinates),b].filter((p,k,all)=>all.findIndex(q=>equal(p,q))===k)
        for(const p of vertices) {const n=nodeAt(p);if(start&&!equal(points.at(-1)!,p))points.push([p[0],p[1]]);if(n){if(start&&start.id!==n.id)candidates.push(edge(start.id,n.id,points));start=n;points=[[p[0],p[1]]]}}
      }
    }
  } else for(let i=0;i<nodes.length;i++)for(let j=0;j<i;j++) {
    const a=nodes[i],b=nodes[j],d=distance(a.coordinates,b.coordinates,{units:"meters"})
    if(d<=maxSpan&&d>0.01&&!nodes.some(n=>n.id!==a.id&&n.id!==b.id&&on(n.coordinates,a.coordinates,b.coordinates)))candidates.push(edge(a.id,b.id,[a.coordinates,b.coordinates]))
  }
  const fitsGeometry=(e:CableEdge)=>!fixed.some(f=>cableConflict(e,f))&&!obstacles.some(o=>cableConflict(e,o))&&!fixed.some(f=>e.from===f.from&&e.to===f.to&&JSON.stringify(e.coordinates)===JSON.stringify(f.coordinates)||e.from===f.to&&e.to===f.from&&JSON.stringify(e.coordinates)===JSON.stringify([...f.coordinates].reverse()))
  const usable=candidates.filter(e=>e.meters<=maxSpan && fitsGeometry(e))
  if(usable.length>1600)return fail("Lebih dari 1600 kandidat. Perkecil cakupan atau batas ruas untuk pencarian terukur.","timeout")
  function suggestSpan(result: AutoPreview) {
    // Look for the next actual outward connection within a modest expansion.
    // Straight candidates above maxSpan were deliberately not materialized.
    let next=Infinity
    const limit=Math.max(maxSpan+1,Math.ceil(maxSpan*1.5))
    function consider(e:CableEdge) {
      if(e.meters>maxSpan && e.meters<=limit && e.meters<next && outwardSpan(root,e) && !selfConflict(e) && fitsGeometry(e)) next=e.meters
    }
    if(corridors.length) candidates.forEach(consider)
    else for(let i=1;i<nodes.length;i++) for(let j=0;j<i;j++) {
      const a=nodes[i],b=nodes[j]
      const meters=distance(a.coordinates,b.coordinates,{units:"meters"})
      if(meters<=maxSpan || meters>limit || meters>=next) continue
      if(nodes.some(n=>n!==a && n!==b && on(n.coordinates,a.coordinates,b.coordinates))) continue
      consider(edge(a.id,b.id,[a.coordinates,b.coordinates]))
    }
    return Number.isFinite(next) ? {...result,suggestedMaxSpan:limit} : result
  }
  const reached=new Set([fdtId]);let change=true
  while(change){change=false;for(const e of [...usable,...fixed])if(reached.has(e.from)!==reached.has(e.to)){reached.add(e.from);reached.add(e.to);change=true}}
  const isolated=nodes.filter(n=>!reached.has(n.id)).map(n=>n.id)
  if(isolated.length)return suggestSpan(fail(`${isolated.length} tiang tidak terjangkau. Periksa koridor dan batas ruas ${maxSpan} m.`,"infeasible",isolated))
  if(fixed.some(f=>obstacles.some(o=>cableConflict(f,o))))return fail("Kabel manual dalam cakupan berkonflik dengan kabel existing di luar cakupan.")
  const external = externalDegrees(project,nodes,fdtId)
  const solved=solveCableTree(nodes,usable,fixed,1800,tolerance,external)
  if(!solved.designs || solved.status==="infeasible" || solved.status==="timeout"){
    const result={...fail(solved.reason,solved.status,solved.isolated),terminalIds:solved.terminalIds}
    return solved.tryLonger ? suggestSpan(result) : result
  }
  const shared = {id:`auto:${fdtId}`,fdtId,nodes,poleIds:targets.map(p=>p.id),basis:corridors.length?"corridor" as const:"estimate" as const,status:solved.status,maxSpan,constraintsSignature:constraintSignature(project,fdtId)}
  const designs = solved.designs.map(({edges,metrics,labels})=>({network:{...shared,edges},metrics,labels}))
  return {status:solved.status,reason:solved.reason,isolated:[],revision:project.revision,network:designs[0].network,designs}
}
// Count incident physical spans already used outside the proposed tree. This
// also prevents forming a T where two FDT networks meet at a surveyed pole.
function externalDegrees(project:AssignmentProject,nodes:CableNode[],fdtId:string) {
  const degrees=new Map<string,number>(), seen=new Set<string>()
  function add(points:number[][], manual=false) {
    const ends=[points[0],points[points.length-1]].map(p=>nodes.find(n=>equal(n.coordinates,p)))
    if(!ends.some(Boolean) || (manual && ends.every(Boolean))) return
    const coordinates=points.map(key)
    const id=[JSON.stringify(coordinates),JSON.stringify(coordinates.reverse())].sort()[0]
    if(seen.has(id)) return
    seen.add(id)
    for(const n of ends) if(n) degrees.set(n.id,(degrees.get(n.id)??0)+1)
  }
  for(const line of project.distributionLines??[]) {
    const measured=measureLine(project,line)
    if(!measured.stale) for(const segment of measured.segments) add(segment.coordinates,true)
  }
  for(const f of project.features) {
    if(f.category==="Jalur kabel" && f.geometry.type==="LineString" && !f.dropSupport) add(f.geometry.coordinates)
  }
  for(const network of project.automaticNetworks??[]) {
    if(network.fdtId!==fdtId && !networkStale(project,network))
      for(const e of network.edges) if(!e.manual) add(e.coordinates)
  }
  return degrees
}
function constraintSignature(project:AssignmentProject,fdtId:string) {
  return JSON.stringify({ corridors:project.features.filter(f=>f.geometry.type==="LineString").map(f=>[f.id,f.geometry,f.dropSupport]), manual:(project.distributionLines??[]).map(l=>{try{const m=measureLine(project,l);return [l.id,m.points,m.stale]}catch{return [l.id,"missing"]}}),other:(project.automaticNetworks??[]).filter(n=>n.fdtId!==fdtId).map(n=>[n.id,n.edges]) })
}
export function networkStale(project:AssignmentProject,network:AutomaticNetwork) {
  return !!network.constraintsSignature && network.constraintsSignature !== constraintSignature(project,network.fdtId) || network.nodes.some(n=>{const f=project.features.find(f=>f.id===n.id);return !f||!equal([f.coords[1],f.coords[0]],n.coordinates)})
}
export function applyAutomaticNetwork(project:AssignmentProject,preview:AutoPreview):AssignmentProject {
  if(!preview.network||!["optimal","valid-unproven"].includes(preview.status))throw new Error("Tidak ada jaringan lengkap yang valid untuk diterapkan")
  const old=project.automaticNetworks?.find(n=>n.id===preview.network!.id)
  if(JSON.stringify(old)===JSON.stringify(preview.network))return project
  if(project.revision!==preview.revision)throw new Error("Proyek berubah sejak preview. Buat preview ulang untuk validasi terbaru.")
  parseAutomaticNetworks([JSON.parse(JSON.stringify(preview.network))])
  const network = preview.network
  const fdt = project.features.find(f=>f.id===network.fdtId && f.category==="FDT" && f.geometry.type==="Point")
  if (!fdt) throw new Error("FDT akar tidak tersedia")
  const targets = new Set(network.poleIds)
  const connected = new Set(network.nodes.map(n=>n.id))
  const poles = project.features.filter(f=>targets.has(f.id) && f.category==="Tiang" && f.geometry.type==="Point")
  if (poles.length!==targets.size || poles.some(p=>!connected.has(p.id) &&
      !(p.id===fdt.mountingPoleId && equal(p.coords,fdt.coords))) ||
      network.nodes.some(n=>n.id!==fdt.id && !targets.has(n.id))) {
    throw new Error("Jaringan belum menghubungkan seluruh tiang target ke FDT")
  }
  if(networkStale(project,network))throw new Error("Node berubah sejak preview")
  const root=network.nodes.find(n=>n.id===fdt.id)!
  const metrics=treeMetrics(root.id,network.edges,externalDegrees(project,network.nodes,fdt.id))
  const children=new Set<string>()
  for(const e of network.edges) {
    const directed=outwardSpan(root,e)
    if(!directed || children.has(directed.to)) throw new Error("Line kembali ke arah FDT.")
    children.add(directed.to)
  }
  if(metrics.outlets>2 || metrics.maxDegree>2) throw new Error("Distribusi harus berupa maksimal dua line tanpa percabangan.")
  return {...project,automaticNetworks:[...(project.automaticNetworks??[]).filter(n=>n.id!==preview.network!.id),preview.network],revision:project.revision+1}
}
export function parseAutomaticNetworks(value:unknown):AutomaticNetwork[] {
  if(value===undefined)return []
  if(!Array.isArray(value))throw new Error("Jaringan otomatis tersimpan tidak valid")
  const ids=new Set<string>()
  return value.map(n=>{
    const point=(p:unknown)=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90
    if(!n||typeof n.fdtId!=="string"||n.id!==`auto:${n.fdtId}`||ids.has(n.id)||!Array.isArray(n.nodes)||!Array.isArray(n.edges)||!Array.isArray(n.poleIds)||!n.poleIds.every((id:unknown)=>typeof id==="string")||new Set(n.poleIds).size!==n.poleIds.length||!["corridor","estimate"].includes(n.basis)||!["optimal","valid-unproven"].includes(n.status)||!Number.isFinite(n.maxSpan)||n.maxSpan<=0)throw new Error("Format jaringan otomatis tidak valid")
    const map=new Map<string,number>();n.nodes.forEach((node:CableNode,i:number)=>{if(typeof node.id!=="string"||!point(node.coordinates)||map.has(node.id))throw new Error("Node jaringan tidak valid");map.set(node.id,i)})
    if(!map.has(n.fdtId)||n.edges.length!==n.nodes.length-1)throw new Error("Jaringan bukan pohon lengkap")
    const edgeIds=new Set<string>()
    const p=n.nodes.map((_:unknown,i:number)=>i)
    for(const e of n.edges){if(typeof e.id!=="string"||edgeIds.has(e.id)||(e.manual!==undefined&&typeof e.manual!=="boolean")||!map.has(e.from)||!map.has(e.to)||!Array.isArray(e.coordinates)||e.coordinates.length<2||!e.coordinates.every(point)||!equal(e.coordinates[0],n.nodes[map.get(e.from)!].coordinates)||!equal(e.coordinates.at(-1),n.nodes[map.get(e.to)!].coordinates)||!join(p,map.get(e.from)!,map.get(e.to)!))throw new Error("Ruas jaringan tidak valid");if(selfConflict(e))throw new Error("Ruas jaringan menyilang dirinya sendiri");edgeIds.add(e.id);e.meters=length(lineString(e.coordinates),{units:"meters"})}
    for(let i=0;i<n.edges.length;i++)for(let j=0;j<i;j++)if(cableConflict(n.edges[i],n.edges[j]))throw new Error("Jaringan tersimpan menyilang")
    ids.add(n.id);return n as AutomaticNetwork
  })
}
