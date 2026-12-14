const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const crypto=require('node:crypto')
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')
const {execFileSync}=require('node:child_process')
const game=require('../core')
const {audit}=require('./p3-calibrate-a4.cjs')
const {atomic,wilson}=require('./p3-calibrate-a3.cjs')

const cadences={'1150':1150,'1500':1500,'2000':2000,'2500':2500,'3000':3000}
const policies=Object.keys(cadences)
const root=path.resolve(__dirname,'..')
const bands=[[1,5,95,5],[6,20,90,5],[21,60,85,5],[61,200,80,6],[201,500,75,6],[501,800,72,6],[801,1020,70,6]]
const percent=(n,d)=>d?(100*n/d).toFixed(2)+'%':'—'
const seconds=p=>(cadences[p]/1000).toFixed(2)
function output(results,baseline,digest){
  const csv=['level,decisionMs,trayCapacity,wins,plays,winRate,wilsonLow,wilsonHigh,star1,star2,star3,peakHistogram,waitedTicks,waits,recoveries,timeoutFull,timeoutNoProgress,coreLoss,stalled']
  for(const level of results)for(const [p,r] of level.rows){
    csv.push([level.level,cadences[p],level.tray,r.wins,r.plays,(r.wins/r.plays).toFixed(6),
      ...wilson(r.wins,r.plays).map(x=>x.toFixed(6)),...r.stars,r.peaks.join('/'),
      r.waitedTicks,r.waits,r.recoveredAfterWait,r.timeoutFull,r.timeoutNoProgress,r.coreLoss,r.stalled].join(','))
  }
  const totals=policies.map(p=>{
    const segments=bands.map(([lo,hi,target,tolerance])=>{
      const r={lo,hi,target,tolerance,wins:0,plays:0,stars:[0,0,0],peaks:new Map(),stalled:0}
      for(const level of results){
        if(level.level<lo||level.level>hi)continue
        const row=new Map(level.rows).get(p)
        r.wins+=row.wins
        r.plays+=row.plays
        r.stalled+=row.stalled
        row.stars.forEach((n,i)=>r.stars[i]+=n)
        const histogram=r.peaks.get(level.tray)||Array(level.tray+1).fill(0)
        row.peaks.forEach((n,i)=>histogram[i]+=n)
        r.peaks.set(level.tray,histogram)
      }
      r.error=100*r.wins/r.plays-target
      return r
    })
    return {p,segments,mae:segments.reduce((sum,r)=>sum+Math.abs(r.error),0)/segments.length}
  })
  const ranked=[...totals].sort((a,b)=>a.mae-b.mae)
  const data=csv.join('\n')+'\n'
  const hash=crypto.createHash('sha256').update(data).digest('hex')
  const writes=name=>path.join(root,'docs',name)
  atomic(writes('p3-a5-cadence.csv'),data)
  const stalled=totals.reduce((sum,t)=>sum+t.segments.reduce((n,r)=>n+r.stalled,0),0)
  const md=[
    '# P3-A5 · casual 点击节奏扫描','',
    '1,020 关 × 50 种子 × 5 档，共 255,000 局。未结算 '+stalled+' 局。','',
    '- 核心关卡基线 `'+baseline+'`。运行输入指纹 `'+digest+'`。CSV SHA-256 `'+hash+'`。',
    '- 所有节奏仅用 casual 可见信息策略，沿用 A4 的在途搬运、30 tick 等待窗口与正式托盘峰值星级。节奏误差累积到下一次，固定 tick 为 115 毫秒，长期平均为标称间隔。遇阻的额外等待另计。',
    '- 排序使用七区间等权平均绝对误差。Wilson 95% 区间是模拟二项结果统计。',
    '- 可信度待真人点击间隔验证。未确认前保持 Gate 7A 开放与 P3-B 暂停。','',
    '## 节奏排序','',
    '| 间隔（秒） | 七区间平均绝对误差（百分点） | 容差内区间 |','| ---: | ---: | ---: |',
    ...ranked.map(t=>'| '+[seconds(t.p),t.mae.toFixed(2),t.segments.filter(r=>Math.abs(r.error)<=r.tolerance+1e-9).length+'/7'].join(' | ')+' |'),
    '', '## 分段胜率、星级与托盘峰值','',
    '托盘峰值直方图按容量分列，槽位从 0 递增，星级百分比以胜局为分母。','',
    '| 间隔（秒） | 关卡 | 目标 | 胜局／总局 | 胜率 | Wilson 95% | 一／二／三星 | 胜局峰值直方图 |',
    '| ---: | --- | ---: | ---: | ---: | --- | --- | --- |',
    ...totals.flatMap(t=>t.segments.map(r=>'| '+[seconds(t.p),r.lo+'–'+r.hi,r.target+'%',r.wins+'/'+r.plays,
      percent(r.wins,r.plays),wilson(r.wins,r.plays).map(x=>percent(x,1)).join('–'),
      r.stars.map(n=>percent(n,r.wins)).join(' / '),
      [...r.peaks].map(([cap,h])=>cap+'格 '+h.join('/')).join('，')].join(' | ')+' |'))
  ]
  atomic(writes('P3-A5-CADENCE.md'),md.join('\n')+'\n')
  console.log(JSON.stringify({plays:255000,stalled,hash,ranking:ranked.map(t=>({ms:cadences[t.p],mae:t.mae,segments:t.segments.map(r=>({wins:r.wins,plays:r.plays,stars:r.stars}))}))}))
}


async function main(){
  const flags=new Map()
  for(let i=2;i<process.argv.length;i+=2){
    const key=process.argv[i]
    if(!['--levels','--seeds','--policies','--workers','--checkpoint'].includes(key)||!process.argv[i+1])throw Error('未知或缺少参数 '+key)
    flags.set(key,process.argv[i+1])
  }
  const match=(flags.get('--levels')||'1-1020').match(/^(\d+)-(\d+)$/)
  assert.ok(match)
  const [first,last]=match.slice(1).map(Number)
  const seeds=Number(flags.get('--seeds')||50), count=Number(flags.get('--policies')||5)
  const workers=Number(flags.get('--workers')||Math.max(1,Math.min(8,os.availableParallelism()-1)))
  assert.ok(first>=1&&last<=game.templates.length&&first<=last)
  assert.ok(Number.isInteger(seeds)&&seeds>0&&Number.isInteger(count)&&count>=1&&count<=5)
  assert.ok(Number.isInteger(workers)&&workers>=1&&workers<=8)
  const names=policies.slice(0,count)
  const baseline=execFileSync('git',['rev-parse','gate6-pass^{commit}'],{cwd:root,encoding:'utf8'}).trim()
  const fingerprint=crypto.createHash('sha256').update(JSON.stringify([first,last,seeds,names]))
  for(const f of [__filename,require.resolve('./p3-calibrate-a3.cjs'),require.resolve('./p3-calibrate-a4.cjs'),path.join(root,'core.js'),path.join(root,'game.js'),path.join(root,'js','config.js'),path.join(root,'js','save.js')])fingerprint.update(fs.readFileSync(f))
  const digest=fingerprint.digest('hex')
  const checkpoint=flags.get('--checkpoint')||path.join(os.tmpdir(),'p3-a5-calibration-'+digest.slice(0,16)+'.json')
  const results=new Map()
  if(fs.existsSync(checkpoint)){
    const saved=JSON.parse(fs.readFileSync(checkpoint,'utf8'))
    assert.equal(saved.digest,digest,'断点来自其他代码或采样参数')
    for(const r of saved.results)results.set(r.level,r)
  }
  const remaining=Array.from({length:last-first+1},(_,i)=>first+i).filter(level=>!results.has(level))
  const groups=Array.from({length:Math.min(workers,remaining.length)},()=>[])
  for(const [i,level] of remaining.entries())groups[i%groups.length].push(level)
  console.log(JSON.stringify({checkpoint,resumed:results.size,first,last,seeds,policies:names,workers:groups.length}))
  await Promise.all(groups.map(group=>new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{workerData:{group,seeds,names}})
    worker.on('message',row=>{
      assert.deepEqual(row.rows.map(([p])=>p),names)
      results.set(row.level,row)
      atomic(checkpoint,JSON.stringify({digest,results:[...results.values()]}))
      if(results.size%20===0||results.size===last-first+1)console.log(JSON.stringify({levelsDone:results.size,playsDone:results.size*count*seeds}))
    })
    worker.once('error',reject)
    worker.once('exit',code=>code===0?resolve():reject(Error('校准 worker 退出：'+code)))
  })))
  const completed=[...results.values()].sort((a,b)=>a.level-b.level)
  assert.equal(completed.length,last-first+1)
  for(const [i,row] of completed.entries()){
    assert.equal(row.level,first+i)
    assert.deepEqual(row.rows.map(([policy,r])=>[policy,r.plays]),names.map(policy=>[policy,seeds]))
    for(const [,r] of row.rows)assert.equal(r.stars.reduce((a,b)=>a+b),r.wins)
    for(const [,r] of row.rows){
      assert.equal(r.peaks.reduce((a,b)=>a+b),r.wins)
      assert.equal(r.wins+r.timeoutFull+r.timeoutNoProgress+r.coreLoss+r.stalled,r.plays)
      assert.ok(r.firstRecoveredWithinInterval<=r.firstRecovered&&r.firstRecovered<=r.firstWaitRuns&&r.recoveredAfterWait<=r.waits)
    }
  }
  if(first===1&&last===1020&&seeds===50&&count===5)output(completed,baseline,digest)
  else console.log(JSON.stringify({sample:true,levels:completed.length,plays:completed.length*count*seeds}))
}
if(!isMainThread&&require.main===module){
  for(const level of workerData.group)parentPort.postMessage(audit(level,workerData.seeds,workerData.names,true,cadences))
}else if(require.main===module){
  main().catch(error=>{console.error(error);process.exitCode=1})
}else module.exports={cadences}
