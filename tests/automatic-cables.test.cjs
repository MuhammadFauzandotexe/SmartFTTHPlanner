const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path')
const load=require('./helpers/load-typescript.cjs')
const {cableConflict,solveContinuousPaths,buildAutomaticNetwork,applyAutomaticNetwork}=load(path.resolve(__dirname,'../lib/automatic-cables.ts'))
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
 const result=solveContinuousPaths(nodes,candidates)
 assert.equal(result.status,'optimal');assert.equal(result.edges.length,3)
 assert.equal(result.edges.reduce((s,e)=>s+e.meters,0),5)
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
 const result=solveContinuousPaths([node('a',0,0),node('b',1,1),node('c',0,1),node('d',1,0)],[edge('a','b',[[0,0],[1,1]]),edge('c','d',[[0,1],[1,0]])],[],-1)
 assert.equal(result.status,'timeout')
})

test('search replaces crossing forward diagonals with two complete outward lines',()=>{
 const points={a:[0,0],b:[1,1],c:[1,-1],d:[4,-1],e:[4,1]}
 const nodes=Object.entries(points).map(([id,[x,y]])=>node(id,x,y))
 const link=(a,b,m)=>edge(a,b,[points[a],points[b]],m)
 const result=solveContinuousPaths(nodes,[link('a','b',1),link('a','c',1),link('b','d',1),link('c','e',1),link('b','e',3),link('c','d',3)])
 assert.equal(result.status,'optimal')
 assert.equal(result.edges.reduce((sum,e)=>sum+e.meters,0),8)
})
test('manual loops cannot be silently deleted and other existing survey cables block intersections',()=>{
 const project=fixture()
 project.distributionLines=[{id:'f:distribution:1',fdtId:'f',number:1,origin:[107,-6],poleIds:['b','c','a']}]
 const result=buildAutomaticNetwork(project,'f',['a','b','c'],100)
 assert.equal(result.status,'infeasible');assert.match(result.reason,/siklus/)
})

test('both formerly balanced alternatives are infeasible when any fork is forbidden',()=>{
 const coords={f:[-1,0],a:[0,0],b:[1,0],d:[2,0],e:[-1,1],c:[0,1],g:[2,1],x:[1,-1]}
 const nodes=Object.entries(coords).map(([id,[x,y]])=>node(id,x,y))
 const link=(a,b,m,manual=false)=>({...edge(a,b,[coords[a],coords[b]],m),manual})
 const fixed=[link('f','a',10,true),link('a','b',10,true),link('b','d',10,true),
   link('e','c',10,true),link('c','g',10,true)]
 // The two manual chains require exactly one bridge, and x requires b-x.
 const candidates=[link('b','x',10),link('a','c',40),link('d','g',48)]
 for(const budget of [500,1800]) {
   const result=solveContinuousPaths(nodes,candidates,fixed,budget)
   assert.equal(result.status,'infeasible')
   assert.deepEqual(result.edges,[])
 }
})
test('one open path has priority even when two shorter paths are available',()=>{
 const nodes=[node('f',0,0),node('a',1,0),node('b',0,1)]
 const result=solveContinuousPaths(nodes,[edge('f','a',[[0,0],[1,0]],1),edge('f','b',[[0,0],[0,1]],1),edge('a','b',[[1,0],[0,1]],10)])
 assert.equal(result.status,'optimal')
 assert.equal(result.edges.filter(e=>e.from==='f').length,1)
 assert.equal(result.edges.reduce((sum,e)=>sum+e.meters,0),11)
 assert.ok(result.edges.every(e=>e.to!=='f'))
})
test('two routes start at the FDT only when one is impossible',()=>{
 const nodes=[node('f',0,0),node('a',1,0),node('b',0,1)]
 const result=solveContinuousPaths(nodes,[edge('f','a',[[0,0],[1,0]]),edge('f','b',[[0,0],[0,1]])])
 assert.equal(result.status,'optimal')
 assert.equal(result.edges.length,2)
 assert.ok(result.edges.every(e=>e.from==='f'))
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
 assert.equal(preview.network.edges.filter(e=>e.from==='f').length,1)
 assert.doesNotThrow(()=>applyAutomaticNetwork(project,preview))
})
test('a bend back toward the FDT is allowed when the route stays open',()=>{
 const project=fixture()
 project.features.push({id:'hairpin',category:'Jalur kabel',dropSupport:true,geometry:{type:'LineString',
   coordinates:[[107,-6],[107.0002,-6.0001],[107.0001,-6]]}})
 const preview=buildAutomaticNetwork(project,'f',['b'],100)
 assert.equal(preview.status,'optimal')
 assert.equal(preview.network.edges[0].coordinates.length,3)
 assert.doesNotThrow(()=>applyAutomaticNetwork(project,preview))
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

test('an open path can move closer to the FDT',()=>{
 const points=[[0,0],[.001,0],[.000999,.001]]
 const nodes=points.map(([x,y],i)=>node(String(i),x,y))
 const result=solveContinuousPaths(nodes,[edge('0','1',points.slice(0,2)),edge('1','2',points.slice(1))])
 assert.equal(result.status,'optimal')
 assert.equal(result.edges.length,2)
})
test('three required ends exceed the two available FDT outlets',()=>{
 const nodes=[node('f',0,0),node('a',.001,0),node('b',0,.001),node('c',-.001,0)]
 const spokes=nodes.slice(1).map(n=>edge('f',n.id,[nodes[0].coordinates,n.coordinates]))
 const result=solveContinuousPaths(nodes,spokes)
 assert.equal(result.status,'infeasible')
 assert.match(result.reason,/kapasitas 2 keluaran/)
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

test('equal-length alternatives favor staying in the same corridor', () => {
  const nodes = [node('f', 0, 0), node('a', 1, 0), node('b', 1, 1)]
  const first = { ...edge('f', 'a', [[0, 0], [1, 0]]), corridorId: 'main' }
  const switching = { ...edge('a', 'b', [[1, 0], [1, 1]]), id: 'a-switch', corridorId: 'side' }
  const same = { ...switching, id: 'b-same', corridorId: 'main' }
  const result = solveContinuousPaths(nodes, [first, switching, same])
  assert.equal(result.status, 'optimal')
  assert.deepEqual(result.edges.map(e => e.id), [first.id, same.id])
})

test('corridors connect through the intervening surveyed pole and reject an inaccessible target', () => {
  const project = fixture()
  project.features.push(p('isolated', 'Tiang', 107.0004, -6.0004))
  const corridor = (id, coordinates) => ({ id, category: 'Jalur kabel', dropSupport: true, geometry: { type: 'LineString', coordinates } })
  project.features.push(
    corridor('main', [[107, -6], [107.0002, -6]]),
    corridor('connector', [[107.0001, -6], [107.0001, -6.0001]]),
  )
  const result = buildAutomaticNetwork(project, 'f', ['b', 'c'], 100)
  assert.equal(result.status, 'optimal')
  assert.deepEqual(result.network.edges.map(e => [e.from, e.to, e.corridorId]), [['f', 'b', 'main'], ['b', 'c', 'connector']])
  const blocked = buildAutomaticNetwork(project, 'f', ['b', 'c', 'isolated'], 100)
  assert.equal(blocked.status, 'infeasible')
  assert.deepEqual(blocked.isolated, ['isolated'])
})
