const assert = require('node:assert/strict')
const fs = require('node:fs')
const {execFileSync} = require('node:child_process')
const {availableParallelism} = require('node:os')
const vm = require('node:vm')
const {Worker, isMainThread, parentPort, workerData} = require('node:worker_threads')
const {templates, start} = require('../core')
const {scoreRun} = require('../js/save')
const config = require('../js/config')

function measure(index, moves){
  const state = start(templates[index], index)
  const par = Math.ceil(state.plan.filter(robot => !robot.pair || robot.first).length * config.stars.parFactor)
  return {tray:state.trayLimit, stars:scoreRun({moves,par,boosterUsed:false},config.stars.threeStar)}
}

async function report(){
  const gitShow = path => execFileSync('git', ['show', 'gate4-pass:'+path], {encoding:'utf8'})
  const baselineConfig = {module:{exports:{}}}
  vm.runInNewContext(gitShow('js/config.js'), baselineConfig)
  const baseline = {module:{exports:{}}, require:() => baselineConfig.module.exports}
  vm.runInNewContext(gitShow('core.js'), baseline)
  const prior = baseline.module.exports
  assert.equal(JSON.stringify(templates), JSON.stringify(prior.templates))

  const csv = process.argv[2] || 'docs/gate5-campaign.csv'
  const rows = fs.readFileSync(csv, 'utf8').trim().split(/\r?\n/).slice(1).map(line => line.split(','))
  assert.equal(rows.length, 1020)
  const groups = Array.from({length:Math.min(10,availableParallelism())},()=>[])
  const difficulty = {}
  for(const [index, row] of rows.entries()){
    assert.equal(Number(row[0]), index+1)
    assert.equal(row[5], '有解', '第 '+(index+1)+' 关')
    if(index<60){
      const old = prior.start(prior.templates[index], index)
      const state = start(templates[index], index)
      assert.equal(JSON.stringify(state.columns), JSON.stringify(old.columns))
      assert.equal(JSON.stringify(state.board), JSON.stringify(old.board))
      assert.equal(state.trayLimit, 5)
    }
    groups[index%groups.length].push([index,Number(row[6])])
    difficulty[row[2]] = (difficulty[row[2]] || 0) + 1
  }
  for(const path of ['game.js','js/ads.js','dist/index.html','wx-minigame/js/core-game.js']){
    assert.doesNotMatch(fs.readFileSync(path, 'utf8'), /createInterstitialAd|createBannerAd|requestPayment/, path)
  }
  const batches = await Promise.all(groups.map(group => new Promise((resolve,reject)=>{
    const worker = new Worker(__filename,{workerData:group})
    worker.once('message',resolve)
    worker.once('error',reject)
    worker.once('exit',code=>{
      if(code!==0)reject(Error('测量进程退出，状态 '+code))
    })
  })))
  const stars = {1:0, 2:0, 3:0}
  const trays = {}
  for(const row of batches.flat()){
    stars[row.stars]++
    trays[row.tray] = (trays[row.tray] || 0) + 1
  }
  console.log(JSON.stringify({solved:rows.length,definitionMatches:templates.length,earlyBoardsAndQueues:60,trays,difficulty,proofStars:stars}))
}

if(isMainThread)report().catch(error=>{console.error(error);process.exitCode=1})
else parentPort.postMessage(workerData.map(([index,moves])=>measure(index,moves)))
