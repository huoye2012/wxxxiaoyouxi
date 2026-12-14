const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const Module=require('node:module')
const {execFileSync}=require('node:child_process')
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')
const game=require('../core')
const {encodeSegment,decodeSegment}=require('../js/save')
const trayExperiment=process.argv.includes('--tray6')||workerData?.trayExperiment
const changedTray=index=>trayExperiment&&index>=300&&index!==500
const frozen=index=>index<=60||index===200||index===500
const fields=['name','chapter','stage','stars','gift','difficulty']

function proof(state){
  const cuts=[]
  let picks=0
  while(state.status==='play'){
    const next=state.plan.find(robot=>robot.n&&state.columns.some(col=>col.includes(robot)))
    const col=state.columns.findIndex(queue=>queue[0]===next)
    assert.ok(col>=0&&game.send(state,col),'基准选取失败 '+(state.index+1)+' #'+(picks+1))
    state.moves=++picks
    while(game.tick(state,true)&&state.status==='play')state.removed.length=0
    if(state.index>=60&&state.status==='play'&&game.segmentDue(state)){
      cuts.push(picks)
      state.segment=(state.segment||0)+1
    }
  }
  assert.equal(state.status,'win','基准路线未通关 '+(state.index+1))
  const segments=state.index>=60?[...cuts,picks].map((n,i)=>n-(cuts[i-1]||0)):[]
  assert.ok(picks<=180,'长度超限 '+(state.index+1)+' #'+picks)
  if(state.index>=60){
    assert.equal(segments.length,4,'四段检查 '+(state.index+1))
    assert.ok(segments.every(n=>n>0&&n<=45),'分段超限 '+(state.index+1)+' '+segments)
  }
  return {picks,segments}
}
function verifyResume(state,priorVersion){
  const snapshot=JSON.parse(JSON.stringify(encodeSegment(state)))
  const level=game.checkpointLevel(state.index,snapshot)
  assert.deepEqual(level.layers,state.level.layers,'存档层不一致 '+(state.index+1)+' '+priorVersion)
  assert.deepEqual(decodeSegment(snapshot,level).board,state.board)
}
function loadPhase3(){
  const filename=path.resolve(__dirname,'../phase-3-core.cjs')
  const prior=new Module(filename,module)
  prior.filename=filename
  prior._compile(workerData.phase3,filename)
  return prior.exports
}
function run(indices,source){
  const filename=path.resolve(__dirname,'../phase-1b-core.cjs')
  const baseline=new Module(filename,module)
  baseline.filename=filename
  baseline._compile(source,filename)
  const old=baseline.exports
  const phase3=trayExperiment?loadPhase3():null
  return indices.map(index=>{
    const level=game.templates[index], prior=old.templates[index]
    const initial=game.start(level,index), before=old.start(prior,index)
    if(phase3){
      const previous=phase3.templates[index]
      if(changedTray(index)){
        assert.equal(level.tray,6)
        const {tray,...definition}=level
        assert.deepEqual(definition,previous)
        assert.deepEqual({...initial,level:previous,trayLimit:7},phase3.start(previous,index))
      }else{
        assert.deepEqual(level,previous)
        assert.deepEqual(initial,phase3.start(previous,index))
      }
    }
    const families=new Set(level.layers.flat(2).filter(Boolean)).size
    if(frozen(index)){
      assert.deepEqual(level,prior,'冻结关卡 '+(index+1))
      assert.deepEqual(initial,before,'冻结初始状态 '+(index+1))
    }else{
      for(const field of fields)assert.equal(level[field],prior[field])
      assert.equal(level.landmark,(index+1)%10===0)
      if(index>=300)assert.equal(level.width,27)
      assert.equal(families,index<300?7:8)
      assert.equal(initial.trayLimit,index<300||changedTray(index)?6:7)
      const oldChallenge=old.challengeLevel(prior)
      const newChallenge=game.challengeLevel(level)
      assert.ok(newChallenge)
      for(const [core,variant] of [[old,oldChallenge],[game,newChallenge]]){
        if(!variant)continue
        const run=core.start(variant,index)
        run.mode='challenge'
        verifyResume(run,core===old?'Phase 1b 挑战':'Phase 2 挑战')
        if(core===game){if(changedTray(index))assert.equal(run.trayLimit,6);proof(run)}
      }
      if(index===701){
        const oldest=old.start(old.legacyLevel(index),index)
        delete oldest.segmentMoves
        verifyResume(oldest,'历史全尺寸')
      }
    }
    if(index>=60){
      verifyResume(before,'Phase 1b')
      verifyResume(initial,'Phase 2')
    }
    const {picks,segments}=proof(initial)
    if(phase3&&index>=300){
      const oldRoute=proof(phase3.start(phase3.templates[index],index))
      assert.deepEqual({picks,segments},oldRoute)
    }
    return [index+1,level.width,level.height,families,initial.trayLimit,picks,...segments,
      ...Array(4-segments.length).fill(''),Number(level.landmark===true),Number(frozen(index))]
  })
}
if(!isMainThread){
  parentPort.postMessage(run(workerData.indices,workerData.baseline))
}else{
  const baseline=execFileSync('git',['show','510e4f9:core.js'],{encoding:'utf8'})
  const phase3=trayExperiment?execFileSync('git',['show','dc8910e:core.js'],{encoding:'utf8'}):null
  const groups=Array.from({length:8},()=>[])
  game.templates.forEach((_,i)=>groups[i%groups.length].push(i))
  Promise.all(groups.map(indices=>new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{workerData:{indices,baseline,phase3,trayExperiment}})
    worker.once('message',resolve)
    worker.once('error',reject)
    worker.once('exit',code=>{if(code)reject(Error('Worker exit '+code))})
  }))).then(result=>{
    const rows=result.flat().sort((a,b)=>a[0]-b[0])
    assert.equal(rows.length,1020)
    const output=process.argv.slice(2).find(arg=>!arg.startsWith('--'))
    if(output)fs.writeFileSync(output,['level,width,height,matchingFamilies,tray,baselinePicks,segment1,segment2,segment3,segment4,landmark,frozen',...rows.map(r=>r.join(','))].join('\n')+'\n')
    console.log(JSON.stringify({levels:rows.length,frozen:rows.filter(r=>r[11]).length,
      seven:rows.filter(r=>r[3]===7&&r[4]===6&&!r[11]).length,eight:rows.filter(r=>r[3]===8&&r[4]===7&&!r[11]).length,
      landmarks:rows.filter(r=>r[10]).length,maxPicks:Math.max(...rows.map(r=>r[5])),
      maxSegment:Math.max(...rows.flatMap(r=>r.slice(6,10))) }))
  }).catch(error=>{console.error(error);process.exitCode=1})
}
