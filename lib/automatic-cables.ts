import { bearing, distance, length, lineString } from "@turf/turf"
import type { AssignmentProject } from "./manual-assignments"
import { measureLine } from "./distribution-lines"
export type CableNode = { id: string; coordinates: [number, number] }
export type CableEdge = { id: string; from: string; to: string; coordinates: [number, number][]; meters: number; manual?: boolean; corridorId?: string }
export type AutomaticNetwork = { id: string; fdtId: string; nodes: CableNode[]; poleIds: string[]; edges: CableEdge[]; basis: "corridor" | "estimate"; status: "optimal" | "valid-unproven"; maxSpan: number; constraintsSignature?: string }
export type AutoPreview = { suggestedMaxSpan?: number; status: "optimal" | "valid-unproven" | "infeasible" | "timeout"; reason: string; isolated: string[]; network?: AutomaticNetwork; revision: number }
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
  for(let i=1;i<edge.coordinates.length;i++)for(let j=1;j<i;j++) {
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
export const FDT_OUTLET_CAPACITY = 2

// Saved edges are directed from the root. Each path has a distinct first pole.
export function continuousPaths(root: string, edges: CableEdge[]): CableEdge[][] {
  const successor = new Map(edges.filter(edge => edge.from !== root).map(edge => [edge.from, edge]))
  return edges.filter(edge => edge.from === root).map(first => {
    const path = [first]
    const visited = new Set([root, first.to])
    let next = successor.get(first.to)
    while (next && !visited.has(next.to)) {
      visited.add(next.to)
      path.push(next)
      next = successor.get(next.to)
    }
    return path
  })
}

function isSharpTurn(a: number[], b: number[], c: number[]): boolean {
  const change = bearing(b, c) - bearing(a, b)
  return Math.abs(((change + 540) % 360) - 180) >= 135
}

type ContinuousResult = {
  status: AutoPreview["status"]
  reason: string
  edges: CableEdge[]
  isolated?: string[]
}

export function solveContinuousPaths(
  nodes: CableNode[],
  candidates: CableEdge[],
  fixed: CableEdge[] = [],
  budgetMs = 1800,
  external = new Map<string, number>(),
): ContinuousResult {
  const deadline = Date.now() + budgetMs
  const root = nodes[0].id
  const poleCount = nodes.length - 1
  const capacity = FDT_OUTLET_CAPACITY - (external.get(root) ?? 0)
  const fail = (reason: string, status: ContinuousResult["status"] = "infeasible"): ContinuousResult => ({ status, reason, edges: [] })
  const timeout = () => fail("Batas pencarian tercapai sebelum menemukan jalur lengkap.", "timeout")
  if (Date.now() > deadline) return timeout()
  if (!poleCount) return { status: "optimal", reason: "Tiang pemasangan sudah berada di titik FDT.", edges: [] }
  if (capacity <= 0) return fail("Seluruh keluaran FDT sudah dipakai oleh kabel di luar cakupan.")

  const index = new Map(nodes.map((node, i) => [node.id, i]))
  const parent = nodes.map((_, i) => i)
  const mandatory = new Map<string, Set<string>>()
  for (const [i, edge] of fixed.entries()) {
    if (!join(parent, index.get(edge.from)!, index.get(edge.to)!)) return fail("Kabel manual wajib membentuk siklus.")
    if (selfConflict(edge) || fixed.slice(0, i).some(other => cableConflict(edge, other))) {
      return fail("Kabel manual wajib saling menyilang atau bertumpuk.")
    }
    for (const id of [edge.from, edge.to]) {
      if (!mandatory.has(id)) mandatory.set(id, new Set())
      mandatory.get(id)!.add(edge.id)
      const limit = id === root ? FDT_OUTLET_CAPACITY : 2
      if (mandatory.get(id)!.size + (external.get(id) ?? 0) > limit) {
        return fail("Kabel existing melampaui kapasitas FDT atau memaksa percabangan pada tiang.")
      }
    }
  }

  const adjacency = new Map(nodes.map(node => [node.id, [] as CableEdge[]]))
  const allEdges = [...fixed]
  for (const edge of candidates) {
    if (Date.now() > deadline) return timeout()
    if (!selfConflict(edge) && !fixed.some(other => cableConflict(edge, other))) allEdges.push(edge)
  }
  const internalTurns = new Map<string, number>()
  for (const edge of allEdges) {
    internalTurns.set(edge.id, edge.coordinates.slice(2).filter((point, i) =>
      isSharpTurn(edge.coordinates[i], edge.coordinates[i + 1], point),
    ).length)
    if ([edge.from, edge.to].some(id => id !== root && (external.get(id) ?? 0) >= 2)) continue
    adjacency.get(edge.from)!.push(edge)
    adjacency.get(edge.to)!.push({ ...edge, from: edge.to, to: edge.from, coordinates: [...edge.coordinates].reverse() })
  }
  const reachable = new Set([root])
  const pending = [root]
  for (let i = 0; i < pending.length; i++) {
    for (const edge of adjacency.get(pending[i])!) {
      if (reachable.has(edge.to)) continue
      reachable.add(edge.to)
      pending.push(edge.to)
    }
  }
  const isolated = nodes.filter(node => !reachable.has(node.id)).map(node => node.id)
  if (isolated.length) return { ...fail(`${isolated.length} tiang tidak memiliki akses valid dari FDT.`), isolated }

  // A pole that has only one neighbor must be a terminal in any open path.
  const forcedEnds = nodes.slice(1).filter(node =>
    new Set(adjacency.get(node.id)!.map(edge => edge.to)).size === 1 || (external.get(node.id) ?? 0) === 1,
  ).length
  if (forcedEnds > capacity) {
    return fail(`Diperlukan minimal ${forcedEnds} jalur untuk tiang ujung, melebihi kapasitas ${capacity} keluaran FDT.`)
  }

  const minCost = new Map<string, number>()
  for (const [id, options] of adjacency) {
    options.sort((a, b) => a.meters - b.meters || a.id.localeCompare(b.id))
    minCost.set(id, options[0]?.meters ?? 0)
  }

  let states = 0
  // Each completed trial proves infeasibility for that number of paths before
  // the next trial starts. All trials share the same time and state budget.
  for (let pathLimit = Math.max(1, forcedEnds); pathLimit <= Math.min(capacity, poleCount); pathLimit++) {
    if (pathLimit < (mandatory.get(root)?.size ?? 0)) continue
    let best: { edges: CableEdge[]; meters: number; changes: number; reversals: number } | undefined
    let stopped = false
    const usedPoles = new Set<string>()
    const selected: CableEdge[] = []
    const selectedIds = new Set<string>()
    const hasMandatory = (id: string, outgoing?: CableEdge) =>
      [...(mandatory.get(id) ?? [])].every(edgeId => selectedIds.has(edgeId) || outgoing?.id === edgeId)

    function search(
      current: string, paths: number, previousStart: string | null,
      meters: number, lowerBound: number, changes: number, reversals: number,
      incoming?: CableEdge,
    ) {
      if (++states > 60000 || Date.now() > deadline) { stopped = true; return }
      if (best && meters + lowerBound > best.meters + 1e-8) return
      if (usedPoles.size === poleCount) {
        if (paths !== pathLimit || !hasMandatory(current) || !hasMandatory(root)) return
        if (!best || meters < best.meters - 1e-8 ||
            (Math.abs(meters - best.meters) <= 1e-8 &&
              (changes < best.changes || (changes === best.changes && reversals < best.reversals)))) {
          best = { edges: [...selected], meters, changes, reversals }
        }
        return
      }

      if (current === root || (external.get(current) ?? 0) === 0) {
        for (const edge of adjacency.get(current)!) {
          if (edge.to === root || usedPoles.has(edge.to) || (external.get(edge.to) ?? 0) >= 2) continue
          // The order of the paths is immaterial. Enumerate each set once.
          if (current === root && previousStart !== null && edge.to <= previousStart) continue
          if (current !== root && !hasMandatory(current, edge)) continue
          if (selected.some(other => cableConflict(edge, other))) continue
          const corridorChange = incoming?.corridorId && edge.corridorId && incoming.corridorId !== edge.corridorId ? 1 : 0
          const junctionTurn = incoming && isSharpTurn(incoming.coordinates.at(-2)!, edge.coordinates[0], edge.coordinates[1]) ? 1 : 0
          const turns = (internalTurns.get(edge.id) ?? 0) + junctionTurn
          usedPoles.add(edge.to)
          selectedIds.add(edge.id)
          selected.push(edge)
          search(edge.to, paths, current === root ? edge.to : previousStart,
            meters + edge.meters, lowerBound - minCost.get(edge.to)!, changes + corridorChange, reversals + turns, edge)
          selected.pop()
          selectedIds.delete(edge.id)
          usedPoles.delete(edge.to)
          if (stopped) return
        }
      }
      // Close this path and start another at the FDT without adding a return span.
      if (current !== root && paths < pathLimit && hasMandatory(current)) {
        search(root, paths + 1, previousStart, meters, lowerBound, changes, reversals)
      }
    }

    const bound = nodes.slice(1).reduce((sum, node) => sum + minCost.get(node.id)!, 0)
    search(root, 1, null, 0, bound, 0, 0)
    if (best) return {
      status: stopped ? "valid-unproven" : "optimal",
      reason: stopped
        ? `Jumlah minimum ${pathLimit} jalur terbukti. Panjang terbaik ditemukan dalam batas pencarian.`
        : `${pathLimit} jalur terbuka minimum dengan panjang terpendek pada graf kandidat.`,
      edges: best.edges,
    }
    if (stopped) return timeout()
  }
  return fail(`Terbukti tidak ada rangkaian lengkap dalam kapasitas ${capacity} keluaran yang tersedia.`)
}

export function suggestedSpan(project:AssignmentProject) {
  const poles=project.features.filter(f=>f.category==="Tiang"&&f.geometry.type==="Point")
  const nearest=poles.map(p=>Math.min(...poles.filter(q=>q.id!==p.id).map(q=>distance([p.coords[1],p.coords[0]],[q.coords[1],q.coords[0]],{units:"meters"})).filter(d=>d>0.01))).filter(Number.isFinite).sort((a,b)=>a-b)
  return nearest.length?Math.max(1,Math.ceil(nearest[Math.floor(nearest.length/2)]*3)):150
}
export function buildAutomaticNetwork(project:AssignmentProject,fdtId:string,poleIds:string[],maxSpan:number):AutoPreview {
  const fail=(reason:string,status:AutoPreview["status"]="infeasible",isolated:string[]=[]):AutoPreview=>({status,reason,isolated,revision:project.revision})
  const fdt=project.features.find(f=>f.id===fdtId&&f.category==="FDT"&&f.geometry.type==="Point")
  if(!fdt||!Number.isFinite(maxSpan)||maxSpan<=0)return fail("Pilih FDT existing dan batas jarak positif.")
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
        for(const p of vertices) {const n=nodeAt(p);if(start&&!equal(points.at(-1)!,p))points.push([p[0],p[1]]);if(n){if(start&&start.id!==n.id)candidates.push({...edge(start.id,n.id,points),corridorId:feature.id});start=n;points=[[p[0],p[1]]]}}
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
    // Look for the next actual connection within a modest expansion.
    // Straight candidates above maxSpan were deliberately not materialized.
    let next=Infinity
    const limit=Math.max(maxSpan+1,Math.ceil(maxSpan*1.5))
    function consider(e:CableEdge) {
      if(e.meters>maxSpan && e.meters<=limit && e.meters<next && !selfConflict(e) && fitsGeometry(e)) next=e.meters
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
  const solved = solveContinuousPaths(nodes, usable, fixed, 1800, external)
  if (solved.status === "infeasible") return suggestSpan(fail(solved.reason, solved.status, solved.isolated))
  if (solved.status === "timeout") return fail(solved.reason, solved.status)
  const network: AutomaticNetwork = {
    id: `auto:${fdtId}`, fdtId, nodes, poleIds: targets.map(pole => pole.id), edges: solved.edges,
    basis: corridors.length ? "corridor" : "estimate",
    status: solved.status, maxSpan, constraintsSignature: constraintSignature(project, fdtId),
  }
  return { status: solved.status, reason: solved.reason, isolated: [], revision: project.revision, network }

}
// Count incident physical spans already used outside the proposed paths. This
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
  const external = externalDegrees(project, network.nodes, fdt.id)
  const paths = continuousPaths(fdt.id, network.edges)
  const degrees = new Map(external)
  for (const e of network.edges) {
    degrees.set(e.from, (degrees.get(e.from) ?? 0) + 1)
    degrees.set(e.to, (degrees.get(e.to) ?? 0) + 1)
  }
  if (paths.flat().length !== network.edges.length ||
      paths.length + (external.get(fdt.id) ?? 0) > FDT_OUTLET_CAPACITY ||
      [...degrees].some(([id, degree]) => id !== fdt.id && degree > 2)) {
    throw new Error("Jalur harus terbuka dari FDT, tanpa percabangan pada tiang, dan sesuai kapasitas keluaran.")
  }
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
