const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const {Worker,isMainThread,parentPort,workerData} = require('node:worker_threads')
const {execFileSync} = require('node:child_process')
const game = require('../core')
const {stars} = require('../js/config')
const {scoreTrayRun} = require('../js/save')

const policies = ['random','edge','planner','greedy','casual']
const bands = [[1,5,95,5],[6,20,90,5],[21,60,82,5],[61,200,72,6],[201,500,62,6],[501,800,52,6],[801,1020,45,6]]
const header = 'level,chapter,stars,policy,wins,plays,winRate,wilsonLow,wilsonHigh,avgMoves,avgPar,star1,star2,star3'
const root = path.resolve(__dirname,'..')
const doc = name => path.join(root,'docs',name)

function copy(state){
  const plan=state.plan.map(robot=>({...robot}))
  const robot=r=>plan[r.ordinal]
  return {...state,plan,board:state.board.map(row=>row.slice()),opened:new Set(state.opened),
    ice:new Set(state.ice),tools:state.tools.slice(),columns:state.columns.map(col=>col.map(robot)),tray:state.tray.map(robot)}
}
function random(trial){
  trial.seed=(trial.seed+0x6D2B79F5)>>>0
  let n=trial.seed
  n=Math.imul(n^(n>>>15),n|1)
  n^=n+Math.imul(n^(n>>>7),n|61)
  return ((n^(n>>>14))>>>0)/4294967296
}
function options(state){
  if(state.tray.length>=state.trayLimit)return []
  return state.columns.flatMap((col,i)=>{
    const robot=col[0]
    if(!robot||robot.locked)return []
    const mateIndex=robot.pair?game.partner(state,i):-1
    if(robot.pair&&(!robot.first||mateIndex<0||state.tray.length>state.trayLimit-2))return []
    return [{i,robot,mate:state.columns[mateIndex]?.[0]}]
  })
}
function frontier(state){
  const cells=game.exposed(state.board,null,[],state.opened)
  if(state.covered)cells.push(...game.exposed(state.board,null,[],state.opened,true))
  const colors=new Map()
  for(const cell of cells)colors.set(cell.c,(colors.get(cell.c)||0)+1)
  return colors
}
function choicesFor(state,eligible,trials){
  const groups=new Map()
  let planner
  let visible
  for(const trial of trials){
    let policy=trial.policy
    if(policy==='casual'){
      if(random(trial)<.225)policy='random'
    }
    let move
    if(policy==='planner')move=planner??=eligible.reduce((best,o)=>o.robot.ordinal<best.robot.ordinal?o:best)
    else if(policy==='random')move=eligible[Math.floor(random(trial)*eligible.length)]
    else{
      visible??=frontier(state)
      if(policy==='casual'){
        const scores=casualScores(eligible.map(o=>({i:o.i,blocks:[o.robot,o.mate].filter(Boolean).map(({c,n})=>({c,n})),preview:state.columns[o.i].slice(1,3).map(({c,n,pair,locked})=>({c,n,paired:!!pair,locked:!!locked}))})),
          visible,state.tray.map(({c,n})=>({c,n})),state.trayLimit)
        let best=-Infinity
        for(const option of eligible){const score=scores.get(option.i)+random(trial)*.2;if(score>best){best=score;move=option}}
      }else{
      const value=robot=>{
        const count=visible.get(robot.c)||0
        return policy==='edge'?Number(count>0):Math.min(count,robot.n)*4096+robot.n
      }
      let best=-Infinity
      for(const option of eligible){
        const score=value(option.robot)+(option.mate?value(option.mate):0)+random(trial)
        if(score>best){best=score;move=option}
      }
      }
    }
    if(!groups.has(move.i))groups.set(move.i,[])
    groups.get(move.i).push(trial)
  }
  return groups
}
function casualScores(options,visible,tray,capacity){
  const free=capacity-tray.length
  return new Map(options.map(({i,blocks,preview})=>{
    const supply=new Map(visible)
    for(const block of tray)supply.set(block.c,Math.max(0,(supply.get(block.c)||0)-block.n))
    let cargo=0, released=0, quota=0
    for(const {c,n} of blocks){
      const canMove=Math.min(n,supply.get(c)||0)
      cargo+=canMove; quota+=n
      released+=Number(canMove===n)
      supply.set(c,(supply.get(c)||0)-canMove)
    }
    const blocked=blocks.length-released
    const previewValue=preview.reduce((score,r,j)=>score+(r.locked||r.paired?0:Math.min(r.n,visible.get(r.c)||0)*(.08-j*.04)),0)
    return [i,cargo*.45+released*6+quota*.018+previewValue-blocked*(2+4/free)-(blocks.length===2?.5:0)]
  }))
}
function settle(state){
  while(state.status==='play'&&game.tick(state,true)){}
}
function audit(level,seeds,policyNames,shared=true){
  const index=level-1
  const initial=game.start(game.templates[index],index)
  const par=Math.ceil(initial.plan.filter(robot=>!robot.pair||robot.first).length*stars.parFactor)
  const cap=initial.plan.length+5
  const totals=new Map(policyNames.map(policy=>[policy,{wins:0,plays:0,moves:0,remaining:0,stars:[0,0,0],stalled:0}]))
  const trials=policyNames.flatMap(policy=>Array.from({length:seeds},(_,i)=>({
    policy,seed:(Math.imul(level,0x9e3779b1)^Math.imul(i+1,0x85ebca6b))>>>0
  })))
  const pending=shared?[{state:initial,trials,moves:0}]:trials.map(trial=>({state:copy(initial),trials:[trial],moves:0}))
  while(pending.length){
    let {state,trials,moves}=pending.pop()
    while(state.status==='play'&&moves<cap){
      let eligible=options(state)
      if(!eligible.length){
        settle(state)
        eligible=options(state)
        if(state.status!=='play'||!eligible.length)break
      }
      const groups=[...choicesFor(state,eligible,trials)]
      const nextMoves=moves+1
      for(const [i,others] of groups.slice(1)){
        const branch=copy(state)
        assert.ok(game.send(branch,i))
        branch.trayPeak=Math.max(branch.trayPeak||0,branch.tray.length)
        settle(branch)
        pending.push({state:branch,trials:others,moves:nextMoves})
      }
      const [i,same]=groups[0]
      assert.ok(game.send(state,i))
      state.trayPeak=Math.max(state.trayPeak||0,state.tray.length)
      settle(state)
      trials=same
      moves=nextMoves
    }
    const won=state.status==='win'
    const rating=won?scoreTrayRun(state):0
    for(const {policy} of trials){
      const row=totals.get(policy)
      row.plays++
      row.moves+=moves
      row.remaining+=state.remaining
      if(state.status==='play')row.stalled++
      if(won){row.wins++;row.stars[rating-1]++}
    }
  }
  const colors=new Set(initial.level.layers.flat(2).filter(Boolean)).size
  return {level,chapter:initial.level.chapter+1,difficulty:initial.level.stars,par,colors,tray:initial.trayLimit,rows:[...totals]}
}

function wilson(wins,plays){
  if(!plays)return [0,0]
  const p=wins/plays,z=1.959963984540054
  const divisor=1+z*z/plays
  const mean=(p+z*z/(2*plays))/divisor
  const radius=z*Math.sqrt((p*(1-p)+z*z/(4*plays))/plays)/divisor
  return [Math.max(0,mean-radius),Math.min(1,mean+radius)]
}
const percent=(n,d)=>d?(100*n/d).toFixed(2)+'%':'—'
const range=(wins,plays)=>wilson(wins,plays).map(x=>percent(x,1)).join('–')
function atomic(file,data){
  fs.writeFileSync(file+'.tmp',data)
  const pause=new Int32Array(new SharedArrayBuffer(4))
  for(let attempt=0;;attempt++){
    try{fs.renameSync(file+'.tmp',file);return}
    catch(error){
      if(attempt>=15||!['EPERM','EBUSY','EACCES'].includes(error.code))throw error
      Atomics.wait(pause,0,0,50*(attempt+1))
    }
  }
}
function output(results,baseline,digest){
  const csv=[header]
  const table=[]
  const distribution=[]
  const sum=(subset,policy)=>{
    const rows=subset.map(level=>new Map(level.rows).get(policy)).filter(Boolean)
    return rows.reduce((total,r)=>{
      total.wins+=r.wins
      total.plays+=r.plays
      total.stalled+=r.stalled
      for(let i=0;i<3;i++)total.stars[i]+=r.stars[i]
      return total
    },{wins:0,plays:0,stalled:0,stars:[0,0,0]})
  }
  for(const level of results)for(const [policy,r] of level.rows){
    const [lo,hi]=wilson(r.wins,r.plays)
    csv.push([level.level,level.chapter,level.difficulty,policy,r.wins,r.plays,(r.wins/r.plays).toFixed(6),
      lo.toFixed(6),hi.toFixed(6),(r.moves/r.plays).toFixed(3),level.par,...r.stars].join(','))
  }
  const overall=sum(results,'casual')
  const byBand=bands.map(([low,high,target,tolerance])=>{
    const subset=results.filter(r=>r.level>=low&&r.level<=high)
    const r=sum(subset,'casual')
    const observed=r.wins/r.plays*100
    const pass=Math.abs(observed-target)<=tolerance+1e-9
    const starsPass=r.wins>0&&r.stars[0]/r.wins<=.15&&r.stars[2]/r.wins>=.4&&r.stars[2]/r.wins<=.65
    table.push('| '+[low+'–'+high,target+'% ±'+tolerance+'pp',r.wins+'/'+r.plays,percent(r.wins,r.plays),range(r.wins,r.plays),pass?'达标':Math.abs(observed-target)>10?'偏离 >10pp':'未达标'].join(' | ')+' |')
    distribution.push('| '+[low+'–'+high,r.wins,...r.stars.map(n=>n+'（'+percent(n,r.wins)+'）'),starsPass?'达标':'未达标'].join(' | ')+' |')
    return {low,high,pass,starsPass}
  })
  const plays=policies.reduce((n,p)=>n+sum(results,p).plays,0)
  const stalled=policies.reduce((n,p)=>n+sum(results,p).stalled,0)
  const seven=results.filter(r=>r.colors===7).length
  const six=results.filter(r=>r.tray===6).length
  const passed=byBand.every(r=>r.pass&&r.starsPass)&&overall.wins>0&&overall.stars[0]/overall.wins<=.15
    &&overall.stars[2]/overall.wins>=.4&&overall.stars[2]/overall.wins<=.65&&!stalled
  const diagnostics=bands.map(([low,high])=>{
    const subset=results.filter(r=>r.level>=low&&r.level<=high)
    return '| '+[low+'–'+high,...policies.map(p=>{const r=sum(subset,p);return percent(r.wins,r.plays)+'（'+range(r.wins,r.plays)+'）'})].join(' | ')+' |'
  })
  const overallStars='| 总体 | '+[overall.wins,...overall.stars.map(n=>n+'（'+percent(n,overall.wins)+'）'),overall.wins&&overall.stars[0]/overall.wins<=.15&&overall.stars[2]/overall.wins>=.4&&overall.stars[2]/overall.wins<=.65?'达标':'未达标'].join(' | ')+' |'
  atomic(doc('p3-a2-calibration.csv'),csv.join('\n')+'\n')
  const csvHash=crypto.createHash('sha256').update(csv.join('\n')+'\n').digest('hex')
  atomic(doc('P3-A2-DIFFICULTY.md'),[
    '# Gate 7A · P3-A2 难度校准','',
    '**'+(passed?'通过':'未通过')+'。** '+results.length+' 关，共 '+plays.toLocaleString('zh-CN')+' 局。运行完成且无崩溃，未到达胜负状态的局数为 '+stalled+'。','',
    '- 基线为 gate6-pass（'+baseline+'）。关卡、队列、经济和广告保持冻结。星级改用托盘峰值。',
    '- CSV SHA-256 为 `'+csvHash+'`。输入指纹为 `'+digest+'`。CSV 胜率与区间为 0–1 小数，星级列为通关场次。',
    '- 每关调用核心 start 生成确定性初始布局。各随机种子使用独立随机状态，从等价初始状态出发。同历史前缀的试验共享真实 send/tick 计算，出现不同选择时复制状态分支。',
    '- 每次选择后让核心逻辑结算至无搬运。禁用道具与辅助。冰、锁、包装和连体使用原规则。随机种子由关号和试验序号确定。',
    '- random 在合法列随机选。edge 优先有暴露同色的列。planner 在合法首排中取最小基准序号。greedy 优先当前可搬数量，其次比较额度。casual 每步以 22.5% 概率随机选合法列，其余依据可见连体、当前暴露数、托盘压力、额度和两排预告打分，不读取内部基准序号或隐藏队列。',
    '- Wilson 95% 区间根据各组二项结果计算。分段区间汇总该段模拟场次，供诊断使用。重复固定策略的场次不代表独立真人样本。',
    '- 7 色正式关 '+seven+' 关，使用 6 格的正式关 '+six+' 关。'+(six?'6 格已进入正式关卡。':'6 格规则未被正式关卡使用，按既定决策在 P3-B 引入正式 7 色关。'),
    '', '## 可见信息策略胜率','',
    '| 关卡 | 目标 | 胜局／总局 | 实测 | Wilson 95% | 判定 |','| --- | --- | ---: | ---: | --- | --- |',...table,
    '', '## 五种策略对照','',
    '| 关卡 | random | edge | planner | greedy | casual |','| --- | --- | --- | --- | --- | --- |',...diagnostics,
    '', '## 人类策略模型星级','',
    '星级以获胜场次为分母。目标为三星 40%–65%，一星 ≤15%。',
    '', '| 关卡 | 通关场次 | 一星 | 二星 | 三星 | 判定 |','| --- | ---: | ---: | ---: | ---: | --- |',...distribution,overallStars,
    '', '## 下一步','',
    passed?'本轮完成 Gate 7A 的自动化校准。P3-B 另按分批重构流程推进。':
      '保留该基线。仅在校准方案与判定得到确认后继续，P3-B 关卡重构尚未启动。偏离超过 10pp 的区间需在确定调整范围后重跑。',''
  ].join('\n'))
  console.log(JSON.stringify({plays,stalled,seven,six,csvHash,passed,byBand,overall}))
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
  for(const f of [__filename,path.join(root,'core.js'),path.join(root,'js','config.js'),path.join(root,'js','save.js')])fingerprint.update(fs.readFileSync(f))
  const digest=fingerprint.digest('hex')
  const checkpoint=flags.get('--checkpoint')||path.join(os.tmpdir(),'p3-calibration-'+digest.slice(0,16)+'.json')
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
  }
  if(first===1&&last===1020&&seeds===50&&count===5)output(completed,baseline,digest)
  else console.log(JSON.stringify({sample:true,levels:completed.length,plays:completed.length*count*seeds}))
}
if(!isMainThread){
  for(const level of workerData.group)parentPort.postMessage(audit(level,workerData.seeds,workerData.names))
}else if(require.main===module){
  main().catch(error=>{console.error(error);process.exitCode=1})
}else module.exports={audit,wilson,casualScores}
