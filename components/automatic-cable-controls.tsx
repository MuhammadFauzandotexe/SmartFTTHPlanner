"use client"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import type { AssignmentProject } from "@/lib/manual-assignments"
import { suggestedSpan, networkStale, continuousPaths, FDT_OUTLET_CAPACITY, type AutoPreview } from "@/lib/automatic-cables"
import { formatDropMeters } from "@/lib/drop-plan"
export default function AutomaticCableControls({project,activeId,disabled,busy,preview,onGenerate,onApply,onCancel}:{project:AssignmentProject;activeId?:string;disabled:boolean;busy:boolean;preview:AutoPreview|null;onGenerate:(id:string,scope:string,span:number)=>void;onApply:()=>void;onCancel:()=>void}) {
 const fdts=project.features.filter(f=>f.category==="FDT"&&f.geometry.type==="Point")
 const [id,setId]=useState("");const [scope,setScope]=useState("viewport");const [span,setSpan]=useState(()=>String(suggestedSpan(project)))
 useEffect(()=>setSpan(String(suggestedSpan(project))),[project.features])
 const paths = preview?.network ? continuousPaths(preview.network.fdtId, preview.network.edges) : []
 const saved=project.automaticNetworks?.find(n=>n.fdtId===id)
 useEffect(()=>{onCancel();if(activeId)setId(activeId);else if(fdts.length===1)setId(fdts[0].id)},[activeId,fdts.map(f=>f.id).join("|")])
 return <section aria-label="Jalur kabel otomatis" className="shrink-0 border-b bg-white px-4 py-2 text-xs"><div className="flex flex-wrap items-center gap-2"><b>Jalur Kontinu</b><label>FDT <select aria-label="FDT akar distribusi otomatis" className="h-8 max-w-48 rounded border" value={id} onChange={e=>{setId(e.target.value);onCancel()}} disabled={busy}><option value="">Pilih FDT existing…</option>{fdts.map(f=><option key={f.id} value={f.id}>{f.name} · {f.id}</option>)}</select></label><label>Cakupan <select className="h-8 rounded border" value={scope} onChange={e=>{setScope(e.target.value);onCancel()}} disabled={busy}><option value="viewport">Tiang dalam tampilan peta</option><option value="all">Seluruh tiang proyek</option></select></label><label>Batas ruas (m) <input aria-label="Batas panjang ruas otomatis" className="h-8 w-20 rounded border px-2" type="number" min="1" value={span} onChange={e=>{setSpan(e.target.value);onCancel()}} disabled={busy}/></label><Button size="sm" disabled={disabled||busy||!fdts.some(f=>f.id===id)||!Number.isFinite(Number(span))||Number(span)<=0} onClick={()=>onGenerate(id,scope,Number(span))}>{busy?"Mencari jaringan…":"Buat Jalur Kontinu"}</Button></div>
 {saved&&!preview&&<p className="mt-1 text-slate-600">{networkStale(project,saved)?"Jaringan tersimpan perlu dihitung ulang; geometri lama disembunyikan.":`Jaringan tersimpan: ${saved.poleIds.length} tiang · ${formatDropMeters(saved.edges.reduce((s,e)=>s+e.meters,0))} · ${saved.status === "optimal" ? "optimal untuk tujuan rancangan" : "terbaik ditemukan"}`}</p>}
 {!fdts.length&&<p className="mt-1 text-slate-600">Tentukan FDT terlebih dahulu. Rumah tidak dijadikan node distribusi.</p>}
 <p className="mt-1 text-slate-600">Satu jalur terbuka diprioritaskan. FDT memiliki hingga {FDT_OUTLET_CAPACITY} keluaran, termasuk yang sudah dipakai.</p>
 {preview && <div className="mt-2 max-h-[30vh] space-y-2 overflow-y-auto">
   {preview.network && <p className="font-semibold">
     {paths.length} jalur keluar dari FDT · {formatDropMeters(preview.network.edges.reduce((sum, edge) => sum + edge.meters, 0))} · {preview.network.poleIds.length} tiang terhubung
   </p>}
   <div className="flex flex-wrap items-center gap-2">
     <span role="status" className={preview.network?"text-emerald-800":"text-red-700"}>{preview.reason}</span>
     {preview.network && <span>{preview.network.basis==="corridor"?"Panjang sepanjang koridor":"Estimasi garis lurus, perlu verifikasi lapangan"} · {preview.network.edges.filter(e=>e.manual).length} ruas manual digunakan</span>}
     {preview.suggestedMaxSpan && <Button size="sm" variant="outline" disabled={busy||disabled} onClick={()=>{
       const next=preview.suggestedMaxSpan!
       setSpan(String(next));onGenerate(id,scope,next)
     }}>Coba batas ruas {preview.suggestedMaxSpan} m</Button>}
     <Button size="sm" disabled={!preview.network||busy||disabled} onClick={onApply}>Terapkan</Button>
     <Button size="sm" variant="outline" disabled={busy} onClick={onCancel}>Batal preview</Button>
   </div>
 </div>}
 </section>
}
