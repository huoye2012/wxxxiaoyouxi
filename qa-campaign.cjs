const fs=require('node:fs')
const path=require('node:path')
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')
const {availableParallelism}=require('node:os')
const {execFileSync}=require('node:child_process')
const game=require('./core')

function copyInitial(s) {
  const plan=s.plan.map(robot=>({...robot}))
  const lookup=new Map(s.plan.map((robot,i)=>[robot,plan[i]]))
  return {...s,plan,board:s.board.map(row=>row.slice()),opened:new Set(s.opened),ice:new Set(s.ice),
    tray:[],columns:s.columns.map(col=>col.map(robot=>lookup.get(robot)))}
}
function choices(s) {
  return s.columns.flatMap((col,i)=>{
    const r=col[0],mate=game.partner(s,i)
    if(!r||r.locked||s.tray.length>=s.trayLimit||r.pair&&(!r.first||mate<0||s.tray.length>s.trayLimit-2))return []
    return [{i,r,mate:mate<0?null:s.columns[mate][0]}]
  })
}
function accessible(s) {
  const colors=new Map()
  const edges=game.exposed(s.board,null,[],s.opened)
  if(s.covered)edges.push(...game.exposed(s.board,null,[],s.opened,true))
  for(const {c} of edges)colors.set(c,(colors.get(c)||0)+1)
  return colors
}
function play(initial,policy,seed) {
  const s=copyInitial(initial)
  let moves=0,pivot=null
  const random=()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed/4294967296
  }
  while(s.status==='play'&&moves<initial.plan.length+5) {
    const options=choices(s)
    if(!options.length) {game.tick(s,true);break}
    const target=s.plan.find(r=>r.n&&s.columns.some(col=>col.includes(r)))
    let selection
    if(policy==='proof'){
      selection=options.find(o=>o.r===target)
      if(!pivot&&options.length>1) {
        const colors=accessible(s)
        const tempting=options.find(o=>o!==selection&&!colors.get(o.r.c))
        const detour=options.find(o=>o!==selection&&(o.r.detour!==undefined||o.r.openingLane!==undefined))
        if(tempting&&colors.get(selection?.r.c))pivot={move:moves+1,correct:selection.i+1,blocked:tempting.i+1,type:'目标未露出'}
        else if(detour&&target?.ordinal===s.junction)pivot={move:moves+1,correct:selection.i+1,blocked:detour.i+1,type:'队列岔路'}
      }
    } else if(policy==='random') selection=options[Math.floor(random()*options.length)]
    else {
      const colors=accessible(s)
      const value=r=>{
        const visible=colors.get(r.c)||0
        return visible===0?-28:Math.min(1,visible/r.n)*15+Math.min(15,visible)*.3
      }
      const score=option=>value(option.r)+(option.mate?value(option.mate)-7:0)
      let best=-Infinity
      for(const option of options){
        const ranked=score(option)+(policy==='planner'&&option.r===target?18:0)+random()*5
        if(ranked>best){best=ranked;selection=option}
      }
    }
    if(!selection||!game.send(s,selection.i))break
    moves++
    if(policy==='random'&&s.tray.length<s.trayLimit&&random()<.37)continue
    while(s.status==='play'&&s.tray.length&&game.tick(s,true)){}
    game.tick(s,true)
  }
  return {won:s.status==='win',pivot,moves}
}
function audit(index,difficultyOnly=false) {
  const level=game.templates[index]
  const initial=game.start(level,index)
  const proof=play(initial,'proof',1)
  const results={}
  for(const policy of difficultyOnly?['random']:['random','edge','planner']){
    results[policy]=[31,97].filter(seed=>play(initial,policy,seed+index*527).won).length
  }
  return {level:index+1,name:level.name,stars:level.stars,tiles:initial.total,covered:initial.covered,
    solved:proof.won,pivot:proof.pivot,moves:proof.moves,...results,
    estimate:difficultyOnly?results.random/2:(results.random+results.edge+results.planner)/6}
}
if(!isMainThread){
  const rows=workerData.group.map(index=>audit(index,workerData.difficultyOnly))
  parentPort.postMessage(rows)
} else {
  const destination=process.argv[2]
  if(!destination)throw Error('Usage: node qa-campaign.cjs output.csv [first] [last] or [--retest-unmarked]')
  execFileSync(process.execPath,[path.join(__dirname,'qa-flows.cjs')],{stdio:'inherit'})
  const replacing=process.argv[3]==='--replace-range'
  const difficultyOnly=process.argv[3]==='--difficulty-audit'
  const previous=process.argv[3]==='--retest-unmarked'||replacing
    ?fs.readFileSync(destination,'utf8').trim().split(/\r?\n/).slice(1).map(row=>row.split(','))
    :[]
  const first=Number(process.argv[replacing||difficultyOnly?4:3]||1),last=Number(process.argv[replacing||difficultyOnly?5:4]||game.templates.length)
  const selection=previous.length&&!replacing?previous.filter(r=>!r[7]||r[5]!=='有解').map(r=>Number(r[0])-1)
    :Array.from({length:last-first+1},(_,i)=>first+i-1)
  const groups=Array.from({length:Math.min(10,availableParallelism(),selection.length)},()=>[])
  selection.forEach((level,i)=>groups[i%groups.length].push(level))
  Promise.all(groups.map(group=>new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{workerData:{group,difficultyOnly}})
    worker.once('message',resolve)
    worker.once('error',reject)
  }))).then(parts=>{
    const audits=parts.flat()
    const table=new Map(previous.map(row=>[Number(row[0]),row]))
    for(const r of audits)table.set(r.level,[r.level,r.name,r.stars,r.tiles,r.covered,r.solved?'有解':'失败',r.moves,r.pivot?.move,r.pivot?.correct,r.pivot?.blocked,r.pivot?.type,r.random,r.edge,r.planner,Math.round(r.estimate*100)+'%'])
    const rows=[...table.values()].sort((a,b)=>a[0]-b[0])
    const csv=['关卡,名称,星级,像素总数,包装块,基准解,基准选取次数,关键步,建议列,备选列,关键点类型,随机胜场_共2场,看边缘胜场_共2场,规划胜场_共2场,机器人估算通过率',
      ...rows.map(row=>row.join(','))]
    const output=path.resolve(destination),temp=output+'.tmp'
    fs.writeFileSync(temp,'\ufeff'+csv.join('\r\n')+'\r\n')
    fs.renameSync(temp,output)
    console.log(JSON.stringify({levels:rows.length,retested:audits.length,
      randomFailureRate:Math.round(1000*(1-rows.reduce((n,r)=>n+Number(r[11]),0)/(rows.length*2)))/10,
      proofFailures:rows.filter(r=>r[5]!=='有解').map(r=>r[0]),
      measuredPivots:rows.filter(r=>r[7]).length,randomPerfect:rows.filter(r=>Number(r[11])===2).length,
      estimates:Object.fromEntries([1,2,3,4,5].map(star=>{
        const group=rows.filter(r=>Number(r[2])===star)
        return [star,group.length?Math.round(100*group.reduce((n,r)=>n+parseFloat(r[14])/100,0)/group.length):null]
      }))}))
    if(rows.some(r=>r[5]!=='有解'||!r[7]))process.exitCode=1
  }).catch(error=>{console.error(error);process.exitCode=1})
}
