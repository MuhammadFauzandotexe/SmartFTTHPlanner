const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const JSZip = require('jszip')
JSZip.default = JSZip // Match the application's TypeScript default-import interop in this test loader.
const load = require('./helpers/load-typescript.cjs')
const { projectKml, exportProjectKmz } = load(path.resolve(__dirname, '../lib/export-kmz.ts'))
const { emptyAssignmentProject, summarizeAssignments } = load(path.resolve(__dirname, '../lib/manual-assignments.ts'))
const { planDropRoutes } = load(path.resolve(__dirname, '../lib/drop-plan.ts'))
const { saveDistributionLine } = load(path.resolve(__dirname, '../lib/distribution-lines.ts'))
const point=(id,category,x,y)=>({ id,name:`${category} <&> "${id}"`,category,file:'survei.kmz',kind:'Point',geometry:{type:'Point',coordinates:[x,y]},coords:[y,x] })
function fixture() {
 const a=point('a','Tiang',107,-6), b=point('b','Tiang',107.0001,-6), c=point('c','Tiang',107.0001,-6.0001), h=point('h','Rumah',107.0002,-6), free=point('free','Rumah',107.0003,-6), f={...point('f','FDT',107,-6),mountingPoleId:'a'}
 const candidate={id:'box-device',pole:a,houses:[{house:h,distanceMeters:20}],potentialCount:1,maxCapacity:16,averageDistanceMeters:20}
 const box={candidate,houses:candidate.houses,splitters:[{id:'splitter-device',number:1,houses:candidate.houses}],estimatedDropMeters:20}
 const polygon={id:'poly',name:'Area',category:'Belum dikategorikan',file:'survey.kmz',kind:'Polygon',coords:[-6,107],geometry:{type:'Polygon',coordinates:[[[107,-6],[107.01,-6],[107.01,-6.01],[107,-6]],[[107.001,-6.001],[107.002,-6.001],[107.002,-6.002],[107.001,-6.001]]]}}
 let project={...emptyAssignmentProject(),features:[a,b,c,h,free,f,polygon],approvedFatIds:['box-device'],decisions:{h:{kind:'assigned',fatId:'box-device',splitterId:'splitter-device'},free:{kind:'detached'}},candidates:[candidate,{...candidate,id:'unselected',pole:c}],simulation:summarizeAssignments([box],[a,b,c,h,free,f])}
 project.plan=planDropRoutes(project.simulation,project.features)
 project=saveDistributionLine(project,{fdtId:'f',number:1,origin:[107,-6],poleIds:['b','c','b','a']})
 project=saveDistributionLine(project,{fdtId:'f',number:2,origin:[107,-6],poleIds:['c']})
 return project
}
test('KMZ packages well-formed KML, all canonical objects, independent lines, return lengths and snapshot without mutation',async()=>{
 const project=fixture(), before=JSON.stringify(project)
 const bytes=await exportProjectKmz(project,{maxDropLengthMeters:60})
 const zip=await JSZip.loadAsync(bytes)
 assert.ok(zip.file('doc.kml'));assert.ok(zip.file('project.json'));assert.ok(zip.file('icons/fdt.png'));assert.ok(zip.file('README.txt'))
 const kml=await zip.file('doc.kml').async('string')
 fs.writeFileSync('/tmp/smart-ftth-export-test.kml',kml)
 const ids=[...kml.matchAll(/<Placemark id="([^"]+)"/g)].map(m=>m[1])
 assert.equal(ids.length,new Set(ids).size)
 assert.ok(kml.includes('<innerBoundaryIs>'))
 for(const value of ['Data survei dan FDT','Rancangan FAT dan cluster','Line distribusi manual','splitter-device','unselected','Masuk','Keluar','Line 1','Line 2','manual_decision','Belum terlayani']) assert.ok(kml.includes(value),value)
 assert.ok(kml.includes('&lt;&amp;&gt; &quot;'))
 const snapshot=JSON.parse(await zip.file('project.json').async('string'))
 assert.deepEqual(snapshot.distributionLines,project.distributionLines)
 assert.deepEqual(snapshot.decisions,project.decisions)
 assert.equal(snapshot.features.length,project.features.length)
 assert.equal(JSON.stringify(project),before)
 for(const file of zip.file(/icons\/.*\.png/)) assert.equal((await file.async('uint8array'))[0],137)
})
test('stale distribution remains a hidden reference at old origin; invalid drop does not become a fake active cable',()=>{
 const project=fixture()
 project.features=project.features.map(f=>f.id==='f'?{...f,geometry:{type:'Point',coordinates:[107.001,-6]},coords:[-6,107.001]}:f)
 const kml=projectKml(project,{maxDropLengthMeters:1})
 assert.ok(kml.includes('PERLU DIGAMBAR ULANG'))
 assert.ok(kml.includes('Referensi distribusi lama — STALE</name><visibility>0'))
 assert.ok(kml.includes('Referensi drop lama — STALE</name><visibility>0'))
 assert.ok(kml.includes('Masalah drop'))
})
