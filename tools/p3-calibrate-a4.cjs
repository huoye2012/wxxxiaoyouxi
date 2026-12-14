const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const crypto=require('node:crypto')
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')
const {execFileSync}=require('node:child_process')
const game=require('../core')
const {stars}=require('../js/config')
const {scoreTrayRun,scoreTimeRun,starParSeconds}=require('../js/save')
const {advance,copy,options,choicesFor,playMove,wilson,atomic}=require('./p3-calibrate-a3.cjs')

const policies=['random','edge','planner','casual','fast']
const bands=[[1,5,95,5],[6,20,90,5],[21,60,85,5],[61,200,80,6],[201,500,75,6],[501,800,72,6],[801,1020,70,6]]
const thresholds=[[2,1],[2,2],[3,1],[3,2]]
const waitLimit=30
const root=path.resolve(__dirname,'..')
const metrics=['waitedTicks','waits','recoveredAfterWait','firstWaitRuns','firstRecovered','firstRecoveredWithinInterval','timeoutFull','timeoutNoProgress','coreLoss','stalled']
const waitStats=()=>({waitedTicks:0,waits:0,recoveredAfterWait:0,firstRecoveredAt:0,timeoutFull:0,timeoutNoProgress:0})
const tick=(s)=>s.time/115
const percent=(n,d)=>d?(100*n/d).toFixed(2)+'%':'—'
const interval=(w,n)=>wilson(w,n).map(x=>percent(x,1)).join('–')
const acceptable=(s)=>s.wins>0&&s.stars[0]/s.wins<=.15&&s.stars[2]/s.wins>=.40&&s.stars[2]/s.wins<=.55

function waitForMove(state,stats){
  stats.waits++
  let elapsed=0
  let eligible
  while(state.status==='play'){
    const remaining=state.remaining
    const quota=state.tray.reduce((sum,r)=>sum+r.n,0)
    const start=tick(state)
    advance(state,waitLimit,()=>{
      if(state.status!=='play')return true
      eligible=options(state)
      return eligible.length>0
    })
    elapsed+=tick(state)-start
    if(state.status!=='play'||eligible?.length)break
    const noProgress=state.remaining===remaining&&state.tray.reduce((sum,r)=>sum+r.n,0)===quota
    // Let another window finish any in-flight or continuing work.
    if(state.simulateSegments&&(state.flights.length||!noProgress))continue
    if(state.tray.length>=state.trayLimit){
      stats.timeoutFull++
      state.status='lose'
    }else if(noProgress){
      stats.timeoutNoProgress++
      state.status='lose'
    }
  }
  stats.waitedTicks+=elapsed
  if(eligible?.length){
    stats.recoveredAfterWait++
    if(stats.waits===1)stats.firstRecoveredAt=elapsed
  }
  return eligible
}

function audit(level,seeds,policyNames,shared=true,cadences,onWin,formal=false){
  const index=level-1
  const initial=game.start(game.templates[index],index)
  const par=Math.ceil(initial.plan.filter(r=>!r.pair||r.first).length*stars.parFactor)
  if(formal)initial.simulateSegments=true
  const timePar=starParSeconds(initial.plan)
  initial.time=0
  initial.flights=[]
  const totals=new Map(policyNames.map(policy=>[policy,{
    wins:0,plays:0,moves:0,stars:[0,0,0],peaks:Array(initial.trayLimit+1).fill(0),
    ...(formal&&{allPeaks:Array(initial.trayLimit+1).fill(0)}),
    ...Object.fromEntries(metrics.map(key=>[key,0]))
  }]))
  const trials=policyNames.flatMap(policy=>Array.from({length:seeds},(_,i)=>({
    policy,seed:(Math.imul(level,0x9e3779b1)^Math.imul(i+1,0x85ebca6b))>>>0,
    ...(cadences&&{strategy:formal?policy:'casual',decisionMs:cadences[policy],decisionCarry:0})
  })))
  const pending=shared?[{state:initial,trials,moves:0,wait:waitStats()}]:
    trials.map(trial=>({state:copy(initial),trials:[trial],moves:0,wait:waitStats()}))
  while(pending.length){
    let {state,trials,moves,wait}=pending.pop()
    while(state.status==='play'&&moves<=initial.plan.length){
      if(!state.remaining||state.columns.every(col=>!col.length)){
        advance(state,state.remaining*10+100)
        break
      }
      let eligible=options(state)
      if(!eligible.length)eligible=waitForMove(state,wait)
      if(state.status!=='play')break
      assert.ok(eligible?.length)
      const [[i,same],...branches]=choicesFor(state,eligible,trials)
      moves++
      for(const [j,others] of branches){
        const branch=copy(state)
        playMove(branch,j)
        pending.push({state:branch,trials:others,moves,wait:{...wait}})
      }
      playMove(state,i)
      trials=same
    }
    const won=state.status==='win'
    for(const {policy} of trials){
      const row=totals.get(policy)
      row.plays++
      row.moves+=moves
      for(const key of ['waitedTicks','waits','recoveredAfterWait','timeoutFull','timeoutNoProgress'])row[key]+=wait[key]
      if(wait.waits)row.firstWaitRuns++
      if(wait.firstRecoveredAt){
        row.firstRecovered++
        const deadline=cadences?Math.floor(cadences[policy]/115):policy==='fast'?6:10
        if(wait.firstRecoveredAt<=deadline)row.firstRecoveredWithinInterval++
      }
      if(state.status==='play')row.stalled++
      if(state.status==='lose'&&!wait.timeoutFull&&!wait.timeoutNoProgress)row.coreLoss++
      if(formal)row.allPeaks[state.trayPeak||0]++
      if(won){
        const rating=formal?scoreTimeRun(state,state.time/1000,timePar):scoreTrayRun(state)
        row.wins++
        row.stars[rating-1]++
        row.peaks[state.trayPeak]++
        onWin?.(state,initial)
      }
    }
  }
  const colors=new Set(initial.level.layers.flat(2).filter(Boolean)).size
  return {level,chapter:initial.level.chapter+1,difficulty:initial.level.stars,par:formal?timePar:par,colors,tray:initial.trayLimit,rows:[...totals]}
}

function sum(results,policy,three=2,two=1){
  const total={wins:0,plays:0,stars:[0,0,0],...Object.fromEntries(metrics.map(key=>[key,0]))}
  for(const level of results){
    const row=new Map(level.rows).get(policy)
    for(const key of ['wins','plays',...metrics])total[key]+=row[key]
    row.peaks.forEach((n,peak)=>total.stars[peak<=level.tray-three?2:peak<=level.tray-two?1:0]+=n)
  }
  return total
}
function output(results,baseline,digest){
  const csv=['level,chapter,stars,policy,wins,plays,winRate,wilsonLow,wilsonHigh,avgMoves,avgPar,star1,star2,star3,'+metrics.join(',')+',peakHistogram']
  for(const level of results)for(const [policy,r] of level.rows){
    csv.push([level.level,level.chapter,level.difficulty,policy,r.wins,r.plays,(r.wins/r.plays).toFixed(6),
      ...wilson(r.wins,r.plays).map(x=>x.toFixed(6)),(r.moves/r.plays).toFixed(3),level.par,...r.stars,...metrics.map(key=>r[key]),r.peaks.join('/')].join(','))
  }
  const data=csv.join('\n')+'\n'
  const hash=crypto.createHash('sha256').update(data).digest('hex')
  const sections=bands.map(([lo,hi,target,tolerance])=>({name:lo+'–'+hi,target,tolerance,levels:results.filter(r=>r.level>=lo&&r.level<=hi)}))
  const totals=Object.fromEntries(policies.map(policy=>[policy,sum(results,policy)]))
  const overall=totals.casual
  const plays=policies.reduce((a,p)=>a+totals[p].plays,0)
  const stalled=policies.reduce((a,p)=>a+totals[p].stalled,0)
  const main=sections.map(s=>{
    const r=sum(s.levels,'casual')
    return {...s,r,pass:Math.abs(100*r.wins/r.plays-s.target)<=s.tolerance+1e-9}
  })
  const starsRows=(name,r)=>'| '+[name,r.wins,...r.stars.map(n=>percent(n,r.wins)),acceptable(r)?'达标':r.wins?'未达标':'无胜局'].join(' | ')+' |'
  const scans=[]
  for(const policy of ['casual','fast'])for(const [three,two] of thresholds){
    for(const s of [{name:'总体',levels:results},...sections]){
      scans.push(starsRows(policy+' · '+s.name+' · 三星−'+three+' 二星−'+two,sum(s.levels,policy,three,two)))
    }
  }
  const passed=main.every(s=>s.pass&&acceptable(s.r))&&acceptable(overall)&&stalled===0
  const seven=results.filter(r=>r.colors===7).length
  const six=results.filter(r=>r.tray===6).length
  atomic(path.join(root,'docs','p3-a4-calibration.csv'),data)
  atomic(path.join(root,'docs','P3-A4-DIFFICULTY.md'),[
    '# Gate 7A · P3-A4 等待节奏校准','',
    '**'+(passed?'自动化目标通过':'未通过')+'。** '+results.length+' 关，'+plays+' 局、'+stalled+' 局未结算。','',
    '- 核心基线 `'+baseline+'`，采样指纹 `'+digest+'`，CSV SHA-256 `'+hash+'`。',
    '- 采用主线 95 / 90 / 85 / 80 / 75 / 72 / 70 作为本轮判定目标。沿用各区间 5 或 6 个百分点容差，可选挑战或三星的目标为 40–55%，一星上限为 15%。本轮只测正式关卡的星级，挑战胜率待有挑战样本再验收。',
    '- 真实 send/tick，保持在途像素预留。casual 与其他对照策略每 10 tick 决策，fast 每 6 tick 决策，tick 为 115 毫秒。',
    '- 无合法列时按 tick 检查恢复。每 30 tick 检查一次超时，仍满槽或本窗口无搬运进展才判负。未满仍在搬运时继续等待。核心胜负和队列尾部结算照常。记录的等待仅包括无合法列阶段。',
    '- 初次遇阻按局计数，其余等待与恢复指标按事件累计。一局可多次等待。正常点击节奏和队列尾部自动结算之外的等待记入 waitedTicks。',
    '- 关卡、正式星级、经济、广告与产物保持冻结。七色关 '+seven+' 个，正式六格关 '+six+' 个。P3-B 继续暂停。',
    '', '## casual 主线胜率','',
    '| 关卡 | 目标 | 胜局／总局 | 模拟胜率 | Wilson 95% | 判定 |','| --- | --- | --- | --- | --- | --- |',
    ...main.map(({name,target,tolerance,r,pass})=>'| '+[name,target+'% ±'+tolerance+'pp',r.wins+'/'+r.plays,percent(r.wins,r.plays),interval(r.wins,r.plays),pass?'容差内':'未达标'].join(' | ')+' |'),
    '', '## 五策略对照','',
    '| 关卡 | random | edge | planner | casual | fast |','| --- | --- | --- | --- | --- | --- |',
    ...sections.map(s=>'| '+[s.name,...policies.map(policy=>{const r=sum(s.levels,policy);return percent(r.wins,r.plays)})].join(' | ')+' |'),
    '', '## 等待与判负','',
    '| 策略 | 等待 tick | 等待次数 | 恢复次数 | 初次遇阻局数 | 初次恢复局数 | 其中一间隔内 | 满槽超时 | 无进展超时 | 核心判负 |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...policies.map(p=>'| '+[p,...metrics.slice(0,-1).map(key=>totals[p][key])].join(' | ')+' |'),
    '', '## 星级阈值扫描','',
    '分母为各策略获胜场次。阈值从胜局托盘峰值直方图复算，没有修改正式结算规则。',
    '', '| 策略与阈值 | 胜局 | 一星 | 二星 | 三星 | 判定 |','| --- | ---: | ---: | ---: | ---: | --- |',...scans,
    '', '校准结果用于比较模型与关卡区间，绝对真人胜率仍需以真人操作样本验证。',''
  ].join('\n'))
  console.log(JSON.stringify({plays,stalled,hash,passed,main:main.map(({name,r,pass})=>({name,wins:r.wins,plays:r.plays,pass,starPass:acceptable(r)})),totals}))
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
  for(const f of [__filename,require.resolve('./p3-calibrate-a3.cjs'),path.join(root,'core.js'),path.join(root,'game.js'),path.join(root,'js','config.js'),path.join(root,'js','save.js')])fingerprint.update(fs.readFileSync(f))
  const digest=fingerprint.digest('hex')
  const checkpoint=flags.get('--checkpoint')||path.join(os.tmpdir(),'p3-a4-calibration-'+digest.slice(0,16)+'.json')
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
      assert.ok(row.rows.every(([,result])=>Number.isInteger(result.waitedTicks)))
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
  for(const level of workerData.group)parentPort.postMessage(audit(level,workerData.seeds,workerData.names))
}else if(require.main===module){
  main().catch(error=>{console.error(error);process.exitCode=1})
}else module.exports={audit,waitForMove,waitStats}
