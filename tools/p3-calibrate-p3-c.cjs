const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const crypto=require('node:crypto')
const {execFileSync}=require('node:child_process')
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')
const {audit}=require('./p3-calibrate-a4.cjs')
const {atomic,wilson}=require('./p3-calibrate-a3.cjs')

const root=path.resolve(__dirname,'..')
const baseline='11b6a35b6ea09e7aca0282e3ad11429e9d369746'
const tray6=process.argv.includes('--tray6')||workerData?.tray6
const experimentBase='dc8910e'
const policies=['random','edge','planner','greedy','casual']
const cadences=Object.fromEntries(policies.map(policy=>[policy,3000]))
const bands=[[1,5,95,5],[6,20,95,5],[21,60,80,5],[62,200,80,6],
  [201,500,75,6],[501,800,72,6],[801,1020,70,6]]
const seeds=50
const sha=data=>crypto.createHash('sha256').update(data).digest('hex')
const pct=(n,d)=>d?(100*n/d).toFixed(2)+'%':'—'
const ci=(n,d)=>wilson(n,d).map(x=>pct(x,1)).join('–')
const sum=values=>values.reduce((n,x)=>n+x,0)
const files=['core.js','game.js','js/config.js','js/save.js','dist/index.html']
const tallyFields=['plays','wins','stalled','waitedTicks','waits','recoveredAfterWait','timeoutFull','timeoutNoProgress','coreLoss']
const doc=name=>path.join(root,'docs',name)
const baselineProofSha='5dbd1616c22f3e0ce6d0dba44f59a7c8cb67478b3c65c2d8f8b8bbab215e700e'

const proofFile=tray6?'p3-c-tray6-proof.csv':'p3-b-content-proof.csv'
const csvFile=tray6?'p3-c-tray6-calibration.csv':'p3-c-calibration.csv'
function verify(row){
  assert.deepEqual(row.rows.map(([p,r])=>[p,r.plays]),policies.map(p=>[p,seeds]))
  for(const [,r] of row.rows){
    assert.equal(sum(r.stars),r.wins)
    assert.equal(sum(r.peaks),r.wins)
    assert.equal(sum(r.allPeaks),r.plays)
    assert.equal(r.wins+r.timeoutFull+r.timeoutNoProgress+r.coreLoss+r.stalled,r.plays)
    assert.ok(r.recoveredAfterWait<=r.waits)
  }
}
function summarize(rows,policy){
  const out={plays:0,wins:0,stars:[0,0,0],peaks:new Map()}
  for(const row of rows){
    const r=row.rows[policies.indexOf(policy)][1]
    out.plays+=r.plays
    out.wins+=r.wins
    r.stars.forEach((n,i)=>out.stars[i]+=n)
    const peaks=out.peaks.get(row.tray)||Array(row.tray+1).fill(0)
    r.allPeaks.forEach((n,i)=>peaks[i]+=n)
    out.peaks.set(row.tray,peaks)
  }
  return out
}
function writeReports(rows,digest,distSha){
  const header=['level','policy','decisionMs','matchingFamilies','tray','parSeconds','plays','wins','winRate','wilson95Low','wilson95High',
    'star1','star2','star3','winPeakHistogram','allPeakHistogram',
    ...tallyFields.filter(field=>field!=='plays'&&field!=='wins')]
  const csv=[header.join(','),...rows.flatMap(l=>l.rows.map(([p,r])=>[
    l.level,p,3000,l.colors,l.tray,l.par.toFixed(2),r.plays,r.wins,(r.wins/r.plays).toFixed(6),
    ...wilson(r.wins,r.plays).map(x=>x.toFixed(6)),...r.stars,r.peaks.join('/'),r.allPeaks.join('/'),
    ...tallyFields.filter(field=>field!=='plays'&&field!=='wins').map(field=>r[field])
  ].join(',')))].join('\n')+'\n'
  const played=rows.flatMap(l=>l.rows.map(([,r])=>r))
  const coverage=(lo,hi,c,t,except)=>rows.filter(l=>l.level>=lo&&l.level<=hi&&l.level!==except&&l.colors===c&&l.tray===t).length
  const seven=coverage(62,300,7,6,201),eight=coverage(301,1020,8,tray6?6:7,501)
  assert.equal(seven,238)
  assert.equal(eight,719)
  for(const anchor of [61,201,501])assert.deepEqual([rows[anchor-1].colors,rows[anchor-1].tray],[10,7])
  assert.equal(sum(played.map(r=>r.plays)),255000)
  const stalled=sum(played.map(r=>r.stalled))
  const verdict=[]
  const table=(level,r)=>[level,r.wins+'/'+r.plays,pct(r.wins,r.plays),ci(r.wins,r.plays),r.stars.map(n=>pct(n,r.wins)).join('／')]
  const byRange=bands.flatMap(([lo,hi,target,tolerance])=>{
    const segment=rows.slice(lo-1,hi)
    return policies.map(p=>{
      const r=summarize(segment,p)
      const diff=100*r.wins/r.plays-target
      const pass=Math.abs(diff)<=tolerance+1e-9
      if(p==='casual')verdict.push({band:lo+'–'+hi,rate:pct(r.wins,r.plays),pass,diff,tolerance})
      return '| '+[...table(lo+'–'+hi,r).slice(0,1),p,...table(lo+'–'+hi,r).slice(1),target+'% ±'+tolerance,
        p==='casual'?(pass?'达标':'偏离'):'—'].join(' | ')+' |'
    })
  })
  const anchors=[61,201,501].flatMap(level=>policies.map(p=>{
    const r=summarize([rows[level-1]],p)
    return '| '+[level,p,...table(level,r).slice(1)].join(' | ')+' |'
  }))
  const overall=policies.map(p=>{
    const r=summarize(rows,p)
    return '| '+[p,...table('',r).slice(1),
      [...r.peaks].sort(([a],[b])=>a-b).map(([cap,h])=>cap+' 格 '+h.join('/')).join('，')].join(' | ')+' |'
  })
  const csvSha=sha(csv)
  if(tray6){
    const early=content=>content.trimEnd().split('\n').slice(0,1001)
    assert.deepEqual(early(csv),early(fs.readFileSync(doc('p3-c-calibration.csv'),'utf8').replaceAll('\r\n','\n')),
      '第 1–200 关逐策略结果变化')
  }
  atomic(doc(csvFile),csv)
  const proofSha=tray6?sha(fs.readFileSync(doc(proofFile))):baselineProofSha
  const backtick=String.fromCharCode(96), code=x=>backtick+x+backtick
  const lines=[
    tray6?'# P3-C 托盘 6 格单变量实验':'# P3-C 内容自动化收口','',
    '全量完成 255,000 局，1,020 关 × 5 策略 × 50 固定种子。未结算 '+stalled+' 局。'+
    '主线 casual '+verdict.filter(r=>r.pass).length+'/7 区间符合容差。'+(verdict.every(r=>r.pass)&&!stalled?'自动化难度达标。':'自动化难度目标未全部达到。'),'',
    'Gate 7A 维持「跳过／风险接受（未验证）」。第 61 关仍冻结，未修复，未新增真人测试。201／501 两个锚点保留 10 色／7 格，正常计入对应区间。','',
    '- 基线提交 '+code(tray6?experimentBase:baseline)+'，本次 dist SHA-256 '+code(distSha)+'。',
    '- [逐关 CSV]('+csvFile+') 共 5,100 条策略结果，SHA-256 '+code(csvSha)+'。运行输入指纹 '+code(digest)+'。',
    '- 正式内容 238 关为 7 色／6 格，719 关为 8 色／'+(tray6?6:7)+' 格。其余 63 关为冻结范围。详见 [Phase 2 内容和视觉证明](P3-B-CONTENT.md)。',
    '- [逐关解法与四段证明]('+proofFile+') 覆盖 1,020 关，单关最多 164 次，第 61–1,020 关单段最多 33 次。证明表 SHA-256 '+code(proofSha)+'。','',
    ...(tray6?['第 301–1,020 关（501 除外）仅覆盖正式托盘为 6 格。可解性例外为 0。第 1–200 关逐关逐策略结果与 dc8910e 一致。','']:[]),
    ...(tray6?verdict.slice(4).map(r=>'- '+r.band+'：'+(r.pass?'达标':r.diff>r.tolerance+6?'tray6 不足，停止加码':r.diff<-(r.tolerance+6)?'低于下限超过 6 个百分点，符合局部回退条件':'偏离目标带，交回评审')+'。'):[]),
    '','## 运行口径','',
    '均为普通正式关卡，1× 逻辑搬运，3.0 秒决策间隔。115 ms tick 保留至下一次决策的余数，保留在途搬运和四段门禁。无合法选取时按 30 tick 窗口继续推进，存在在途或进展就继续等待；无进展且无法操作时按托盘满或无进展结算。各策略沿用既有决策。casual 使用可见信息与 22.5% 随机选择，planner 可用基准顺序。','',
    '区间主线以 casual 点估计判定，沿用早期 ±5 和其余 ±6 个百分点容差。Wilson 95% CI 按模拟胜负数计算。第 61 关仅在锚点和全局汇总展示，排除于七区间判定。锚点与分区胜率均按各策略列示。','',
    '## 分区间胜率','',
    '| 关卡 | 策略 | 胜／总局 | 胜率 | Wilson 95% CI | 1／2／3★ | 目标容差 | 主线判定 |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |',...byRange,'',
    '## 锚点','',
    '| 关卡 | 策略 | 胜／总局 | 胜率 | Wilson 95% CI | 1／2／3★ |',
    '| ---: | --- | ---: | ---: | ---: | ---: |',...anchors,'',
    ...(tray6?['## 390×780 托盘截图','',
      '[301](screenshots/p3-c-tray6/301.png) · [500](screenshots/p3-c-tray6/500.png) · [501 锚点](screenshots/p3-c-tray6/501.png) · [801](screenshots/p3-c-tray6/801.png) · [1,020](screenshots/p3-c-tray6/1020.png)','']:[]),
    '## 星级和托盘峰值','',
    '星级为 Phase 1b 的时间制。1／2／3★仅按胜局计，bot 结果仅供诊断。真人星级验收沿用 [归档锚点](P3-STAR-TIME.md)，9 局中 7 胜，1★ 0%，2★ 57.1%，3★ 42.9%。峰值直方图按容量及槽位 0 至上限列出，逐关表同时提供胜局和全局峰值。','',
    '| 策略 | 胜／总局 | 胜率 | Wilson 95% CI | 1／2／3★ | 全局峰值直方图 |',
    '| --- | ---: | ---: | ---: | ---: | --- |',...overall,''
  ]
  const report=doc(tray6?'P3-C-TRAY6.md':'P3-C-CONTENT.md')
  const appendix=fs.existsSync(report)?fs.readFileSync(report,'utf8').split('## 构建、回归与桌面帧时间')[1]:undefined
  if(appendix)lines.push('## 构建、回归与桌面帧时间'+appendix.trimEnd(),'')
  atomic(report,lines.join('\n'))
  console.log(JSON.stringify({plays:255000,stalled,csvSha,verdict,seven,eight}))
}
async function main(){
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim()
  if(tray6){
    git('merge-base','--is-ancestor',experimentBase,'HEAD')
    git('diff','--exit-code',experimentBase,'--','game.js','js/config.js','js/save.js')
    assert.ok(fs.existsSync(doc(proofFile)),'缺少 tray6 可解性证明')
  }else{
    assert.equal(git('rev-parse','HEAD'),baseline)
    git('diff','--exit-code',baseline,'--',...files)
  }
  const distSha=sha(fs.readFileSync(path.join(root,'dist/index.html')))
  const fingerprint=crypto.createHash('sha256')
  for(const f of [...files,'tools/p3-calibrate-a3.cjs','tools/p3-calibrate-a4.cjs','tools/p3-calibrate-p3-c.cjs']){
    fingerprint.update(fs.readFileSync(path.join(root,f)))
  }
  const digest=fingerprint.update(String(!!tray6)).digest('hex')
  const checkpoint=path.join(os.tmpdir(),'p3-c-'+digest.slice(0,20)+'.json')
  const rows=new Map()
  if(fs.existsSync(checkpoint)){
    const saved=JSON.parse(fs.readFileSync(checkpoint,'utf8'))
    assert.equal(saved.digest,digest)
    for(const row of saved.rows){verify(row);rows.set(row.level,row)}
  }
  const todo=Array.from({length:1020},(_,i)=>i+1).filter(level=>!rows.has(level))
  const jobs=Math.min(todo.length,Math.min(8,Math.max(1,os.availableParallelism()-1)))
  const persist=()=>atomic(checkpoint,JSON.stringify({digest,rows:[...rows.values()]}))
  console.log(JSON.stringify({checkpoint,resumed:rows.size,workers:jobs,policies,seeds,cadenceMs:3000}))
  await Promise.all(Array.from({length:jobs},(_,i)=>new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{workerData:{levels:todo.filter((_,j)=>j%jobs===i),tray6:!!tray6}})
    worker.on('message',row=>{
      verify(row)
      assert.ok(!rows.has(row.level))
      rows.set(row.level,row)
      if(rows.size%10===0||rows.size===1020){
        persist()
        if(rows.size%40===0||rows.size===1020)console.log(JSON.stringify({levels:rows.size,plays:rows.size*250}))
      }
    })
    worker.once('error',reject)
    worker.once('exit',code=>code?reject(Error('校准 worker 退出 '+code)):resolve())
  })))
  const ordered=[...rows.values()].sort((a,b)=>a.level-b.level)
  assert.equal(ordered.length,1020)
  ordered.forEach((row,i)=>assert.equal(row.level,i+1))
  writeReports(ordered,digest,distSha)
}
if(isMainThread)main().catch(error=>{console.error(error);process.exitCode=1})
else for(const level of workerData.levels)parentPort.postMessage(audit(level,seeds,policies,true,cadences,undefined,true))
