"use client"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import type { AssignmentProject } from "@/lib/manual-assignments"
import { suggestedSpan, networkStale, type AutoPreview } from "@/lib/automatic-cables"
import { formatDropMeters } from "@/lib/drop-plan"
export default function AutomaticCableControls({project,activeId,disabled,busy,preview,onChoose,onGenerate,onApply,onCancel}:{project:AssignmentProject;activeId?:string;disabled:boolean;busy:boolean;preview:AutoPreview|null;onChoose:(index:number)=>void;onGenerate:(id:string,scope:string,span:number)=>void;onApply:()=>void;onCancel:()=>void}) {
 const fdts=project.features.filter(f=>f.category==="FDT"&&f.geometry.type==="Point")
 const [id,setId]=useState("");const [scope,setScope]=useState("viewport");const [span,setSpan]=useState(()=>String(suggestedSpan(project)))
 useEffect(()=>setSpan(String(suggestedSpan(project))),[project.features])
 const reference=preview?.designs?.[0]?.metrics.meters ?? 0
 const saved=project.automaticNetworks?.find(n=>n.fdtId===id)
 useEffect(()=>{onCancel();if(activeId)setId(activeId);else if(fdts.length===1)setId(fdts[0].id)},[activeId,fdts.map(f=>f.id).join("|")])
 return <section aria-label="Jalur kabel otomatis" className="shrink-0 border-b bg-white px-4 py-2 text-xs"><div className="flex flex-wrap items-center gap-2"><b>Distribusi otomatis</b><label>FDT <select aria-label="FDT akar distribusi otomatis" className="h-8 max-w-48 rounded border" value={id} onChange={e=>{setId(e.target.value);onCancel()}} disabled={busy}><option value="">Pilih FDT existing…</option>{fdts.map(f=><option key={f.id} value={f.id}>{f.name} · {f.id}</option>)}</select></label><label>Cakupan <select className="h-8 rounded border" value={scope} onChange={e=>{setScope(e.target.value);onCancel()}} disabled={busy}><option value="viewport">Tiang dalam tampilan peta</option><option value="all">Seluruh tiang proyek</option></select></label><label>Batas ruas (m) <input aria-label="Batas panjang ruas otomatis" className="h-8 w-20 rounded border px-2" type="number" min="1" value={span} onChange={e=>{setSpan(e.target.value);onCancel()}} disabled={busy}/></label><Button size="sm" disabled={disabled||busy||!fdts.some(f=>f.id===id)||!Number.isFinite(Number(span))||Number(span)<=0} onClick={()=>onGenerate(id,scope,Number(span))}>{busy?"Mencari jaringan…":"Buat Jalur Kabel Otomatis"}</Button></div>
 {saved&&!preview&&<p className="mt-1 text-slate-600">{networkStale(project,saved)?"Jaringan tersimpan perlu dihitung ulang; geometri lama disembunyikan.":`Jaringan tersimpan: ${saved.poleIds.length} tiang · ${formatDropMeters(saved.edges.reduce((s,e)=>s+e.meters,0))} · ${saved.status === "optimal" ? "optimal untuk tujuan rancangan" : "terbaik ditemukan"}`}</p>}
 {!fdts.length&&<p className="mt-1 text-slate-600">Tentukan FDT terlebih dahulu. Rumah tidak dijadikan node distribusi.</p>}
 <p className="mt-1 text-slate-600">Maksimal dua line keluar dari FDT. Setiap line maju menjauhi FDT, dengan maksimal dua ruas fisik per tiang.</p>
 {preview && <div className="mt-2 max-h-[30vh] space-y-2 overflow-y-auto">
   {preview.designs && <fieldset className="flex flex-wrap gap-2">
     <legend className="sr-only">Pilih rancangan untuk ditampilkan dan diterapkan</legend>
     {preview.designs.map(({network,metrics,labels},index)=>{
       const delta=Math.max(0,metrics.meters-reference)
       const percent=(reference ? 100*delta/reference : 0).toLocaleString("id-ID",{maximumFractionDigits:2})
       const selected=preview.network===network
       return <label key={index} className={`flex cursor-pointer items-start gap-2 rounded border px-2 py-1.5 ${selected?"border-emerald-700 bg-emerald-50":"border-slate-300"}`}>
         <input type="radio" name="automatic-cable-design" className="mt-0.5 accent-emerald-700" checked={selected} onChange={()=>onChoose(index)}/>
         <span><strong>{labels.join(" / ")}</strong><br/>{formatDropMeters(metrics.meters)} · +{formatDropMeters(delta)} ({percent}%)<br/>
           {metrics.newBranches} cabang baru · {metrics.branchIds.length} total · {network.poleIds.length} tiang terhubung<br/>
           Derajat maksimum {metrics.maxDegree} · {metrics.outlets}/2 keluaran FDT
         </span>
       </label>
     })}
   </fieldset>}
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
