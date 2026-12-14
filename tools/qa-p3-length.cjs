const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const Module=require('node:module')
const {execFileSync}=require('node:child_process')
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')
const game=require('../core')

const root=path.join(__dirname,'..')
const paletteOf=level=>[...new Set(level.layers.flat(2).filter(Boolean))].sort()

function proof(level,index){
  const state=game.start(level,index)
  const total=state.total
  const mechanisms={ice:state.ice.size>0,lock:!!state.key,wrap:state.covered>0,pair:state.plan.some(r=>r.pair)}
  const cuts=[]
  let picks=0
  while(state.status==='play'){
    const next=state.plan.find(r=>r.n&&state.columns.some(col=>col.includes(r)))
    const col=state.columns.findIndex(q=>q[0]===next)
    assert.ok(col>=0&&game.send(state,col),'基准选取失败，第 '+(index+1)+' 关，第 '+(picks+1)+' 次')
    state.moves=++picks
    while(game.tick(state,true)&&state.status==='play')state.removed.length=0
    if(game.segmentDue(state)&&state.segmentMoves){
      cuts.push(picks)
      state.segment=(state.segment||0)+1
    }
  }
  assert.equal(state.status,'win','基准路线未通关，第 '+(index+1)+' 关')
  const segments=state.segmentMoves?[...cuts,picks].map((n,i)=>n-(cuts[i-1]||0)):[]
  assert.ok(picks<=180,JSON.stringify({index,picks}))
  if(game.usesMoveSegments(index)){
    assert.ok(Object.values(mechanisms).every(Boolean),'存在机制缺失，第 '+(index+1)+' 关')
    assert.equal(segments.length,4)
    assert.ok(picks<=180&&segments.every(n=>n>0&&n<=45),JSON.stringify({index,picks,segments}))
  }
  return {picks,segments,total}
}

function run(indices){
  const baseline=new Module(path.join(root,'core-length-baseline.cjs'),module)
  baseline.filename=path.join(root,'core-length-baseline.cjs')
  baseline._compile(workerData.baseline,baseline.filename)
  const old=baseline.exports
  const targeted=new Set(workerData.targeted)
  return indices.map(i=>{
    const level=game.templates[i],previous=old.templates[i]
    if(!targeted.has(i+1)){
      assert.deepEqual(level,previous,'范围外关卡定义变化，第 '+(i+1)+' 关')
      assert.deepEqual(game.start(level,i),old.start(previous,i),'范围外关卡队列变化，第 '+(i+1)+' 关')
    }else{
      assert.ok(level.width*level.height<previous.width*previous.height)
      for(const field of ['name','chapter','stage','stars','gift','difficulty'])assert.equal(level[field],previous[field])
      assert.deepEqual(paletteOf(level),paletteOf(previous))
      assert.deepEqual(game.legacyLevel(i).layers,previous.layers)
    }
    const normal=proof(level,i)
    const challenge=game.usesMoveSegments(i)?game.challengeLevel(level):null
    assert.ok(!game.usesMoveSegments(i)||challenge)
    const extra=challenge?proof(challenge,i):null
    return {level:i+1,normal,extra}
  })
}

async function main(){
  const baseline=execFileSync('git',['show','884d642:core.js'],{cwd:root,encoding:'utf8'})
  const targeted=[501,502,504,507,519,522,525,564,582]
  assert.ok(game.templates.slice(500).every(level=>level.width===27))
  const groups=Array.from({length:8},()=>[])
  game.templates.forEach((_,i)=>groups[i%groups.length].push(i))
  const result=await Promise.all(groups.map(indices=>new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{workerData:{indices,baseline,targeted}})
    worker.once('message',resolve)
    worker.once('error',reject)
    worker.once('exit',code=>{if(code)reject(new Error('长度验收进程退出，代码 '+code))})
  })))
  const rows=result.flat().sort((a,b)=>a.level-b.level)
  assert.equal(rows.length,1020)
  const lines=['level,baselinePicks,segment1,segment2,segment3,segment4,pixelsAndWrap,challengePicks,challengeSegment1,challengeSegment2,challengeSegment3,challengeSegment4']
  for(const {level,normal,extra} of rows){
    lines.push([level,normal.picks,...(normal.segments.length?normal.segments:Array(4).fill('')),normal.total,
      ...(extra?[extra.picks,...extra.segments]:Array(5).fill(''))].join(','))
  }
  if(process.argv[2])fs.writeFileSync(process.argv[2],lines.join('\n')+'\n')
  const segmented=rows.filter(r=>r.extra)
  console.log(JSON.stringify({levels:rows.length,changed:targeted.length,challengeLevels:segmented.length,
    maximum:Math.max(...rows.map(r=>r.normal.picks)),maxSegment:Math.max(...segmented.flatMap(r=>r.normal.segments)),
    maxChallenge:Math.max(...segmented.map(r=>r.extra.picks)),maxChallengeSegment:Math.max(...segmented.flatMap(r=>r.extra.segments)),
    final:rows.at(-1)}))
}
if(!isMainThread)parentPort.postMessage(run(workerData.indices))
else main().catch(error=>{console.error(error);process.exitCode=1})
