module.exports=function createFrameAudit(windowMs=60000){
  let previous, total=0, samples=[]
  return now=>{
    if(!Number.isFinite(now))return
    if(previous===undefined){previous=now;return}
    const delta=now-previous
    previous=now
    if(delta<=0)return
    samples.push(delta)
    total+=delta
    if(total<windowMs)return
    samples.sort((a,b)=>a-b)
    const percentile=q=>samples[Math.ceil(samples.length*q)-1]
    return {seconds:total/1000,fps:samples.length*1000/total,
      p95Ms:percentile(.95),p99Ms:percentile(.99),slowFrames:samples.filter(ms=>ms>25).length}
  }
}
