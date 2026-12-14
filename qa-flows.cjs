const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const {starParSeconds}=require('./js/save')
const {templates,start,tick,send,partner,wrapping,exposed}=require('./core')

const entry = process.argv.includes('--wechat') ? './wx-minigame/js/core-game.js' : './game.js'

function mount(fresh=false, suppliedStorage, launchQuery) {
  const labels=new Set(), storage=suppliedStorage||new Map(fresh?[]:[['pz.ftue.v1',{done:true}],['pixel-cleanup-gem-bank',{spent:0,unlocked:{},invites:200,globalSpeed:4}]])
  const events=[]
  const ctx=new Proxy({measureText:text=>({width:String(text).length*9}),fillText:text=>labels.add(String(text))},
    {get:(target,key)=>target[key]||(()=>{})})
  let frame,touch,shares=0,ads=0,completed=true,time=100,lastShare,videoShare
  const wx={
    createGameClubButton:()=>({
      show:()=>events.push({event:'club_show'}),
      hide:()=>events.push({event:'club_hide'}),
      destroy:()=>events.push({event:'club_destroy'})
    }),
    getLaunchOptionsSync:()=>({query:launchQuery}),
    reportAnalytics:(event,details)=>events.push({event,...details}),
    getSystemInfoSync:()=>({windowWidth:390,windowHeight:780,pixelRatio:1}),
    createCanvas:()=>({getContext:()=>ctx,toTempFilePathSync(){
      assert.equal(this.width,750);assert.equal(this.height,600);return 'wxfile://work-card.png'
    }}),
    getStorageSync:key=>storage.get(key),
    setStorageSync:(key,value)=>storage.set(key,value),
    onTouchEnd:fn=>{touch=fn},
    shareAppMessage:data=>{assert.match(data.title,/图画消消大战/);shares++;lastShare=data},
    createRewardedVideoAd:()=>{
      let close
      return {
        onClose:fn=>{close=fn},offClose(){},onError(){},offError(){},
        show(){ads++;queueMicrotask(()=>close({isEnded:completed}));return Promise.resolve()}
      }
    }
  }
  const recorderEvents=new Map()
  wx.getGameRecorder=()=>({
    isFrameSupported:()=>true,
    start:()=>{},
    on:(event,listener)=>recorderEvents.set(event,listener),
    off:event=>recorderEvents.delete(event),
    stop:()=>recorderEvents.get('stop')({duration:28000})
  })
  wx.operateGameRecorderVideo=options=>{videoShare=options}
  const source=fs.readFileSync(require.resolve(entry),'utf8')
  const hook='globalThis.test={startRecording,shareRecording,openFriendChallenge,weekKey,weekProgress,sharePayload,chooseRun,resumeSegment,trayMayAdvance,buyNextChapter,buyOrEquip,launch,templates,state:()=>state,view:()=>view,clock:()=>gameClock,flying:()=>flying.length,hints:()=>rewards.hints,hinted:()=>hinted.length,balance,levelUnlockCost,tool:()=>toolPrompt,reward:()=>rewardPrompt,seedClears:()=>{for(const i of [0,1,2])records[i]??={name:templates[i].name,gems:1,bestMoves:40}},checkpoint:()=>checkpoint=capture(state),save:()=>Save.data, tryAutoReward:()=>askReward({slot:"hint"},"未授权尝试",()=>{})};'
  class SimDate extends Date {static now(){return time}}
  const env={window:{GAME:{wxConfig:{adUnitIds:{default:'automated-test'}}},document:{getElementById:()=>wx.createCanvas()}},wx,require,Date:SimDate,setTimeout,clearTimeout,requestAnimationFrame:fn=>{frame=fn},setInterval:()=>1,clearInterval(){}}
  env.GameGlobal={window:env.window,requestAnimationFrame:env.requestAnimationFrame}
  vm.runInNewContext(source.replace(/\}\)\(\);?\s*$/,hook+'\n})();'),env,{filename:'game.js'})
  const step=()=>frame(time+=40)
  const settle=()=>{
    for(let i=0;i<2500;i++){
      const s=env.test.state()
      if(!s.pending&&!env.test.flying())return
      step()
    }
    throw Error('搬运动画未结束')
  }
  return {test:env.test,labels,step,settle,advance:ms=>{time+=ms},elapsed:()=>time,storage,events,tap:(x,y)=>{step();touch({changedTouches:[{clientX:x,clientY:y}]});step()},
    tapCurrent:(x,y)=>touch({changedTouches:[{clientX:x,clientY:y}]}),
    tapWithoutTime:(x,y)=>{frame(time);touch({changedTouches:[{clientX:x,clientY:y}]});frame(time)},
    setCompleted:v=>{completed=v},ads:()=>ads,shares:()=>shares,lastShare:()=>lastShare,videoShare:()=>videoShare}
}
function mainMove(s,choose) {
  const options=s.columns.flatMap((col,i)=>{
    const r=col[0]
    return r&&!r.locked&&s.tray.length<s.trayLimit&&(!r.pair||r.first&&partner(s,i)>=0&&s.tray.length<=s.trayLimit-2)?[i]:[]
  })
  return choose(options)
}
function tapColumn(test,column) {
  test.tap(29+column*(350/test.test.state().limit),581)
}
function win(test) {
  for(let i=0;i<500&&test.test.state().status==='play';i++){
    const s=test.test.state(),target=s.plan.find(r=>r.n&&s.columns.some(col=>col.includes(r)))
    if(!target){test.settle();test.step();continue}
    const col=mainMove(s,items=>items.find(index=>s.columns[index][0]===target))
    assert.ok(Number.isInteger(col),'首关仍有可行走法')
    tapColumn(test,col)
    for(let f=0;f<1600&&s.status==='play'&&s.tray.length;f++)test.step()
    test.step()
  }
  assert.equal(test.test.state().status,'win')
  test.settle();test.step()
  const state=test.test.state()
  if(state.mode!=='friend'&&state.level.landmark&&state.level.stage===19){
    assert.ok([...test.labels].some(text=>text.endsWith(' · 章节完成')))
    test.tap(195,711)
    assert.equal(state.chapterRevealDismissed,true)
  }
  assert.ok(test.labels.has('清扫完成！')||test.labels.has('擦亮了！《熊猫》完成')||test.labels.has('挑战完成'))
}
function lose(test) {
  let seed=973
  for(let attempt=0;attempt<30;attempt++){
    const index=[12,16,20,41,58,87][attempt%6]
    test.test.launch(templates[index],index)
    for(let move=0;move<120&&test.test.state().status==='play';move++){
      const s=test.test.state()
      const col=mainMove(s,items=>{
        const blocked=items.filter(i=>!exposed(s.board,s.columns[i][0].c,[],s.opened))
        const candidates=blocked.length?blocked:items
        return candidates[(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%candidates.length]
      })
      if(Number.isInteger(col))tapColumn(test,col)
      if(s.tray.length>=s.trayLimit||!Number.isInteger(col)||seed%4===0)test.settle()
      test.step()
    }
    if(test.test.state().status==='lose'){
      test.settle();test.step()
      assert.ok([...test.labels].some(label=>label.startsWith('差一点！还差')||label==='托盘堵住了'))
      return
    }
  }
  throw Error('故意乱选也未触发失败')
}
function stackedGift() {
  const s=start(templates[40],40)
  assert.equal(s.covered,templates[40].width*templates[40].height)
  assert.ok(start(templates[41],41).covered<s.covered*1.15)
  let transportedImageBeforeUnwrapping=false
  while(s.status==='play'&&s.covered){
    const target=s.plan.find(r=>r.n)
    assert.ok(send(s,s.columns.findIndex(col=>col[0]===target)))
    while(s.status==='play'&&s.tray.length){
      const jobs=tick(s,true)
      assert.ok(jobs)
      if(s.covered&&jobs.some&&jobs.some(job=>!wrapping(job.c)))transportedImageBeforeUnwrapping=true
    }
    tick(s,true)
  }
  assert.ok(transportedImageBeforeUnwrapping,'包装未清完前可搬走局部主图像素')
}
function tutorialRun(run) {
  const test=mount(true)
  const startTime=test.elapsed()
  test.step()
  assert.ok(test.labels.has('开始教学'))
  assert.ok(!test.labels.has('画册')&&!test.labels.has('好友排行榜'))
  test.tap(80,207)
  const s=test.test.state()
  assert.equal(s.total,48)
  assert.equal(s.board.length,10)
  assert.ok(s.board.every(row=>row.length===10))
  assert.equal(new Set(s.board.flat().filter(Boolean)).size,3)
  const order=s.tutorial.order.slice()
  assert.equal(order.length,6)
  const pause=()=>{for(let i=0;i<7+run;i++)test.step()}
  const drain=()=>{for(let i=0;i<600&&s.status==='play'&&(s.tray.length||test.test.flying());i++)test.step()}
  const old=JSON.stringify([s.board,s.columns,s.tray,s.moves])
  tapColumn(test,order[1])
  assert.equal(JSON.stringify([s.board,s.columns,s.tray,s.moves]),old)
  pause();tapColumn(test,order[0]);drain()
  assert.equal(s.remaining,40)
  pause();tapColumn(test,order[1])
  for(let i=0;i<12&&s.remaining===40;i++)test.step()
  assert.ok(s.remaining<40,'第一个绿色独立触发搬运')
  assert.equal(s.tray.length,1)
  assert.ok(s.tray[0].n<8)
  drain()
  pause();tapColumn(test,order[2]);tapColumn(test,order[3]);drain()
  assert.equal(s.remaining,16)
  pause();tapColumn(test,order[4]);tapColumn(test,order[5]);drain()
  test.step()
  assert.equal(s.status,'win')
  assert.equal(s.moves,6)
  assert.equal(test.test.balance(),0)
  test.settle();test.step()
  assert.ok(test.storage.get('pz.save.v3').meta.ftue.done)
  const restart=mount(true,test.storage)
  restart.step()
  assert.ok(restart.labels.has('开始清扫'))
  assert.ok(!restart.labels.has('开始教学'))
  test.tap(195,400)
  win(test)
  assert.equal(test.test.balance(),3)
  assert.ok(test.labels.has('擦亮了！《熊猫》完成')||test.labels.has('挑战完成'))
  assert.ok(![...test.labels].some(label=>label.startsWith('翻倍领取')))
  assert.equal(test.ads(),0)
  return (test.elapsed()-startTime)/1000
}
const durations=Array.from({length:10},(_,i)=>tutorialRun(i)).sort((a,b)=>a-b)
const median=(durations[4]+durations[5])/2
console.log(JSON.stringify({ftueSamples:durations,medianSeconds:median,targetSeconds:60,targetMet:median<=60,clock:'模拟帧时钟',entry}))
if(process.argv.includes('--enforce-ftue-time')&&median>60)process.exitCode=1
{
  const fast=mount(true)
  fast.tap(80,207)
  const s=fast.test.state()
  const tap=i=>fast.tapWithoutTime(29+s.tutorial.order[i]*(350/s.limit),581)
  for(let i=0;i<5;i++)tap(i)
  assert.equal(s.tray.length,5)
  tap(5)
  assert.equal(s.moves,5)
  assert.equal(s.status,'play')
  assert.ok(fast.labels.has('等蚂蚁搬完再点'))
  for(let i=0;i<100&&s.tray.length===5;i++)fast.step()
  assert.ok(s.tray.length<5)
  tap(5)
  assert.equal(s.moves,6)
  for(let i=0;i<600&&s.status==='play';i++)fast.step()
  assert.equal(s.status,'win')
}
for(const clears of [1,3,10]){
  const legacyRecords=Object.fromEntries(Array.from({length:clears},(_,i)=>[i,{moves:20,gems:1}]))
  const legacy=mount(true,new Map([['pixel-cleanup-campaign-v2',legacyRecords]]))
  legacy.step()
  assert.ok(legacy.labels.has('开始清扫'),'旧档跳过教学')
  assert.equal(legacy.labels.has('画册'),clears>=3)
  assert.equal(legacy.labels.has('好友排行榜'),clears>=10)
}
;(async()=>{
  const clubFlow=mount()
  for(let i=0;i<10;i++)clubFlow.test.save().records[i]={gems:3}
  for(let visit=0;visit<2;visit++){
    clubFlow.tap(300,295)
    assert.equal(clubFlow.test.view(),'circle')
    clubFlow.tap(339,51)
    assert.equal(clubFlow.test.view(),'home')
  }
  assert.deepEqual(clubFlow.events.filter(({event})=>event.startsWith('club_')).map(({event})=>event),
    ['club_show','club_hide','club_destroy','club_show','club_hide','club_destroy'])
  console.log('通过：游戏圈返回首页即隐藏并销毁原生按钮，重复进入只创建一个')

  const weekly=mount()
  const weekSave=weekly.test.save()
  weekSave.meta.week={key:weekly.test.weekKey(),levels:[0,3]}
  weekSave.records[0]={firstClearAt:100}
  weekSave.records[1]={firstClearAt:100}
  weekSave.records[2]={firstClearAt:null}
  weekSave.records[4]={firstClearAt:100-7*86400000}
  assert.equal(weekly.test.weekProgress().weekScore,3)
  console.log('通过：周榜补计本周有时间凭据的正式首通，与已有周记录去重')

  const freshChallenge=mount(true,undefined,{c:'1019'})
  assert.equal(freshChallenge.test.state().index,-1)
  assert.ok(freshChallenge.test.state().tutorial)
  assert.equal(freshChallenge.events.some(e=>e.event==='challenge_open'),false)
  const lesson=freshChallenge.test.state()
  for(const column of lesson.tutorial.order){
    tapColumn(freshChallenge,column)
    for(let i=0;i<600&&lesson.status==='play'&&(lesson.tray.length||freshChallenge.test.flying());i++)freshChallenge.step()
  }
  freshChallenge.settle();freshChallenge.step()
  assert.equal(lesson.status,'win')
  assert.equal(lesson.moves,6)
  assert.ok(freshChallenge.labels.has('挑战')&&freshChallenge.labels.has('第 1020 关'))
  freshChallenge.tap(195,400)
  assert.equal(freshChallenge.test.state().index,1019)
  assert.equal(freshChallenge.test.state().mode,'friend')
  assert.equal(freshChallenge.test.save().meta.segment,undefined)
  assert.equal(freshChallenge.test.balance(),0)
  assert.equal(Object.keys(freshChallenge.test.save().records).length,0)

  const social=mount()
  assert.equal(social.test.openFriendChallenge('1020'),false)
  assert.equal(social.test.openFriendChallenge('1e2'),false)
  assert.equal(social.test.openFriendChallenge('0'),true)
  const beforeChallenge=JSON.stringify(social.test.save())
  win(social)
  assert.ok(social.labels.has('挑战完成'))
  assert.equal(JSON.stringify(social.test.save()),beforeChallenge)
  assert.equal(social.test.sharePayload(social.test.state()).query,'c=0')
  social.tap(292,404)
  assert.equal(social.shares(),1)
  assert.equal(social.lastShare().imageUrl,'wxfile://work-card.png')
  assert.equal(social.events.filter(e=>e.event==='challenge_complete').length,1)
  assert.equal(social.test.weekKey(Date.UTC(2026,11,6,15,59)), '2026-11-30')
  assert.equal(social.test.weekKey(Date.UTC(2026,11,6,16,0)), '2026-12-07')
  assert.ok(social.test.openFriendChallenge('1019'))
  assert.equal(social.test.state().index,1019)
  assert.equal(social.test.save().meta.segment,undefined)
  const recording=mount()
  recording.test.seedClears()
  recording.test.launch(templates[0],0)
  recording.test.startRecording(recording.test.state())
  recording.test.state().status='win'
  recording.step()
  recording.test.shareRecording(recording.test.state())
  assert.equal(JSON.stringify(recording.videoShare().timeRange),'[[13000,28000]]')
  assert.equal(recording.videoShare().query,'c=0')
  recording.videoShare().fail({errMsg:'cancel'})
  assert.equal(recording.shares(),0)
  recording.videoShare().fail({errMsg:'device unsupported'})
  recording.step()
  assert.equal(recording.shares(),0)
  assert.ok(recording.labels.has('录屏分享失败，请点「分享作品」'))
  recording.tap(195,505)
  assert.equal(recording.shares(),1)
  console.log('通过：挑战入参、通关存档隔离、分享路由、周一零点换周')

  const adaptive=mount()
  for(let i=0;i<2;i++){
    adaptive.test.launch(templates[4],4)
    adaptive.test.state().status='lose'
    adaptive.step()
  }
  adaptive.test.chooseRun(4)
  assert.equal(adaptive.test.tool().mode,'easy')
  adaptive.test.launch(templates[4],4,'easy')
  assert.equal(adaptive.test.state().trayLimit,6)
  adaptive.test.state().status='win'
  adaptive.step()
  assert.equal(adaptive.test.save().records[4].stars,1)
  for(let i=5;i<=7;i++){
    adaptive.test.launch(templates[i],i)
    adaptive.test.state().status='win'
    adaptive.step()
  }
  adaptive.test.chooseRun(8)
  assert.equal(adaptive.test.tool().mode,'challenge')
  const challenge=adaptive.test.tool().alternate
  assert.equal(new Set(challenge.layers.flat(2).filter(Boolean)).size,new Set(templates[8].layers.flat(2).filter(Boolean)).size+1)
  adaptive.test.launch(challenge,8,'challenge')
  win(adaptive)
  assert.equal(adaptive.test.save().records[8].gems,4)

  adaptive.test.launch(templates[60],60)
  const segment=adaptive.test.state()
  segment.remaining=Math.floor(segment.total*.75)
  assert.equal(adaptive.test.trayMayAdvance(segment),true)
  assert.equal(segment.segment,1)
  const snapshot=adaptive.test.save().meta.segment.snapshot
  const snapshotPixel=snapshot.board[0][0]
  segment.board[0][0]='X'
  assert.equal(snapshot.board[0][0],snapshotPixel)
  const reloaded=mount(false,new Map(JSON.parse(JSON.stringify([...adaptive.storage]))))
  reloaded.test.resumeSegment(60)
  const restored=reloaded.test.state()
  assert.equal(restored.segment,1)
  assert.equal(restored.remaining,snapshot.remaining)
  assert.equal(restored.board[0][0],snapshotPixel)
  assert.ok(restored.columns.flat().every(robot=>restored.plan.includes(robot)))

  const late=mount()
  late.test.launch(templates[1019],1019)
  late.step()
  const lateState=late.test.state()
  lateState.moves=lateState.segmentMoves[0]
  lateState.pending=[]
  late.tapCurrent(65,585)
  assert.equal(lateState.moves,lateState.segmentMoves[0])
  assert.equal(lateState.segment||0,0)
  lateState.pending=null
  assert.equal(late.test.trayMayAdvance(lateState),true)
  assert.equal(lateState.segment,1)
  late.test.resumeSegment(1019)
  assert.equal(late.test.state().segment,1)
  assert.equal(late.test.state().moves,lateState.segmentMoves[0])

  const legacy=require('./core').legacyLevel(1019)
  const oldState=start(legacy,1019)
  delete oldState.segmentMoves
  late.test.save().meta.segment.snapshot=require('./js/save').encodeSegment(oldState)
  late.test.resumeSegment(1019)
  assert.equal(late.test.state().board[0].length,legacy.width)
  assert.equal(late.test.state().under[0].length,legacy.width)
  assert.equal(late.test.state().segmentMoves,undefined)

  late.test.launch(templates[500],500)
  const old501=start(require('./core').legacyLevel(500),500)
  old501.segment=1
  old501.moves=old501.segmentMoves[0]
  late.test.save().meta.segment.snapshot=require('./js/save').encodeSegment(old501)
  late.test.resumeSegment(500)
  assert.equal(late.test.state().under[0].length,old501.board[0].length)
  assert.deepEqual(Array.from(late.test.state().segmentMoves),old501.segmentMoves)
  assert.equal(late.test.state().segment,1)

  late.test.launch(templates[495],495)
  const shortened=late.test.state()
  assert.ok(shortened.segmentMoves[0]<=45)
  shortened.moves=shortened.segmentMoves[0]
  assert.equal(late.test.trayMayAdvance(shortened),true)
  assert.equal(shortened.segment,1)
  const previousMid=require('./core').legacyLevel(495)
  const oldMid=start(previousMid,495)
  delete oldMid.segmentMoves
  late.test.save().meta.segment.snapshot=require('./js/save').encodeSegment(oldMid)
  late.test.resumeSegment(495)
  assert.equal(late.test.state().under[0].length,previousMid.width)
  assert.equal(late.test.state().segmentMoves,undefined)

  const finalLevel=mount(true)
  finalLevel.test.launch(templates[1019],1019)
  win(finalLevel)
  assert.equal(finalLevel.test.state().moves,64)
  assert.equal(finalLevel.test.state().segment,3)

  const initialBalance=adaptive.test.balance()
  adaptive.test.buyNextChapter(20)
  adaptive.test.buyNextChapter(20)
  assert.equal(adaptive.test.balance(),initialBalance-10)
  assert.equal(adaptive.test.save().wallet.unlocked[20],true)
  const cosmetic=require('./js/config').campaign.cosmetics[0]
  adaptive.test.buyOrEquip(cosmetic)
  adaptive.test.buyOrEquip(cosmetic)
  assert.equal(adaptive.test.balance(),initialBalance-10-cosmetic.cost)
  assert.equal(adaptive.test.save().meta.cosmetics.owned[cosmetic.id],true)
  console.log('通过：DDA 触发、星级上限、挑战奖励、分段存读档、章节解锁与商店')

  for(const [status,surface,x,y] of [['win','win_settlement',195,469],['lose','failure_shuffle',96,525]]){
    const screen=mount()
    screen.test.seedClears()
    screen.test.launch(templates[3],3)
    screen.test.state().status=status
    const count=name=>screen.events.filter(e=>e.surface===surface&&e.event===name).length
    for(let i=0;i<12;i++)screen.step()
    assert.equal(count('ad_eligible'),1,surface)
    assert.equal(count('ad_offer_click'),0,surface)
    screen.tap(x,y)
    assert.equal(count('ad_offer_click'),1,surface)
    assert.equal(count('ad_click'),0,surface)
    screen.tap(109,405)
    screen.tap(x,y)
    assert.equal(count('ad_offer_click'),1,surface)
  }
  for(let i=0;i<4;i++){
    const controls=mount()
    controls.test.launch(templates[i],i)
    controls.step()
    assert.equal([...controls.labels].some(label=>label.includes('增加槽位')),i>=3)
    assert.equal([...controls.labels].some(label=>label.includes('⏩')),i>=3)
  }
  const scored=mount()
  for(const [ratio,expected,best] of [[1.5,1,1],[1.2,2,2],[.8,3,3],[1.5,1,3]]){
    scored.test.launch(templates[0],0)
    const run=scored.test.state()
    run.startedAt-=starParSeconds(run.plan)*1000*ratio
    run.status='win'
    scored.step()
    assert.equal(scored.test.state().earnedStars,expected)
    assert.equal(scored.test.save().records[0].stars,best)
  }
  assert.equal(scored.test.save().records[0].clears,4)
  assert.equal(scored.test.save().wallet.gems,203)
  for(const mode of ['clear','rewind','shuffle']){
    const session=mount()
    session.test.seedClears()
    session.test.launch(templates[0],0)
    const s=session.test.state()
    if(mode==='rewind')session.test.checkpoint()
    else {
      assert.ok(send(s,s.columns.findIndex(c=>c[0]===s.plan[0])))
    }
    s.status='lose'
    if(mode==='rewind')s.tools[0]=0
    session.step()
    session.tap(mode==='rewind'?96:mode==='clear'?96:194,525)
    assert.equal(session.test.reward()?.slot,'revive',mode)
    session.tap(267,405)
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(session.test.state().status,'play',mode)
    if(mode==='rewind')assert.equal(session.test.state().tools[0],0)
    win(session)
  }
  const declines=mount()
  declines.test.seedClears()
  declines.test.launch(templates[0],0)
  declines.test.state().status='lose'
  for(let i=0;i<3;i++){
    declines.tap(96,525)
    assert.equal(declines.test.reward()?.slot,'revive')
    declines.tap(109,405)
  }
  declines.tap(96,525)
  assert.equal(declines.test.reward(),null)
  declines.tap(96,420)
  assert.equal(declines.test.state().status,'play','免费重试仍可用')
  console.log('通过：一至三星结算、最佳成绩与首通余额、三种救援后通关、三次拒绝及免费重试')
  const test=mount()
  test.step()
  assert.ok(test.labels.has('图画消消大战'))
  test.tap(80,207)
  assert.equal(test.test.view(),'play')
  assert.equal(test.test.state().remaining,64)
  assert.deepEqual([1,5,6,20,21,41,1020].map(level=>test.test.levelUnlockCost(level-1)),[5,5,5,5,10,15,255])
  win(test)
  lose(test)
  assert.equal(test.test.state().tools[2],1)
  const failedBalance=test.test.balance()
  test.tap(94,478);assert.equal(test.test.tool()?.index,1)
  test.tap(195,458)
  test.tap(293,478);assert.equal(test.test.tool()?.index,3)
  test.tap(195,458)
  test.tap(195,478)
  assert.equal(test.test.tool()?.index,2)
  test.tap(195,405)
  assert.equal(test.test.balance(),failedBalance-10)
  assert.equal(test.test.state().tools[2],0)
  for(let i=0;i<110;i++)test.step()
  test.test.state().status='lose'
  test.settle()
  test.tap(195,478)
  assert.ok(test.labels.has('当前数量已经使用完毕'))
  assert.equal(test.test.balance(),failedBalance-10)
  test.test.launch(templates[0],0)
  test.test.seedClears()
  test.test.tryAutoReward()
  assert.equal(test.test.reward(),null,'非玩家输入不能打开激励确认')
  test.tap(42,105)
  assert.equal(test.test.hints(),1,'daily free hint')
  for(let i=0;i<12;i++)test.step()
  test.tap(42,105)
  for(let i=0;i<12;i++)test.step()
  const hintEvents=()=>test.events.filter(e=>e.surface==='level_hint')
  const countEvent=name=>hintEvents().filter(e=>e.event===name).length
  assert.equal(countEvent('ad_eligible'),1)
  assert.equal(countEvent('ad_offer_click'),1)
  assert.equal(countEvent('ad_prompt'),1)
  assert.equal(countEvent('ad_click'),0)
  test.tap(109,405)
  assert.equal(countEvent('ad_decline'),1)
  assert.equal(test.ads(),0)
  test.setCompleted(false)
  test.tap(42,105);test.tap(267,405)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(test.ads(),1);assert.equal(test.test.hints(),1)
  test.advance(30000)
  test.setCompleted(true)
  test.tap(42,105);test.tap(267,405)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(test.ads(),2);assert.equal(test.test.hints(),2);assert.ok(test.test.hinted())
  assert.equal(countEvent('ad_click'),2)
  assert.equal(countEvent('ad_eligible'),1)
  assert.equal(countEvent('ad_offer_click'),1)
  assert.equal(countEvent('ad_prompt'),3)
  assert.equal(countEvent('ad_complete'),1)
  assert.ok(hintEvents().every(e=>e.slot==='hint'&&e.variant===test.test.save().meta.adVariant&&e.mode==='video'))
  const reopened=mount(true,test.storage)
  assert.equal(reopened.test.save().meta.adVariant,test.test.save().meta.adVariant)
  test.test.launch(templates[3],3)
  const before=test.test.balance()
  assert.equal(test.shares(),0,'道具弹窗不再含分享入口')
  test.tap(58,714);test.tap(195,405)
  assert.equal(test.test.balance(),before-20);assert.equal(test.test.state().limit,5)
  test.test.launch(templates[40],40);test.step()
  assert.ok(test.labels.has('包装剩余 ')&&test.labels.has('奖励 ')&&test.labels.has('3'))
  stackedGift()
  console.log('通过：开局、通关、堵槽失败、广告中断/看完、分享、宝石扣费、礼物覆盖层')
})().catch(error=>{console.error(error);process.exitCode=1})

