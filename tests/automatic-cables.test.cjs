const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path')
const load=require('./helpers/load-typescript.cjs')
const {cableConflict,solveCableTree,buildAutomaticNetwork,applyAutomaticNetwork}=load(path.resolve(__dirname,'../lib/automatic-cables.ts'))
const {emptyAssignmentProject}=load(path.resolve(__dirname,'../lib/manual-assignments.ts'))
const {saveAssignmentProject,loadAssignmentProject}=load(path.resolve(__dirname,'../lib/project-storage.ts'))
const node=(id,x,y)=>({id,coordinates:[x,y]})
const edge=(a,b,points,meters=1)=>({id:`${a}-${b}-${JSON.stringify(points)}`,from:a,to:b,coordinates:points,meters})
const p=(id,category,x,y)=>({id,name:id,category,file:'test',kind:'Point',coords:[y,x],geometry:{type:'Point',coordinates:[x,y]}})
const fixture=()=>({...emptyAssignmentProject(),features:[{...p('f','FDT',107,-6),mountingPoleId:'a'},p('a','Tiang',107,-6),p('b','Tiang',107.0001,-6),p('c','Tiang',107.0001,-6.0001),p('home','Rumah',107.0002,-6)]})
test('polyline bends, overlap and unmodeled T junction conflict; same endpoint ID is permitted',()=>{
 const a=edge('a','b',[[0,0],[1,0],[1,2]])
 assert.equal(cableConflict(a,edge('c','d',[[0,1],[2,1]])),true)
 assert.equal(cableConflict(a,edge('b','c',[[1,2],[2,3]])),false)
 assert.equal(cableConflict(a,edge('other','c',[[1,2],[2,3]])),true)
 assert.equal(cableConflict(a,edge('c','d',[[1,1],[2,1]])),true)
 assert.equal(cableConflict(a,edge('c','d',[[.2,0],[.8,0]])),true)
})
test('constraint search finds connected alternative beyond shortest-conflict greedy',()=>{
 // Cheap diagonals conflict. A spanning alternative along the square boundary exists.
 const nodes=[node('a',0,0),node('b',1,1),node('c',0,1),node('d',1,0)]
 const candidates=[edge('a','b',[[0,0],[1,1]],1),edge('c','d',[[0,1],[1,0]],1),edge('a','c',[[0,0],[0,1]],2),edge('b','c',[[1,1],[0,1]],2),edge('a','d',[[0,0],[1,0]],2)]
 const result=solveCableTree(nodes,candidates)
 assert.equal(result.status,'optimal');assert.equal(result.edges.length,3)
 assert.equal(result.edges.reduce((s,e)=>s+e.meters,0),6)
 for(let i=0;i<result.edges.length;i++)for(let j=0;j<i;j++)assert.equal(cableConflict(result.edges[i],result.edges[j]),false)
})
test('existing FDT roots every pole, ignores house; apply idempotent and save refresh complete',()=>{
 const project=fixture(),before=JSON.stringify(project)
 const preview=buildAutomaticNetwork(project,'f',['a','b','c','home'],50)
 assert.equal(preview.status,'optimal');assert.equal(preview.network.edges.length,2)
 assert.equal(preview.network.nodes[0].id,'f');assert.ok(!preview.network.nodes.some(n=>n.id==='home'))
 const next=applyAutomaticNetwork(project,preview)
 assert.equal(applyAutomaticNetwork(next,preview),next)
 assert.equal(next.features,project.features);assert.equal(next.decisions,project.decisions)
 let data;saveAssignmentProject({setItem:(_,v)=>data=v},next,{maxDropLengthMeters:60})
 assert.deepEqual(loadAssignmentProject({getItem:()=>data}).project.automaticNetworks,next.automaticNetworks)
 assert.equal(JSON.stringify(project),before)
})
test('isolation blocks partial apply and stale preview rejects domain changes',()=>{
 const project=fixture(),preview=buildAutomaticNetwork(project,'f',['b','c'],1)
 assert.equal(preview.status,'infeasible');assert.deepEqual(preview.isolated.sort(),['b','c'])
 assert.throws(()=>applyAutomaticNetwork(project,preview))
 const valid=buildAutomaticNetwork(project,'f',['b','c'],50)
 assert.throws(()=>applyAutomaticNetwork({...project,revision:1},valid),/berubah/)
})
test('corridor uses whole bend geometry, manual physical span reused once',()=>{
 const project=fixture()
 project.features.push({id:'corridor',name:'c',category:'Jalur kabel',kind:'LineString',coords:[-6,107],file:'test',dropSupport:true,geometry:{type:'LineString',coordinates:[[107,-6],[107.00005,-6.00002],[107.0001,-6],[107.0001,-6.0001]]}})
 const preview=buildAutomaticNetwork(project,'f',['a','b','c'],100)
 assert.equal(preview.network.basis,'corridor');assert.equal(preview.network.edges[0].coordinates.length+preview.network.edges[1].coordinates.length,5)
 const manual={id:'f:distribution:1',fdtId:'f',number:1,origin:[107,-6],poleIds:['b']}
 const straight=fixture();straight.distributionLines=[manual]
 const result=buildAutomaticNetwork(straight,'f',['a','b','c'],100)
 assert.equal(result.network.edges.filter(e=>e.manual).length,1)
 assert.equal(result.network.edges.length,2)
 assert.equal(applyAutomaticNetwork(straight,result).distributionLines,straight.distributionLines)
})
test('time limit is distinguished from proof of no solution',()=>{
 const result=solveCableTree([node('a',0,0),node('b',1,1),node('c',0,1),node('d',1,0)],[edge('a','b',[[0,0],[1,1]]),edge('c','d',[[0,1],[1,0]])],[],-1)
 assert.equal(result.status,'timeout')
})

test('search replaces crossing forward diagonals with two complete outward lines',()=>{
 const points={a:[0,0],b:[1,1],c:[1,-1],d:[4,-1],e:[4,1]}
 const nodes=Object.entries(points).map(([id,[x,y]])=>node(id,x,y))
 const link=(a,b,m)=>edge(a,b,[points[a],points[b]],m)
 const result=solveCableTree(nodes,[link('a','b',1),link('a','c',1),link('b','d',1),link('c','e',1),link('b','e',3),link('c','d',3)])
 assert.equal(result.status,'optimal')
 assert.equal(result.edges.reduce((sum,e)=>sum+e.meters,0),8)
})
test('manual loops cannot be silently deleted and other existing survey cables block intersections',()=>{
 const project=fixture()
 project.distributionLines=[{id:'f:distribution:1',fdtId:'f',number:1,origin:[107,-6],poleIds:['b','c','a']}]
 const result=buildAutomaticNetwork(project,'f',['a','b','c'],100)
 assert.equal(result.status,'infeasible');assert.match(result.reason,/siklus/)
})

const {treeMetrics} = load(path.resolve(__dirname,'../lib/automatic-cables.ts'))
const span = (a,b,manual=false) => ({...edge(a,b,[[0,0],[1,1]]),manual})
test('physical pole degrees count Y, T and H, excluding bends and FDT outlets',()=>{
 const path = [span('f','a'),{...span('a','b'),coordinates:[[1,1],[2,2],[3,1]]},span('b','c')]
 assert.equal(treeMetrics('f',path).branchIds.length,0)
 for(const tip of [[1,-1],[1,0]]) {
   assert.deepEqual(treeMetrics('f',[...path,{...span('b','x'),coordinates:[[0,0],tip]}]).branchIds,['b'])
 }
 const h=[...path,span('a','y'),span('b','x')]
 const metrics=treeMetrics('f',h)
 assert.deepEqual(metrics.branchIds,['a','b'])
 assert.equal(metrics.newBranches,2);assert.equal(metrics.maxDegree,3);assert.equal(metrics.outlets,1)
 assert.equal(treeMetrics('f',h.map(e=>({...e,manual:e.from!=='b'}))).newBranches,1)
})
test('both formerly balanced alternatives are infeasible when any fork is forbidden',()=>{
 const coords={f:[-1,0],a:[0,0],b:[1,0],d:[2,0],e:[-1,1],c:[0,1],g:[2,1],x:[1,-1]}
 const nodes=Object.entries(coords).map(([id,[x,y]])=>node(id,x,y))
 const link=(a,b,m,manual=false)=>({...edge(a,b,[coords[a],coords[b]],m),manual})
 const fixed=[link('f','a',10,true),link('a','b',10,true),link('b','d',10,true),
   link('e','c',10,true),link('c','g',10,true)]
 // The two manual chains require exactly one bridge, and x requires b-x.
 const candidates=[link('b','x',10),link('a','c',40),link('d','g',48)]
 for(const tolerance of [5,10]) {
   const result=solveCableTree(nodes,candidates,fixed,1800,tolerance)
   assert.equal(result.status,'infeasible')
   assert.deepEqual(result.edges,[])
 }
})
test('cheapest Y is replaced by two complete lines and the result can be applied',()=>{
 const project={...emptyAssignmentProject(),features:[p('f','FDT',0,0),p('hub','Tiang',.001,0),p('b','Tiang',.001,.001),p('c','Tiang',.001,-.001)]}
 const preview=buildAutomaticNetwork(project,'f',['hub','b','c'],200)
 assert.equal(preview.designs.length,1)
 for(const option of preview.designs){
   const saved=applyAutomaticNetwork(project,{...preview,network:option.network})
   assert.deepEqual(saved.automaticNetworks,[option.network])
   assert.equal(option.network.edges.length,3)
   assert.ok(option.metrics.outlets<=2)
 }
 assert.equal(preview.designs[0].metrics.newBranches,0)
 assert.equal(preview.designs[0].metrics.outlets,2)
})
test('manual FDT outlets outside the target area reserve capacity in every design',()=>{
 const project=fixture()
 project.features.push(p('west','Tiang',106.9999,-6),p('north','Tiang',107,-5.9999))
 const route=(number,pole)=>({id:'f:distribution:'+number,fdtId:'f',number,origin:[107,-6],poleIds:[pole]})
 project.distributionLines=[route(1,'west'),route(2,'north')]
 const blocked=buildAutomaticNetwork(project,'f',['b','c'],100)
 assert.equal(blocked.status,'infeasible')
 project.distributionLines.pop()
 const preview=buildAutomaticNetwork(project,'f',['b','c'],100)
 for(const design of preview.designs){
   assert.equal(design.metrics.outlets,2)
   assert.doesNotThrow(()=>applyAutomaticNetwork(project,{...preview,network:design.network}))
 }
})

test('an inward bend invalidates the corridor even with a farther destination',()=>{
 const project=fixture()
 project.features.push({id:'hairpin',category:'Jalur kabel',dropSupport:true,geometry:{type:'LineString',
   coordinates:[[107,-6],[107.0002,-6.0001],[107.0001,-6]]}})
 const preview=buildAutomaticNetwork(project,'f',['b'],100)
 assert.equal(preview.status,'infeasible')
 assert.throws(()=>applyAutomaticNetwork(project,preview))
})
test('manual return between poles reuses one physical span of the outward line',()=>{
 const project=fixture()
 project.distributionLines=[{id:'f:distribution:1',fdtId:'f',number:1,origin:[107,-6],poleIds:['b','c','b']}]
 const result=buildAutomaticNetwork(project,'f',['b','c'],100)
 assert.equal(result.network.edges.length,2)
 assert.deepEqual(result.network.edges.map(e=>[e.from,e.to]),[['f','b'],['b','c']])
 assert.equal(applyAutomaticNetwork(project,result).distributionLines,project.distributionLines)
})
test('apply independently rejects a complete preview with a three-way pole',()=>{
 const project={...emptyAssignmentProject(),features:[p('f','FDT',0,0),p('a','Tiang',.001,0),p('b','Tiang',.002,.001),p('c','Tiang',.002,-.001)]}
 const preview=buildAutomaticNetwork(project,'f',['a','b','c'],300)
 const coords=Object.fromEntries(preview.network.nodes.map(n=>[n.id,n.coordinates]))
 const edges=[['f','a'],['a','b'],['a','c']].map(([a,b])=>edge(a,b,[coords[a],coords[b]]))
 assert.throws(()=>applyAutomaticNetwork(project,{...preview,network:{...preview.network,edges}}),/percabangan/)
})

test('a nearly tangential outward span uses the actual radial dip',()=>{
 const points=[[0,0],[.001,0],[.000999,.001]]
 const nodes=points.map(([x,y],i)=>node(String(i),x,y))
 const result=solveCableTree(nodes,[edge('0','1',points.slice(0,2)),edge('1','2',points.slice(1))])
 assert.equal(result.status,'optimal')
 assert.equal(result.edges.length,2)
})
test('three required ends report the proven line lower bound and mark only terminal poles',()=>{
 const nodes=[node('f',0,0),node('a',.001,0),node('b',0,.001),node('c',-.001,0)]
 const spokes=nodes.slice(1).map(n=>edge('f',n.id,[nodes[0].coordinates,n.coordinates]))
 const result=solveCableTree(nodes,spokes)
 assert.equal(result.status,'infeasible')
 assert.match(result.reason,/minimal 3 line/)
 assert.deepEqual(result.terminalIds.sort(),['a','b','c'])
})
test('explicit retry can connect an isolated pole without changing the original project',()=>{
 const project=fixture()
 const failed=buildAutomaticNetwork(project,'f',['b'],8)
 assert.equal(failed.network,undefined)
 assert.equal(failed.suggestedMaxSpan,12)
 const retried=buildAutomaticNetwork(project,'f',['b'],failed.suggestedMaxSpan)
 assert.equal(retried.network.maxSpan,12)
 assert.equal(retried.network.edges.length,1)
 assert.equal((project.automaticNetworks??[]).length,0)
})
