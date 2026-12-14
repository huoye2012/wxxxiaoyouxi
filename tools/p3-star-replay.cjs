const assert=require('node:assert/strict')
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')
const {audit}=require('./p3-calibrate-a4.cjs')
const {starParSeconds,scoreTimeRun}=require('../js/save')

const thresholds=[2.65,2.69,3,3.075,3.09,3.10,3.11,3.12,3.15,3.3]
const archived=[
  [53,87.9,true],[53,93.1,false],[53,107.0,false],
  [66,201.1,true],[66,203.3,true],[66,207.0,true],
  [52,124.4,true],[52,132.1,true],[52,140.0,true]
]
const counts=()=>thresholds.map(()=>[0,0,0])
function count(totals,seconds,parFor){
  thresholds.forEach((secondsPerPick,i)=>totals[i][scoreTimeRun({},seconds,parFor(secondsPerPick))-1]++)
}
if(!isMainThread){
  const totals=counts()
  let wins=0
  for(let level=workerData+1;level<=1020;level+=8){
    const result=audit(level,1,['3000'],true,{'3000':3000},(state,initial)=>{
      wins++
      count(totals,state.time/1000,rate=>starParSeconds(initial.plan,rate))
    })
    assert.equal(result.rows[0][1].plays,1)
    assert.equal(result.rows[0][1].stalled,0)
  }
  parentPort.postMessage({totals,wins})
}else{
  const human=counts()
  for(const [picks,seconds,won] of archived)if(won)count(human,seconds,rate=>picks*rate)
  Promise.all(Array.from({length:8},(_,workerData)=>new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{workerData})
    worker.once('message',resolve)
    worker.once('error',reject)
    worker.once('exit',code=>{if(code)reject(new Error('Replay worker exited: '+code))})
  }))).then(results=>{
    const wins=results.reduce((sum,result)=>sum+result.wins,0)
    console.log(JSON.stringify({plays:1020,wins,archivePlays:archived.length,thresholds:thresholds.map((secondsPerPick,i)=>({
      secondsPerPick,human:human[i],
      automated:results.reduce((total,result)=>total.map((n,j)=>n+result.totals[i][j]),[0,0,0])
    }))},null,2))
  }).catch(error=>{console.error(error);process.exitCode=1})
}
