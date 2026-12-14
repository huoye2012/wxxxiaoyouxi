const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const createAdService=require('./js/ads')
const makeTracker=require('./js/analytics')
const {ads:config}=require('./js/config')
const {openSave,scoreRun,scoreTimeRun,clearRecord,bonusAmount}=require('./js/save')
const {start,templates,rescue,send,tick,partner}=require('./core')
const {earlyCampaign}=require('./js/config')

function fixture(outcome, fallback='free', configured=true) {
  let time=new Date(2026,11,5,12).getTime(),creates=0,reward=0
  const storage=new Map(),events=[],messages=[]
  const api={
    reportAnalytics:(name,data)=>events.push([name,data]),
    getStorageSync:key=>storage.get(key),
    setStorageSync:(key,value)=>storage.set(key,structuredClone(value)),
    createRewardedVideoAd(){
      creates++
      return {
        onClose(fn){this.close=fn},offClose(){this.close=null},
        onError(fn){this.error=fn},offError(){this.error=null},
        load(){return outcome==='load'?Promise.reject(Error('load')):Promise.resolve()},
        show(){
          if(outcome==='timeout')return new Promise(()=>{})
          if(outcome==='load')return Promise.reject(Error('load'))
          if(outcome==='no-fill')return Promise.reject({errCode:1004})
          if(outcome==='display-error')setTimeout(()=>this.error?.(Error('display')),0)
          else queueMicrotask(()=>this.close?.({isEnded:outcome==='complete'}))
          return Promise.resolve()
        }
      }
    }
  }
  const settings={adUnitIds:{default:configured?'test-id':''},noAdFallbackMode:fallback}
  const service=createAdService({api,settings,config:{...config,timeoutMs:15},now:()=>time,
    track:makeTracker(api),notify:message=>messages.push(message)})
  return {service,events,messages,advance:ms=>{time+=ms},creates:()=>creates,reward:()=>reward,
    show:(slot='hint',clears=3,canProrate=false)=>service.show(slot,{clears,canProrate,surface:'qa_offer',variant:'A',apply:ratio=>{reward+=ratio}})}
}

;(async()=>{
  const colors=level=>new Set(level.layers.flat(2).filter(Boolean)).size
  const opening=start(templates[0],0)
  assert.equal(opening.board.length,10)
  assert.ok(opening.board.every(row=>row.length===10))
  assert.equal(colors(templates[0]),4)
  assert.ok(opening.total<=80)
  for(const [i,level] of templates.slice(0,earlyCampaign.last).entries()){
    const limit=earlyCampaign.colorBands.find(([last])=>i+1<=last)[1]
    assert.ok(colors(level)<=limit,'第 '+(i+1)+' 关匹配颜色超预算')
    const state=start(level,i)
    if(i+1<earlyCampaign.pair)assert.ok(!state.plan.some(r=>r.pair))
    if(i+1<earlyCampaign.ice)assert.equal(state.ice.size,0)
    if(i+1<earlyCampaign.lock)assert.equal(state.key,undefined)
    if(i+1<earlyCampaign.wrap)assert.equal(state.covered,0)
    if(i+1===earlyCampaign.pair)assert.ok(state.plan.some(r=>r.pair))
    if(i+1===earlyCampaign.ice)assert.equal(state.ice.size,earlyCampaign.firstIceCount)
    if(i+1===earlyCampaign.lock){
      assert.equal(state.ice.size,0)
      assert.ok(state.key)
      assert.equal(state.plan.filter(r=>r.locked).length,1)
    }
    if(i+1===earlyCampaign.wrap){
      assert.equal(state.ice.size,0)
      assert.equal(state.key,undefined)
      assert.ok(!state.plan.some(r=>r.locked))
      assert.equal(state.covered,Math.floor(level.width*level.height*earlyCampaign.firstWrapRatio))
    }
  }
  for(const name of ['game.js','js/ads.js','dist/index.html','wx-minigame/game.js','wx-minigame/js/core-game.js']){
    const source=fs.readFileSync(path.join(__dirname,name),'utf8')
    assert.doesNotMatch(source,/\b(?:createInterstitialAd|createBannerAd)\b/,name)
    if(source.includes('function askReward')){
      const references=[...source.matchAll(/\baskReward\b/g)]
      assert.equal(references.length,2,name+' 只能有声明和集中点击回调两个引用')
      assert.match(source,/function rewardClick\([^)]*\)\s*\{\s*return \(\) => askReward\([^\n]+\)\s*\}/,name)
      assert.match(source,/function askReward\([^)]*\)\s*\{\s*if\(!handlingPlayerClick\)return/,name)
      assert.match(source,/handlingPlayerClick=true\s*try \{target\.fn\(x,y\)\} finally \{handlingPlayerClick=false\}/,name)
    }
  }
  for(const [randomValue,expected] of [[.1,'A'],[.9,'B']]){
    const meta={},events=[]
    let commits=0
    const prepare=random=>makeTracker.createAdFunnel({meta,random,commit:()=>commits++,track:(event,data)=>events.push([event,data])})
    const first=prepare(()=>randomValue)
    assert.equal(first.variant,expected)
    const second=prepare(()=>{throw Error('assignment must survive reload')})
    assert.equal(second.variant,expected)
    assert.equal(commits,1)
    const scope={}
    const context=second.context('hint','level_hint','video')
    for(let i=0;i<20;i++)second.once(scope,'ad_eligible',context)
    assert.deepEqual(events,[['ad_eligible',{slot:'hint',surface:'level_hint',variant:expected,mode:'video'}]])
  }
  const legacy=new Map([
    ['pixel-cleanup-campaign-v2',{'0':{name:'熊猫',gems:1,moves:19},'40':{name:'铃铛',gems:3,moves:90},custom:{gems:2,moves:8}}],
    ['pixel-cleanup-gem-bank',{spent:5,invites:20,adBonus:7,replayXp:4,globalSpeed:4,unlocked:{'55':true}}],
    ['pz.ftue.v1',{done:true,albumSeen:true}]
  ])
  const untouched=structuredClone(legacy)
  const api={getStorageSync:key=>structuredClone(legacy.get(key)),setStorageSync:(key,value)=>legacy.set(key,structuredClone(value))}
  const open=()=>openSave({api,rewardFor:index=>Math.floor(index/20)+1})
  const save=open()
  assert.equal(save.data.wallet.gems,28)
  assert.equal(save.data.wallet.replayXp,4)
  assert.equal(save.data.wallet.globalSpeed,4)
  assert.equal(save.data.wallet.unlocked[55],true)
  assert.equal(save.data.meta.ftue.done,true)
  assert.equal(save.data.meta.totalClears,2)
  assert.equal(save.data.records[0].stars,0)
  assert.equal(save.data.records[0].bestMoves,19)
  assert.equal(save.data.records[0].firstClearAt,null)
  for(const [key,value] of untouched)assert.deepEqual(legacy.get(key),value)
  save.data.wallet.gems--
  save.data.wallet.spent++
  save.commit()
  assert.equal(open().data.wallet.gems,27)
  assert.equal(bonusAmount(1,.5),0)
  assert.equal(bonusAmount(3,.5),1)
  assert.equal(bonusAmount(1,1),1)
  assert.equal(scoreRun({moves:9,par:10,boosterUsed:true},.9),2)
  assert.equal(scoreTimeRun({},100,100),3)
  assert.equal(scoreTimeRun({hintUsed:true},100,100),2)
  assert.equal(scoreTimeRun({boosterUsed:true},100,100),2)
  assert.equal(scoreTimeRun({},140,100),2)
  assert.equal(scoreTimeRun({},140.01,100),1)
  assert.equal(scoreTimeRun({mode:'easy'},50,100),1)
  assert.equal(scoreTimeRun({mode:'challenge'},50,100),3)
  assert.deepEqual(clearRecord({stars:3,bestMoves:15,bestTime:40,clears:2,firstClearAt:7},{name:'熊猫',gems:1,stars:1,moves:22,seconds:30,at:8}),
    {name:'熊猫',gems:1,stars:3,bestMoves:15,bestTime:30,clears:3,firstClearAt:7})
  const recovery=structuredClone(untouched)
  let fail=true,errors=0
  const retryApi={getStorageSync:key=>structuredClone(recovery.get(key)),setStorageSync:(key,value)=>{
    if(fail&&key==='pz.save.v3')throw Error('simulated write failure')
    recovery.set(key,structuredClone(value))
  }}
  const retry=()=>openSave({api:retryApi,rewardFor:index=>Math.floor(index/20)+1,onFailure:()=>errors++})
  const fallbackSave=retry()
  assert.equal(errors,1)
  fallbackSave.data.records[0].stars=2
  fallbackSave.commit()
  fail=false
  assert.equal(retry().data.records[0].stars,2)
  assert.equal(retry().data.wallet.gems,28)
  console.log('通过：旧档只迁一次、保留旧档、余额/解锁/全局倍速、旧星级为零、半额向下取整与最佳成绩')
  for(const [outcome,expected] of [['complete',1],['close',0],['display-error',0],['load',1],['no-fill',1],['timeout',1]]){
    const f=fixture(outcome)
    assert.equal(await f.show(),!!expected,outcome)
    assert.equal(f.reward(),expected,outcome)
    assert.equal(f.events.some(([event])=>event==='ad_complete'),outcome==='complete',outcome)
    assert.ok(f.events.every(([,data])=>data.slot==='hint'&&data.surface==='qa_offer'&&data.variant==='A'),outcome)
  }
  const empty=fixture('complete','free',false)
  assert.equal(empty.service.label('powerup'),'限免领取')
  assert.equal(await empty.show(),true)
  assert.equal(empty.creates(),0)
  const half=fixture('no-fill','half')
  assert.equal(await half.show('double',3,true),true)
  assert.equal(half.reward(),.5)
  const limited=fixture('complete')
  assert.equal(await limited.show('revive',2),false)
  assert.equal(limited.creates(),0)
  assert.equal(limited.service.takeFreeHint(),true)
  assert.equal(limited.service.takeFreeHint(),false)
  const burst=await Promise.all(Array.from({length:20},()=>limited.show()))
  assert.equal(burst.filter(Boolean).length,1)
  assert.equal(await limited.show(),false)
  for(let i=0;i<2;i++){limited.advance(config.minGapMs);assert.equal(await limited.show(),true)}
  limited.advance(config.minGapMs)
  assert.equal(await limited.show(),false)
  assert.equal(limited.creates(),1)
  for(let i=3;i<config.dailyCap;i++){limited.advance(config.windowMs);assert.equal(await limited.show(),true)}
  limited.advance(config.windowMs)
  assert.equal(await limited.show(),false)
  limited.advance(86400000)
  assert.equal(await limited.show(),true)
  assert.equal(limited.service.takeFreeHint(),true)
  for(const mode of ['clear','shuffle']){
    const s=start(templates[0],0)
    const source=s.columns.findIndex(c=>c.length)
    assert.equal(send(s,source),true)
    const remaining=s.remaining
    s.status='lose'
    assert.equal(rescue(s,mode),true)
    assert.equal(s.tray.length,0)
    assert.equal(s.remaining,remaining)
    for(let attempt=0;s.status==='play'&&attempt<s.plan.length;attempt++){
      const next=s.plan.find(r=>r.n&&s.columns.some(col=>col.includes(r)))
      if(!next)break
      const i=s.columns.findIndex(col=>col[0]===next)
      assert.ok(i>=0&&(!next.pair||partner(s,i)>=0))
      assert.equal(send(s,i),true)
      while(s.status==='play'&&s.tray.length&&tick(s,true)){}
      tick(s,true)
    }
    assert.equal(s.status,'win',mode)
  }
  console.log('通过：完整、中断、加载失败、无填充、超时、未配置限免、半额、首三关门禁、20 次连点、跨日、频控、单例、事件、清托盘与洗牌')
})().catch(error=>{console.error(error);process.exitCode=1})
