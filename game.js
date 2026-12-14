(function(){
const native=typeof wx!=='undefined' && typeof wx.createCanvas==='function'
const browserCanvas=()=>window.document.getElementById('game')
const api=native?wx:Object.assign({},window.wx,{
  getSystemInfoSync:window.wx?.getSystemInfoSync||(()=>({windowWidth:innerWidth,windowHeight:innerHeight,pixelRatio:devicePixelRatio})),
  previewReward:window.wx?.previewReward??true,
  getStorageSync:window.wx?.getStorageSync||((key)=>{try{return JSON.parse(window.localStorage.getItem(key))}catch(_){return null}}),
  setStorageSync:window.wx?.setStorageSync||((key,value)=>{try{window.localStorage.setItem(key,JSON.stringify(value))}catch(_){}}),
  showToast:window.wx?.showToast||(()=>{}),
  onTouchEnd:fn=>browserCanvas().addEventListener('pointerup',e=>fn({changedTouches:[e]}))
})
const Campaign = require('./core')
const CONFIG = require('./js/config')
const makeTracker = require('./js/analytics')
const createAdService = require('./js/ads')
const Progress = require('./js/save')
const createFrameAudit = require('./js/frame-audit')
const {palette,templates,chapterNames,exposed,start,tick,send,power,partner,difficultyCurve,wrapping,pigment} = Campaign
const canvas = window.document.getElementById('game')
let ctx=canvas.getContext('2d')
const screen = api.getSystemInfoSync(), W = 390, H = 780
const pixelRatio=Math.min(screen.pixelRatio||1,screen.benchmarkLevel>0&&screen.benchmarkLevel<=12?1.5:2)
canvas.width = screen.windowWidth * pixelRatio
canvas.height = screen.windowHeight * pixelRatio
const scale = Math.min(canvas.width/W,canvas.height/H)
const ox = (canvas.width-W*scale)/2, oy = (canvas.height-H*scale)/2
const capsule = api.getMenuButtonBoundingClientRect?.()
const top = Math.max(36,capsule ? Math.ceil((capsule.bottom*pixelRatio-oy)/scale)+8 : 36)
let state, view='home', buttons=[], picking=false, sound=true, speed=1, last=0, resultSaved=false, flying=[]
let debris=[]
let debrisSeed=Date.now()>>>0||1
const debrisLimit=160
const debrisLife=800
const trackEvent=makeTracker(api,!!window.GAME?.analyticsDebug)
const Save=Progress.openSave({api,rewardFor:i=>templates[i]?chapterGems(i):undefined,onFailure:()=>trackEvent('save_migrate_fail')})
const {records,wallet:bank,meta}=Save.data
const adFunnel=makeTracker.createAdFunnel({meta,commit:Save.commit,track:trackEvent})
let handlingPlayerClick=false
let firstWinStarted
let focusedUnlock,homeNotice,toolPrompt,keyAnimation
let friends,rankPermissionBlocked=false,rankStatus='',weeklyRank=false,shownWeek='',nextWeekCheck=0
const globalSpeedPrices={2:100,4:200}
function globalSpeed(){return bank.globalSpeed===4?4:bank.globalSpeed===2?2:1}
function setLevelSpeed(multiplier){
  const rate=speed/multiplier
  for(const ant of flying){
    ant.time=gameClock-(gameClock-ant.time)*rate
    ant.duration*=rate;ant.pickup*=rate;ant.turnTime*=rate;ant.velocity/=rate
  }
  speed=multiplier
}
function buyGlobalSpeed(multiplier){
  const cost=globalSpeedPrices[multiplier]
  if(globalSpeed()>=multiplier){homeMessage('这个倍速已经解锁');return}
  if(balance()<cost){homeMessage('钻石不足，需要 '+cost+' 枚');return}
  bank.spent+=cost
  bank.gems-=cost
  bank.globalSpeed=multiplier
  Save.commit()
  homeMessage('已解锁全局 '+multiplier+' 倍速')
}
function highestClear(){
  return Math.max(0,...Object.keys(records).filter(key=>/^\d+$/.test(key)).map(key=>Number(key)+1))
}
function weekKey(at=Date.now()){
  const day=new Date(at+8*3600000)
  day.setUTCDate(day.getUTCDate()-((day.getUTCDay()+6)%7))
  return day.toISOString().slice(0,10)
}
function weekProgress(){
  const key=weekKey()
  const levels=new Set(meta.week?.key===key?meta.week.levels:[])
  for(const [index,record] of Object.entries(records)){
    if(!/^\d+$/.test(index)||!templates[Number(index)])continue
    const first=record?.firstClearAt
    if(Number.isFinite(first)&&first>0&&weekKey(first)===key)levels.add(Number(index))
  }
  return {weekKey:key,weekScore:levels.size}
}
function recordWeek(index){
  const key=weekKey()
  if(meta.week?.key!==key)meta.week={key,levels:[]}
  if(!meta.week.levels.includes(index))meta.week.levels.push(index)
  friends?.postMessage({type:'week-progress',...weekProgress()})
}
const friendScope='scope.WxFriendInteraction'
function openFriendSettings(){
  api.openSetting({
    success:({authSetting}={})=>{
      if(view!=='rank')return
      if(authSetting?.[friendScope]===true)openFriends(weeklyRank)
      else rankStatus=authSetting?.[friendScope]===false?'好友信息权限尚未开启':'微信设置未显示好友信息权限'
    },
    fail:()=>{if(view==='rank')rankStatus='无法打开设置，请点右上角「···」→ 设置'}
  })
}
function openFriends(weekly=false){
  rankPermissionBlocked=false
  weeklyRank=weekly
  view='rank'
  rankStatus='请在微信小游戏中查看好友榜'
  if(!api.getOpenDataContext)return
  rankStatus='正在载入微信好友榜'
  const show=()=>{
    if(view!=='rank')return
    try {
      friends=api.getOpenDataContext()
      friends.canvas.width=700
      friends.canvas.height=1056
      shownWeek=weekKey()
      friends.postMessage(weeklyRank?{type:'week-open',...weekProgress()}:{type:'open',stage:highestClear()})
    } catch (_) {friends=null;rankStatus='好友榜暂不可用，请稍后重试'}
  }
  if(api.requirePrivacyAuthorize)api.requirePrivacyAuthorize({
    success:show,
    fail:error=>{
      if(view!=='rank')return
      friends=null
      rankPermissionBlocked=true
      rankStatus='微信隐私授权未完成'+(Number.isInteger(error?.errCode)?'（'+error.errCode+'）':'')
      console.warn('[friend-rank] privacy',error?.errCode,error?.errMsg)
    }
  })
  else show()
}
function chapterGems(index){return index<CONFIG.campaign.economy.earlyThrough?CONFIG.campaign.economy.earlyGems:templates[index].chapter+1}
function levelUnlockCost(index){return (templates[index].chapter+1)*CONFIG.campaign.economy.skipFactor}
function balance(){return bank.gems}
function available(i){return i===0||!!records[i]||!!records[i-1]||!!bank.unlocked[i]}
function spend(amount){if(balance()<amount)return false;bank.spent+=amount;bank.gems-=amount;Save.commit();return true}
function homeMessage(text){homeNotice={text,until:Date.now()+3200}}
function sharePayload(s) {
  if(!s||s.status!=='win'||s.index<0)return {title:'一起来玩图画消消大战'}
  const timing=s.elapsedSeconds+' 秒'
  const title=meta.shareVariant==='B'?'图画消消大战｜这幅画我擦了 '+timing+'，来挑战《'+s.level.name+'》！':'图画消消大战｜我擦亮了《'+s.level.name+'》，用了 '+timing+'，你能更快吗？'
  const payload={title,query:'c='+s.index,imageUrl:window.GAME?.wxConfig?.shareImageUrl||'images/share-cover.png'}
  try{
    if(s.shareCard)return {...payload,imageUrl:s.shareCard}
    const card=api.createCanvas?.()||api.createOffscreenCanvas?.({type:'2d',width:750,height:600})
    if(!card)return payload
    card.width=750;card.height=600
    const pen=card.getContext('2d')
    pen.fillStyle='#fff0d3';pen.fillRect(0,0,750,600)
    pen.fillStyle='#50331e';pen.font='bold 30px sans-serif';pen.fillText('图画消消大战',30,48)
    pen.textAlign='right';pen.fillText('第 '+(s.index+1)+' 关',720,48)
    const art=(s.level.art??s.level.layers.at(-1)),size=Math.floor(Math.min(610/art[0].length,382/art.length))
    const x=(750-art[0].length*size)/2,y=70+(382-art.length*size)/2
    art.forEach((row,j)=>row.forEach((color,i)=>{
      if(color){pen.fillStyle=palette[color][1];pen.fillRect(x+i*size,y+j*size,size,size)}
    }))
    pen.fillStyle='#50331e';pen.textAlign='center';pen.font='bold 42px sans-serif';pen.fillText(s.level.name,375,507,690)
    pen.font='bold 30px sans-serif';pen.fillText(timing+'  '+ '★'.repeat(s.earnedStars||0),375,561)
    s.shareCard=card.toTempFilePathSync?.({destWidth:750,destHeight:600})
    if(s.shareCard)payload.imageUrl=s.shareCard
  }catch(_){}
  return payload
}
function shareGame() {
  if(!api.shareAppMessage){message('请在微信小游戏中分享');return}
  if(!meta.shareVariant){meta.shareVariant=Math.random()<.5?'A':'B';Save.commit()}
  trackEvent('share_click',{view,variant:meta.shareVariant,level:state?.index+1||0})
  api.shareAppMessage(sharePayload(state))
}
window.__wxSharePayload=()=>sharePayload(view==='play'?state:null)
let recording, stopInProgress=false
function startRecording(s){
  if(recording||stopInProgress||!api.getGameRecorder||!api.operateGameRecorderVideo)return
  try{
    const recorder=api.getGameRecorder()
    if(!recorder.isFrameSupported())return
    const reset=()=>{
      recorder.off('stop',stopped)
      recording=null;stopInProgress=false
    }
    const stopped=({duration}={})=>{
      if(state===s&&duration>=2000)s.recordedDuration=duration
      reset()
    }
    recording={recorder,s,reset}
    recorder.on('stop',stopped)
    recorder.start({fps:24,duration:7200,hookBgm:false})
  }catch(_){recording?.reset()}
}
function finishRecording(keep){
  if(!recording||stopInProgress)return
  const {recorder,reset}=recording
  stopInProgress=true
  try{
    if(keep)Promise.resolve(recorder.stop()).catch(reset)
    else Promise.resolve(recorder.abort()).then(reset,reset)
  }catch(_){reset()}
}
function shareRecording(s){
  if(!s.recordedDuration||!api.operateGameRecorderVideo){shareGame();return}
  const {title,query}=sharePayload(s), end=s.recordedDuration
  trackEvent('share_click',{view,level:s.index+1,format:'recording'})
  const fallback=()=>{
    if(state!==s||view!=='play'||s.status!=='win')return
    s.recordedDuration=0
    message('录屏分享失败，请点「分享作品」')
  }
  try{
    api.operateGameRecorderVideo({title,query,timeRange:[[Math.max(0,end-15000),end]],
      fail:error=>{if(!/cancel/i.test(error?.errMsg||''))fallback()}})
  }catch(_){fallback()}
}
let pendingFriendChallenge
function openFriendChallenge(value){
  if(typeof value!=='string'||!/^(0|[1-9]\d{0,3})$/.test(value)||!templates[Number(value)])return false
  const index=Number(value)
  if(tutorialNeeded()){
    pendingFriendChallenge=index
    if(view!=='play'||!state?.tutorial)launch(tutorialLevel,-1)
    message('好友挑战第 '+(index+1)+' 关 · 先完成教学')
    trackEvent('challenge_tutorial_start',{level:index+1})
  }else enterFriendChallenge(index)
  return true
}
function enterFriendChallenge(index){
  pendingFriendChallenge=undefined
  launch(templates[index],index,'friend')
  message('好友向你发起挑战：第 '+(index+1)+' 关')
  trackEvent('challenge_open',{level:index+1,source:'share'})
}
let chapterPage=0, levelPage=0, rewardPrompt, pendingReward=false, checkpoint, rewards, hinted=[]
const ads=createAdService({api,settings:window.GAME?.wxConfig||{noAdFallbackMode:'free'},config:CONFIG.ads,track:trackEvent,notify:message,now:()=>Date.now()})
const clearCount=()=>Object.keys(records).filter(key=>/^\d+$/.test(key)).length
const ftue=CONFIG.ftue
const ftueSave=meta.ftue
const tutorialLevel={
  name:'蚂蚁搬运课',difficulty:'教学',stars:1,tutorial:ftue,
  layers:[Array.from({length:ftue.size},(_,y)=>Array.from({length:ftue.size},(_,x)=>
    x>=ftue.padding&&x<ftue.size-ftue.padding?ftue.colorRows[y-ftue.padding]||null:null))]
}
const tutorialNeeded=()=>!ftueSave.done&&clearCount()===0
function startFeatured(level,index){
  if(tutorialNeeded())launch(tutorialLevel,-1)
  else if(pendingFriendChallenge!==undefined)enterFriendChallenge(pendingFriendChallenge)
  else chooseRun(index)
}
function openAlbum(){
  view='album'
  ftueSave.albumSeen=true
  Save.commit()
}
function drawAlbum(){
  button('返回',309,top,63,32,()=>{view='home'})
  label('画册',22,top+28,26)
  const offset=chapterPage*20
  label(chapterNames[chapterPage],195,top+73,18,'#50331e','center')
  button('‹',20,top+58,42,30,()=>{chapterPage=Math.max(0,chapterPage-1);levelPage=0})
  button('›',328,top+58,42,30,()=>{chapterPage=Math.min(chapterNames.length-1,chapterPage+1);levelPage=0})
  templates.slice(offset,offset+20).forEach((level,i)=>{
    const x=20+(i%4)*89,y=top+101+Math.floor(i/4)*99
    rect(x,y,82,91,'#efdebf',10)
    if(records[offset+i])picture(level.art??level.layers.at(-1),x+8,y+6,66,61)
    else rect(x+14,y+12,54,48,'#d3c1a5',8)
    label('第'+(offset+i+1)+'关',x+41,y+76,12,'#50331e','center')
  })
}

const adsUnlocked=()=>clearCount()>=CONFIG.ads.rewardedStartAfter
let audio, musicTimer, beat=0
let notice, previousFrame, gameClock=0, effect
const curves=new WeakMap()
let club
function closeGameClub(){
  if(!club)return
  const button=club
  club=null
  try{button.hide()}catch(_){}
  try{button.destroy()}catch(_){}
}
const names = ['增加槽位','随手拿','机关枪','飞碟']
const toolGemCosts = CONFIG.campaign.economy.tools
const glyphs = ['＋','◇','≋','◎']
function rect(x,y,w,h,color,r=12) {
  ctx.fillStyle=color
  ctx.beginPath()
  ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r)
  ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); ctx.fill()
}
const pixelFont=api.loadFont?.('fonts/pixel-hud.otf') || 'PixelCleanupHUD'
const titleFont=api.loadFont?.('fonts/pixel-title.otf') || 'PixelCleanupTitle'
function label(str,x,y,size=14,color='#262145',align='left',weight='bold') {
  ctx.textBaseline='middle';ctx.fillStyle=color
  const text=String(str)
  const normal=weight+' '+size+'px sans-serif'
  const pixel=size+'px "'+pixelFont+'", sans-serif'
  const pattern=/第\s*\d+\s*关|\d+/g
  const parts=[]
  let cursor=0
  for(const match of text.matchAll(pattern)) {
    if(match.index>cursor)parts.push([text.slice(cursor,match.index),normal])
    parts.push([match[0],pixel])
    cursor=match.index+match[0].length
  }
  if(!parts.length) {
    ctx.textAlign=align;ctx.font=normal;ctx.fillText(text,x,y)
    return
  }
  if(cursor<text.length)parts.push([text.slice(cursor),normal])
  const widths=parts.map(([t,font])=>{ctx.font=font;return ctx.measureText(t).width})
  const total=widths.reduce((a,b)=>a+b,0)
  let left=x-(align==='center'?total/2:align==='right'?total:0)
  ctx.textAlign='left'
  parts.forEach(([t,font],i)=>{
    ctx.font=font
    if(font===pixel){
      ctx.strokeStyle=color;ctx.lineWidth=Math.max(.45,size*.042);ctx.lineJoin='miter'
      ctx.strokeText(t,left,y)
    }
    ctx.fillText(t,left,y);left+=widths[i]
  })
}
function artTitle(text,x,y,size=22,muted=false) {
  ctx.font=size+'px "'+titleFont+'", sans-serif'
  ctx.textAlign='left';ctx.textBaseline='middle'
  ctx.fillStyle=muted?'#74695b':'#50331e';ctx.fillText(text,x,y)
}
function button(str,x,y,w,h,fn,color='#fff',ink='#282149') {
  rect(x,y+3,w,h,'#b18b61'); rect(x,y,w,h,color)
  label(str,x+w/2,y+h/2,13,ink,'center'); buttons.push({x,y,w,h,fn})
}
function voxel(c,x,y,d,lit=false,muted=false) {
  c=pigment(c)
  ctx.globalAlpha=lit?1:.92
  const size=Math.max(1,d-.55), bevel=Math.min(1.25,size*.12)
  const gray={K:'#777380',R:'#a09ca8',O:'#b2aeba',Y:'#c6c2cc',G:'#a9a5b0',C:'#b9b5c0',B:'#9894a1',P:'#a19da9',W:'#d5d1da',A:'#bcb8c4',N:'#898591'}
  ctx.fillStyle=muted?gray[c]:palette[c][1];ctx.fillRect(x,y,size,size)
  ctx.fillStyle=lit?'#ffffff80':'#ffffff35';ctx.fillRect(x,y,size,bevel)
  ctx.fillStyle='#21113a38';ctx.fillRect(x,y+size-bevel,size,bevel)
  ctx.fillRect(x+size-bevel,y,bevel,size)
  ctx.globalAlpha=1
}
function stripes(x,y,w,h) {
  ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip()
  ctx.strokeStyle='#ffffff70';ctx.lineWidth=Math.max(1,Math.min(w,h)*.16)
  const step=Math.max(3,Math.min(w,h)*.65)
  for(let d=-h;d<w;d+=step){
    ctx.beginPath();ctx.moveTo(x+d,y+h);ctx.lineTo(x+d+h,y);ctx.stroke()
  }
  ctx.restore()
}
function picture(board,x,y,w,h,edge=[],muted=false) {
  const d=Math.min(w/board[0].length,h/board.length)
  x+=(w-d*board[0].length)/2; y+=(h-d*board.length)/2
  const lit=new Set(edge.map(p=>p.x+','+p.y))
  board.forEach((row,j)=>row.forEach((c,i)=>{
    if(!c)return
    voxel(c,x+i*d,y+j*d,d,lit.has(i+','+j),muted)
    if(wrapping(c))stripes(x+i*d,y+j*d,d-.55,d-.55)
  }))
  return {x,y,d}
}
let boardCache,boardSurface,boardSurfaceKind,gemVisibility
function paintBoard(s,y,height){
  if(!boardSurface&&boardSurfaceKind!=='direct'){
    try{
      if(!native){
        boardSurfaceKind='dom'
        boardSurface=window.document.createElement('canvas')
      }else if(!boardSurfaceKind){
        boardSurfaceKind='canvas'
        boardSurface=api.createCanvas?.()
      }else{
        boardSurfaceKind='offscreen'
        boardSurface=api.createOffscreenCanvas?.({type:'2d',width:636,height:520})
      }
      if(boardSurface===canvas)boardSurface=null
      if(boardSurface){boardSurface.width=636;boardSurface.height=520}
    }catch(_){boardSurface=null}
    if(!boardSurface)return boardPaintFallback(s,y,height)
  }
  const surface=boardSurface
  if(!surface)return picture(s.board,36,y,318,height)
  if(boardCache?.board!==s.board||boardCache.remaining!==s.remaining||boardCache.height!==height){
    const display=ctx
    try{
      ctx=surface.getContext('2d')
      ctx.setTransform(2,0,0,2,0,0)
      if(boardCache?.board!==s.board||boardCache.height!==height){
        ctx.clearRect(0,0,318,260)
        ctx.fillStyle='#d5ac78'
        ctx.fillRect(0,0,318,height+1)
        const geometry=picture(s.board,0,0,318,height)
        boardCache={surface,board:s.board,height,geometry,cells:s.board.map(row=>row.slice())}
      }else{
        const {x,y,d}=boardCache.geometry
        const pad=Math.min(1,d*.15),columns=s.board[0].length
        const neighborsToPaint=new Set()
        for(const [j,row] of s.board.entries()){
          const cached=boardCache.cells[j]
          for(const [i,color] of row.entries()){
            if(cached[i]===color)continue
            const left=x+i*d,top=y+j*d
            const l=Math.floor((left-pad)*2)/2,t=Math.floor((top-pad)*2)/2
            const r=Math.ceil((left+d+pad)*2)/2,b=Math.ceil((top+d+pad)*2)/2
            ctx.clearRect(l,t,r-l,b-t)
            ctx.fillStyle='#d5ac78'
            ctx.fillRect(l,t,r-l,b-t)
            for(let jj=Math.max(0,j-1);jj<=Math.min(s.board.length-1,j+1);jj++){
              for(let ii=Math.max(0,i-1);ii<=Math.min(columns-1,i+1);ii++){
                if(s.board[jj][ii])neighborsToPaint.add(jj*columns+ii)
              }
            }
            cached[i]=color
          }
        }
        // Repaint each neighbor once on a fresh backing so bevels do not accumulate.
        for(const index of neighborsToPaint){
          const j=Math.floor(index/columns),i=index%columns,c=s.board[j][i]
          const px=x+i*d,py=y+j*d
          const l=Math.floor(px*2)/2,t=Math.floor(py*2)/2
          const r=Math.floor((x+(i+1)*d)*2)/2,b=Math.floor((y+(j+1)*d)*2)/2
          ctx.fillStyle='#d5ac78'
          ctx.fillRect(l,t,r-l,b-t)
          voxel(c,px,py,d)
          if(wrapping(c))stripes(px,py,d-.55,d-.55)
        }
      }
      boardCache.remaining=s.remaining
    }catch(_){boardSurface=null}
    finally{ctx=display}
    if(!boardSurface)return boardPaintFallback(s,y,height)
  }
  try{ctx.drawImage(surface,36,y,318,260)}
  catch(_){return boardPaintFallback(s,y,height)}
  const {x,y:offset,d}=boardCache.geometry
  return {x:x+36,y:y+offset,d}
}
function boardPaintFallback(s,y,height){
  boardCache=null
  boardSurface=null
  if(boardSurfaceKind!=='canvas')boardSurfaceKind='direct'
  return paintBoard(s,y,height)
}
function iceTile(x,y,d){
  ctx.fillStyle='#c6f4ff82';ctx.fillRect(x,y,d-.5,d-.5)
  ctx.strokeStyle='#f0fdff';ctx.lineWidth=Math.max(.7,d*.09)
  ctx.beginPath();ctx.moveTo(x+d*.12,y+d*.7);ctx.lineTo(x+d*.39,y+d*.24)
  ctx.lineTo(x+d*.54,y+d*.51);ctx.lineTo(x+d*.82,y+d*.18);ctx.stroke()
}
function pipe(ax,ay,bx,by) {
  ctx.save();ctx.lineJoin='round';ctx.lineCap='round'
  const y=Math.min(ay,by)-5
  ctx.beginPath();ctx.moveTo(ax,ay);ctx.lineTo(ax,y);ctx.lineTo(bx,y);ctx.lineTo(bx,by)
  ctx.strokeStyle='#a18b75';ctx.lineWidth=6;ctx.stroke()
  ctx.strokeStyle='#fffdf5';ctx.lineWidth=3.5;ctx.stroke();ctx.restore()
}
function robot(r,x,y,w,h,active=false,preview=false) {
  rect(x,y+3,w,h,'#a4774d',7)
  rect(x,y,w,h,active?'#fff0d8':'#ddc39e',7)
  if (!r) return
  const inkColor=pigment(r.c)
  const c=r.n?palette[inkColor][1]:'#858487'
  rect(x+3,y+3,w-6,h-6,c,6)
  if(r.wrap)stripes(x+5,y+5,w-10,h-10)
  rect(x+5,y+4,w-10,3,'#ffffff4a',1)
  rect(x+5,y+h-7,w-10,3,'#36170f42',1)
  if(preview) rect(x+3,y+3,w-6,h-6,'#e7dbc8b8',6)
  const ink=['K','B','P','N'].includes(inkColor)?'#fff':'#231c39'
  if(!r.n) {
    label('✓',x+w/2,y+11,15,'#9af46e','center')
    ctx.font='bold 10px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle'
    ctx.lineJoin='round';ctx.strokeStyle='#151315';ctx.lineWidth=2.5;ctx.strokeText('等同伴',x+w/2,y+h-8)
    ctx.fillStyle='#fff';ctx.fillText('等同伴',x+w/2,y+h-8)
  } else if(r.locked) {
    label('🔒',x+w*.33,y+h/2,14,ink,'center')
    label(r.n,x+w*.65,y+h/2,15,ink,'center')
  } else label(r.n,x+w/2,y+h/2,active||preview?19:15,preview?'#685b4d':ink,'center')
}
function antSize(pixelSize){return pixelSize*2}
function ant(x,y,angle,c,carrying,phase,pixelSize) {
  c=pigment(c)
  const size=antSize(pixelSize)
  ctx.save()
  ctx.translate(x,y)
  ctx.rotate(angle)
  ctx.save()
  ctx.scale(size/28,size/28)
  ctx.strokeStyle=cosmetic('ant')?.ink||'#121016'
  ctx.lineWidth=.5
  ctx.lineCap='round'
  const at75=(sx,sy,x,y)=>({x:sx+(x-sx)*.75,y:sy+(y-sy)*.75})
  function shortCurve(sx,sy,cx,cy,ex,ey){
    const control=at75(sx,sy,cx,cy)
    const end=at75(sx,sy,ex,ey)
    ctx.moveTo(sx,sy)
    ctx.quadraticCurveTo(control.x,control.y,end.x,end.y)
  }
  for(const side of [-1,1]) {
    const gait=phase+(side===1?Math.PI:0)
    const reach=Math.sin(gait)*1.9
    const middle=Math.sin(gait+Math.PI)*2.4
    const kick=(1-Math.cos(gait))*.5
    ctx.beginPath()
    shortCurve(3,side*2,5+reach*.45,side*5.5,4.5+reach,side*8.5)
    const middleEnd=at75(-.3,side*1.3,-.3+middle,side*9)
    ctx.moveTo(-.3,side*1.3)
    ctx.lineTo(middleEnd.x,middleEnd.y)
    shortCurve(-4,side*2.9,-5-kick*2,side*6,-7-kick*4,side*(8.5-kick))
    ctx.stroke()
  }
  function ellipse(cx,cy,rx,ry) {
    ctx.beginPath()
    if(typeof ctx.ellipse==='function')ctx.ellipse(cx,cy,rx,ry,0,0,Math.PI*2)
    else {
      ctx.save()
      ctx.translate(cx,cy)
      ctx.scale(rx,ry)
      ctx.arc(0,0,1,0,Math.PI*2)
      ctx.restore()
    }
  }
  const body=[[-6.25,0,3.75,3.25],[-.95,0,1.55,1.20],[3.35,0,2.75,2.15]]
  for(const section of body) {
    ellipse(...section)
    ctx.fillStyle=palette[c][1];ctx.fill();ctx.stroke()
  }
  ellipse(-7.00,1.175,1.65,.725)
  ctx.fillStyle='rgba(255,255,255,0.55)'
  ctx.fill()
  const curl=(1+Math.sin(phase*.52))*.5
  for(const side of [-1,1]){
    ctx.beginPath()
    shortCurve(5.1,side*1.3,9.6+curl*3.2,side*(3.2+curl*1.2),14-curl*2.4,side*(5.1-curl*3.8))
    ctx.stroke()
    ctx.fillStyle='#fff'
    ctx.beginPath();ctx.arc(4,side*1.05,.95,0,2*Math.PI);ctx.fill()
    ctx.fillStyle='#121016'
    ctx.beginPath();ctx.arc(4.3,side*1.03,.42,0,2*Math.PI);ctx.fill()
  }
  ctx.restore()
  if(carrying) voxel(c,size*.46,-pixelSize*.29,pixelSize*.58,true)
  ctx.restore()
}
function track(points) {
  let length=0
  const segments=[]
  for(let i=1;i<points.length;i++) {
    const a=points[i-1],b=points[i],d=Math.hypot(b.x-a.x,b.y-a.y)
    if(!d) continue
    segments.push({a,b,d,start:length})
    length+=d
  }
  return {length,segments}
}
function at(track,distance) {
  const segment=track.segments.find(s=>distance<=s.start+s.d) || track.segments[track.segments.length-1]
  const {a,b,start,d}=segment
  const t=Math.max(0,Math.min(1,(distance-start)/d))
  return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,angle:Math.atan2(b.y-a.y,b.x-a.x)}
}
function trip(p,board,now) {
  const grid=({x,y})=>({x:board.x+(x+.5)*board.d,y:board.y+(y+.5)*board.d})
  const corners=p.path.map(grid), entry=corners[0], end=corners[corners.length-1], tile=grid(p)
  const reach={x:(end.x+tile.x)/2,y:(end.y+tile.y)/2}
  const slot=trayCenter(state,p.slot)
  const out=track([{x:slot,y:505-antSize(board.d)/2},{x:slot,y:499},{x:entry.x,y:499},...corners,reach])
  const back=track([reach,...corners.slice().reverse(),{x:entry.x,y:480},{x:195,y:480}])
  const velocity=.16*speed
  const pickup=out.length/velocity, turnTime=180/speed
  return {...p,time:now,out,back,velocity,pickup,turnTime,duration:pickup+turnTime+back.length/velocity,layer:state.layer}
}
function debrisRandom(){
  debrisSeed^=debrisSeed<<13
  debrisSeed^=debrisSeed>>>17
  debrisSeed^=debrisSeed<<5
  return (debrisSeed>>>0)/4294967296
}
function spawnDebris(px,py,color,d,born) {
  for(let i=0;i<4;i++){
    const side=Math.floor(debrisRandom()*4)
    const along=debrisRandom()*d
    const direction=(side-1)*Math.PI/2+(debrisRandom()-.5)*.9
    const speed=45+debrisRandom()*45
    debris.push({x:px+[along,d,along,0][side],y:py+[0,along,d,along][side],
      vx:Math.cos(direction)*speed,vy:Math.sin(direction)*speed,size:d/4,color,born})
  }
}
function flushRemoved(s,board,now,frameTime) {
  if(!s.removed.length)return
  const machine=effect?.type===2?effect:null
  const machineCells=machine&&(machine.debrisCells??=new Set(machine.cells.map(p=>p.y*s.board[0].length+p.x)))
  const machineLifting=machine&&Date.now()-machine.start<2000
  const ready=[]
  let pending=0
  for(const event of s.removed){
    if(event.layer!==s.layer)continue
    const fromMachine=machineCells?.has(event.y*s.board[0].length+event.x)
    // The tile stays painted until its ant reaches it.
    if((fromMachine&&machineLifting)||flying.some(p=>!p.chip&&p.layer===event.layer&&p.x===event.x&&p.y===event.y&&p.c===event.c&&now-p.time<p.pickup)){
      s.removed[pending++]=event
    }else ready.push(event)
  }
  s.removed.length=pending
  if(!ready.length)return
  // Keep the latest 40 removals, including when a tool clears the whole field.
  const latest=ready.slice(-debrisLimit/4)
  const overflow=debris.length+latest.length*4-debrisLimit
  if(overflow>0)debris.splice(0,overflow)
  for(const {x,y,c} of latest){
    const lift=machineCells?.has(y*s.board[0].length+x)?15:0
    spawnDebris(board.x+x*board.d,board.y+y*board.d-lift,palette[pigment(c)][1],board.d,frameTime)
  }
}
function drawDebris(frameTime,frameShift) {
  if(!debris.length)return
  ctx.save()
  ctx.beginPath()
  ctx.rect(27,175+frameShift,336,281-frameShift)
  ctx.clip()
  let live=0
  for(const p of debris){
    const age=frameTime-p.born
    if(age>=debrisLife)continue
    debris[live++]=p
    const t=age/1000
    const fade=Math.min(1,(debrisLife-age)/250)
    ctx.globalAlpha=.5*fade
    ctx.fillStyle=p.color
    ctx.fillRect(p.x+p.vx*t,p.y+p.vy*t+60*t*t,p.size,p.size)
  }
  debris.length=live
  ctx.restore()
}
function launch(level,i,mode=null) {
  finishRecording(false)
  state=start(level,i); view='play'; picking=false; resultSaved=false; flying=[];debris=[];notice=null;effect=null;keyAnimation=null;toolPrompt=null
  state.mode=mode
  if(mode==='easy')state.trayLimit++
  state.startedAt=Date.now()
  state.par=Math.ceil(state.plan.filter(robot=>!robot.pair||robot.first).length*CONFIG.stars.parFactor)
  if(mode!=='friend'&&(level.tutorial||i===0)&&!records[0])firstWinStarted??=state.startedAt
  speed=level.tutorial?ftue.speed:globalSpeed()
  checkpoint=null;rewardPrompt=null;hinted=[]
  if(level.tutorial)trackEvent('tutorial_step',{step:1})
  else trackEvent('level_start',{level:i+1})
  rewards={hints:0,speedCap:speed,rewind:false,tools:[false,false,false,false],rescues:0,doubled:false}
  if(i>=0&&i<templates.length){chapterPage=level.chapter;levelPage=Math.floor(level.stage/4)}
  if(!curves.has(level)) curves.set(level,difficultyCurve(state))
  if(mode!=='friend'&&i+1>=CONFIG.campaign.segments.firstLevel&&(!meta.segment||meta.segment.index!==i))saveSegment(state)
}
function message(text){notice={message:text,until:Date.now()+3000}}
function adPlacement(slot,surface,scope=state){
  const details=adFunnel.context(slot,surface,ads.mode(slot))
  if(!pendingReward&&!rewardPrompt)adFunnel.once(scope,'ad_eligible',details)
  return {...details,scope}
}
function rewardClick(details,name,apply,canProrate=false){
  return () => askReward(details,name,apply,canProrate)
}
function askReward({scope,...details},name,apply,canProrate=false) {
  if(!handlingPlayerClick)return
  if(!adsUnlocked()){message('通关三幅画后可领取激励奖励');return}
  if(!pendingReward&&!rewardPrompt){
    adFunnel.once(scope,'ad_offer_click',details)
    rewardPrompt={slot:details.slot,details,name,apply,canProrate,state}
  }
}
async function watchReward() {
  const prompt=rewardPrompt
  if(!handlingPlayerClick||!prompt||pendingReward)return
  adFunnel.emit('ad_click',prompt.details)
  rewardPrompt=null;pendingReward=true
  try {
    const earned=await ads.show(prompt.slot,{clears:clearCount(),surface:prompt.details.surface,variant:prompt.details.variant,canProrate:prompt.canProrate,apply:ratio=>{
      if(state===prompt.state&&view==='play')prompt.apply(ratio)
    }})
    if(!earned&&prompt.slot==='revive'&&state===prompt.state)rejectRescue()
  } finally {pendingReward=false}
}
function rescueRun(s,mode) {
  if(s.status!=='lose'||rewards.rescues>=CONFIG.ads.rescuesPerRun)return
  if(mode==='rewind'){
    if(!checkpoint||rewards.rewind)return
    rewind()
  } else if(!Campaign.rescue(s,mode))return
  state.boosterUsed=true
  rewards.rescues++
  picking=false;hinted=[]
  meta.rescueDeclines=0
  if(!saveSegmentTools(state))Save.commit()
}
function rejectRescue(){
  meta.rescueDeclines=(meta.rescueDeclines||0)+1
  Save.commit()
}
function settlementBonus(s,ratio){
  if(rewards.doubled)return
  rewards.doubled=true
  const bonus=Progress.bonusAmount(s.earnedGems||CONFIG.ads.replayXp,ratio)
  if(s.earnedGems){bank.earned+=bonus;bank.gems+=bonus}
  else bank.replayXp+=bonus
  Save.commit()
  message(bonus?('已领取 '+bonus+(s.earnedGems?' 宝石':' 经验')):'半额向下取整，本次额外奖励为 0')
}
function capture(s) {
  const plan=s.plan.map(r=>({...r}))
  const map=new Map(s.plan.map((r,i)=>[r,plan[i]]))
  return {...s,board:s.board.map(row=>row.slice()),ice:new Set(s.ice),opened:new Set(s.opened),tools:s.tools.slice(),plan,
    tray:s.tray.map(r=>map.get(r)),columns:s.columns.map(col=>col.map(r=>map.get(r))),pending:null,removed:[]}
}
function recommend(s) {
  const baseline=s.remaining
  const earliest=s.plan.find(r=>r.n&&s.columns.some(col=>col.includes(r)))
  let best=null
  for(let col=0;col<s.columns.length;col++){
    const robot=s.columns[col][0]
    if(!robot||robot.locked||s.tray.length>=s.trayLimit)continue
    const mate=partner(s,col)
    if(robot.pair&&(mate<0||!robot.first||s.tray.length>s.trayLimit-2))continue
    const sim=capture(s)
    if(!send(sim,col))continue
    for(let step=0;step<75&&sim.status==='play'&&sim.layer===s.layer;step++){
      if(!tick(sim,true))break
    }
    const cleared=baseline-sim.remaining
    const score=(sim.status==='lose'?-10000:0)+cleared*2+(sim.trayLimit-sim.tray.length)*8+(robot===earliest?12:0)
    if(!best||score>best.score)best={score,robots:mate<0?[robot]:[robot,s.columns[mate][0]]}
  }
  return best?.robots||[]
}
function rewind() {
  if(!checkpoint || rewards.rewind)return
  rewards.rewind=true
  checkpoint.tools=checkpoint.tools.map((n,i)=>Math.min(n,state.tools[i]))
  checkpoint.boosterUsed=state.boosterUsed
  checkpoint.hintUsed=state.hintUsed
  checkpoint.trayPeak=Math.max(checkpoint.trayPeak||0,state.trayPeak||0)
  state=checkpoint;state.status='play';checkpoint=null;flying=[];debris=[];effect=null;keyAnimation=null;picking=false;hinted=[]
}
function tone(frequency, volume, duration, type='sine') {
  if (!sound || !api.createWebAudioContext) return
  try {
    audio ||= api.createWebAudioContext()
    const osc=audio.createOscillator(), gain=audio.createGain()
    osc.type=type;osc.frequency.value=frequency
    const t=audio.currentTime
    gain.gain.setValueAtTime(volume,t);gain.gain.exponentialRampToValueAtTime(.0001,t+duration)
    osc.connect(gain);gain.connect(audio.destination);osc.start(t);osc.stop(t+duration)
  } catch (_) {}
}
function selectSound(ok) {tone(ok?660:196,ok?.052:.042,ok?.095:.14,ok?'sine':'triangle')}
function playMusic() {
  if(!sound || musicTimer) return
  const melody=[76,79,81,79,74,77,79,0,72,76,79,76,74,72,69,0,72,76,79,84,81,79,77,0,76,74,72,69,67,69,72,0]
  const bass=[48,53,45,55,48,53,50,48]
  const hz=note=>440*2**((note-69)/12)
  const step=()=>{
    const note=melody[beat%melody.length]
    const root=bass[Math.floor(beat/4)%bass.length]
    if(note)tone(hz(note),.019,.18,'triangle')
    if(beat%2===0) tone(hz(root+(beat%4===2?7:0)),.014,.23)
    beat++
  }
  step()
  musicTimer=setInterval(step,245)
}
function toggleSound() {
  sound=!sound
  if(sound) playMusic()
  else {clearInterval(musicTimer);musicTimer=null}
}
function drawPower(board,now) {
  if(!effect) return
  const progress=Math.min(1,(now-effect.start)/4000)
  const size=board.d
  effect.cells.forEach((p,i)=>{
    const x=board.x+(p.x+.5)*size,y=board.y+(p.y+.5)*size
    if(effect.type===2) {
      const lift=Math.min(1,progress/.42)
      if(progress<.5) voxel(p.c,x-size/2,y-size/2-lift*15,size,true)
    } else {
      const lift=Math.min(1,progress/.24)
      const delay=.25+.47*i/Math.max(1,effect.cells.length-1)
      const f=Math.max(0,Math.min(1,(progress-delay)/.28))
      if(f>=1)return
      const d=size*(1-.8*f)
      voxel(p.c,x+(195-x)*f-d/2,y-15*lift+(480-y+15)*f-d/2-Math.sin(Math.PI*f)*16,d,true)
    }
  })
  if(progress===1) effect=null
}
function shownPersonalStars(index,x,y){if(records[index]?.stars)label('第'+(index+1)+'关 '+ '★'.repeat(records[index].stars),x,y,12,'#ad7000')}
function home() {
  const next=meta.segment?.index??templates.findIndex((_,i)=>!records[i])
  const nextIndex=next<0?0:next, featured=templates[nextIndex]
  label('图画消消大战',24,top+21,33)
  button(sound?'静音':'开启声音',285,top+5,85,28,toggleSound)
  rect(20,top+77,350,151,'#d8b281',23)
  picture(featured.art??featured.layers.at(-1),218,top+83,133,131)
  const stage='第'+(nextIndex+1)+'关'
  ctx.font='23px "'+pixelFont+'", sans-serif'
  const stageWidth=ctx.measureText(stage).width
  ctx.font='23px "'+titleFont+'", sans-serif'
  const titleSize=Math.min(23,23*161/Math.max(161,stageWidth+ctx.measureText(featured.name).width))
  label(stage,40,top+120,titleSize,'#50331e')
  artTitle(featured.name,50+stageWidth*titleSize/23,top+120,titleSize)
  if(clearCount()>=ftue.albumAfter){const last=records[nextIndex]?nextIndex:nextIndex-1;shownPersonalStars(last,40,top+140)}
  button(tutorialNeeded()?'开始教学':'开始清扫',40,top+151,116,36,()=>startFeatured(featured,nextIndex),'#6740d8','#fff')
  const clears=clearCount()
  if(clears<ftue.albumAfter)return
  label('宝石总数：'+balance(),98,top+202,13,'#50331e','center')
  button('画册',20,top+244,110,35,openAlbum)
  button('商店',199,top+591,171,46,()=>{view='shop'},'#fff0cf')
  if(clears>=ftue.socialAfter){
    button('好友排行榜',138,top+244,110,35,openFriends)
    button('游戏圈',256,top+244,110,35,()=>{view='circle'})
    button('全局提速',20,top+591,171,46,()=>{toolPrompt={globalSpeed:true}},'#fff0cf')
  }
  if(clears<ftue.socialAfter)label('完成 '+ftue.socialAfter+' 幅画解锁好友榜',195,top+607,14,'#50331e','center')
  if(!ftueSave.firstDay&&records[4]&&ftueSave.albumSeen&&clears>=ftue.albumAfter){
    ftueSave.firstDay=true
    Save.commit()
    homeMessage('清洁工 Lv.1')
  }
  label('第'+(chapterPage+1)+'章 · '+chapterNames[chapterPage],195,top+309,18,'#50331e','center')
  button('‹',20,top+294,42,30,()=>{chapterPage=Math.max(0,chapterPage-1);levelPage=0})
  button('›',328,top+294,42,30,()=>{chapterPage=Math.min(chapterNames.length-1,chapterPage+1);levelPage=0})
  const offset=chapterPage*20+levelPage*4
  templates.slice(offset,offset+4).forEach((level,j)=>{
    const i=offset+j,row=Math.floor(j/2),x=20+j%2*179,y=top+331+row*106
    const locked=!available(i)
    if(i===focusedUnlock)rect(x-3,y-3,177,99,'#d09a36',14)
    if(locked) {
      rect(x,y,171,91,'#e0d2bd')
      buttons.push({x,y,w:171,h:91,fn:()=>{
        if(canUnlockNextChapter(i))toolPrompt={skipChapter:i}
        else homeMessage('尚未开启，先完成上一关')
      }})
    }
    else button('',x,y,171,91,()=>chooseRun(i))
    picture(level.art??level.layers.at(-1),x+8,y+12,61,67,[],locked)
    const cx=x+119
    ctx.font='14px "'+titleFont+'", sans-serif'
    const fontSize=Math.min(14,14*84/Math.max(84,ctx.measureText(level.name).width))
    ctx.font=fontSize+'px "'+titleFont+'", sans-serif'
    artTitle(level.name,cx-ctx.measureText(level.name).width/2,y+23,fontSize,locked)
    label('第'+(i+1)+'关',cx,y+46,13,locked?'#776d60':'#50331e','center')
    label(records[i]?.stars?'★'.repeat(records[i].stars):'☆☆☆',cx,y+69,15,locked?'#b69049':'#ad7000','center')
  })
  button('上一页',20,top+542,85,32,()=>{levelPage=Math.max(0,levelPage-1)})
  label((levelPage+1)+' / 5',195,top+558,14,'#50331e','center')
  button('下一页',285,top+542,85,32,()=>{levelPage=Math.min(4,levelPage+1)})
  if(homeNotice&&Date.now()<homeNotice.until){
    rect(16,top+643,358,34,'#39281dee',10)
    label(homeNotice.text,195,top+660,13,'#fff','center')
  }
}
function panel() {
  button('返回',309,top,63,32,()=>{closeGameClub();view='home'})
  label(view==='rank'?(weeklyRank?'好友周榜':'关卡进度'):'游戏圈',22,top+20,24)
  if(view==='circle') {
    if (!club && api.createGameClubButton) {
      const ratio=pixelRatio
      try {
        club=api.createGameClubButton({type:'text',text:'打开游戏圈',style:{
          left:(ox+22*scale)/ratio,top:(oy+(top+65)*scale)/ratio,
          width:150*scale/ratio,height:40*scale/ratio,
          backgroundColor:'#6740d8',color:'#ffffff',textAlign:'center',
          fontSize:15,borderRadius:9
        }})
        club.show()
      } catch (_) {closeGameClub()}
    }
    if(!club) label('游戏圈需要在已配置的微信小游戏中打开。',22,top+75,13)
    return
  }
  if(!friends) {
    label(rankStatus,195,top+90,14,'#50331e','center')
    if(rankPermissionBlocked&&api.openSetting)button('打开微信权限设置',104,top+119,182,38,openFriendSettings)
    if(rankPermissionBlocked)button('重试好友榜',123,top+169,144,34,()=>openFriends(weeklyRank))
    return
  }
  button(weeklyRank?'关卡进度':'好友周榜',22,top+559,105,28,()=>openFriends(!weeklyRank))
  ctx.drawImage(friends.canvas,20,top+51,350,528)
  button('上一页',20,top+591,90,32,()=>friends.postMessage({type:'page',delta:-1}))
  button('下一页',280,top+591,90,32,()=>friends.postMessage({type:'page',delta:1}))
}
function runReward(s){return Math.floor(chapterGems(s.index)*(s.mode==='challenge'?CONFIG.campaign.assist.bonus:1))}
function trayCenter(s,i){return 20+(i+.5)*(355/s.trayLimit)-3.5}
function chooseRun(index){
  const mode=Progress.offeredMode(meta,CONFIG.campaign.assist)
  if(meta.segment?.index===index && (mode!=='easy'||meta.segment.snapshot.mode)){resumeSegment(index);return}
  const alternate=mode==='challenge'?Campaign.challengeLevel(templates[index]):null
  if(mode==='easy'||alternate)toolPrompt={difficulty:index,mode,alternate}
  else launch(templates[index],index)
}
function canUnlockNextChapter(index){
  const firstMissing=templates.findIndex((_,i)=>!records[i])
  return firstMissing>=0&&index%20===0&&templates[index].chapter===templates[firstMissing].chapter+1&&!available(index)
}
function buyNextChapter(index){
  if(!canUnlockNextChapter(index))return
  const cost=levelUnlockCost(index)
  if(balance()<cost){homeMessage('宝石不足');return}
  bank.gems-=cost;bank.spent+=cost
  bank.unlocked[index]=true
  focusedUnlock=index
  Save.commit()
  homeMessage('已开启第 '+(index+1)+' 关')
}
function cosmetic(kind){return CONFIG.campaign.cosmetics.find(item=>item.id===meta.cosmetics?.equipped?.[kind])}
function buyOrEquip(item){
  const collection=meta.cosmetics??={owned:{},equipped:{}}
  if(!collection.owned[item.id]){
    if(balance()<item.cost){homeMessage('宝石不足');return}
    bank.spent+=item.cost;bank.gems-=item.cost;collection.owned[item.id]=true
  }
  if(collection.equipped[item.kind]===item.id)delete collection.equipped[item.kind]
  else collection.equipped[item.kind]=item.id
  Save.commit()
}
function drawShop(){
  button('返回',309,top,63,32,()=>{view='home'})
  label('宝石商店',24,top+24,25)
  label('持有 '+balance()+' 宝石',24,top+61,15)
  CONFIG.campaign.cosmetics.forEach((item,i)=>{
    const y=top+95+84*i
    rect(20,y,350,68,'#fff0cf',12)
    rect(33,y+16,30,30,item.ink,5)
    label(item.name,79,y+32,16)
    const equipped=cosmetic(item.kind)?.id===item.id
    const owned=meta.cosmetics?.owned?.[item.id]
    button(equipped?'卸下':owned?'装备':item.cost+' 宝石',247,y+17,104,34,()=>buyOrEquip(item))
  })
  if(homeNotice&&Date.now()<homeNotice.until)label(homeNotice.text,195,top+296,14,'#50331e','center')
}
function saveSegment(s){
  meta.segment={index:s.index,snapshot:Progress.encodeSegment(s),rewards:{...rewards,tools:rewards.tools.slice()},speed,
    elapsed:Math.max(0,Date.now()-s.startedAt)}
  Save.commit()
}
function saveSegmentTools(s){
  if(s.mode==='friend'||meta.segment?.index!==s.index)return
  const saved=meta.segment
  saved.snapshot.tools=saved.snapshot.tools.map((n,i)=>Math.min(n,s.tools[i]))
  saved.snapshot.boosterUsed||=s.boosterUsed
  saved.snapshot.hintUsed||=s.hintUsed
  saved.snapshot.trayPeak=Math.max(saved.snapshot.trayPeak||0,s.trayPeak||0)
  saved.rewards={...rewards,tools:rewards.tools.slice()}
  saved.speed=speed
  Save.commit()
  return true
}
function resumeSegment(index){
  const saved=meta.segment
  if(!saved||saved.index!==index){launch(templates[index],index);return}
  const effective=Campaign.checkpointLevel(index,saved.snapshot)
  const remainingTools=state?.index===index?state.tools:null
  const sameRun=state?.index===index&&view==='play'
  const currentRewards=sameRun?rewards:null
  launch(effective,index,saved.snapshot.mode)
  state=Progress.decodeSegment(saved.snapshot,effective)
  state.startedAt=Date.now()-(saved.elapsed||0)
  if(remainingTools&&sameRun)state.tools=state.tools.map((n,i)=>Math.min(n,remainingTools[i]))
  state.trayPeak=Math.max(state.trayPeak||0,state.tray.length)
  state.hintUsed||=!!saved.rewards.hints
  state.status='play';state.failureReported=false
  rewards=currentRewards||{...saved.rewards,tools:saved.rewards.tools.slice()}
  speed=saved.speed
  message('已回到本段起点')
}
function trayMayAdvance(s){
  if(s.mode==='friend'||s.index+1<CONFIG.campaign.segments.firstLevel||s.status!=='play')return true
  if(!Campaign.segmentDue(s))return true
  if(flying.length||s.pending)return false
  s.segment=(s.segment||0)+1
  saveSegment(s)
  message('第 '+(s.segment+1)+' 段 · 进度已保存')
  return true
}
function game(now,frameTime) {
  const s=state, y=Math.max(top,36), frameShift=Math.max(0,y-81)
  label(s.tutorial?'教学演示 · '+ftue.speed+' 倍速':'第'+(s.index+1)+'关 — '+s.level.difficulty,18,y+13,14,'#6740d8')
  artTitle(s.level.name,18,y+36,24)
  label('剩余 '+(s.remaining+flying.filter(p=>!p.chip&&now-p.time<p.pickup).length)+' 像素',311,y+13,12,'#282149','right')
  button('返回',319,y,54,30,()=>{if(s.status==='play')trackEvent('level_quit',{level:s.index+1,remaining:s.remaining});view='home'})
  const curve=curves.get(s.level)
  const curveMax=Math.max(...curve)
  const curveX=i=>246+i*7.5,curveY=i=>y+45-curve[i]/curveMax*18
  ctx.strokeStyle='#805bd5'; ctx.lineWidth=2; ctx.beginPath()
  curve.forEach((_,i)=>{if(i===0) ctx.moveTo(curveX(i),curveY(i));else ctx.lineTo(curveX(i),curveY(i))})
  ctx.stroke()
  const marker=Math.round((1-s.remaining/s.total)*8)
  label('●',curveX(marker),curveY(marker),9,'#6740d8','center')
  const hintOffer=s.mode!=='friend'&&!s.tutorial&&s.status==='play'&&!toolPrompt&&adsUnlocked()&&rewards.hints<3&&!ads.hasFreeHint()&&s.columns.some(col=>col.length)?adPlacement('hint','level_hint'):null
  if(!s.tutorial&&s.mode!=='friend')button('提示 '+(3-rewards.hints),18,y+56,56,27,()=>{
    if(rewards.hints>=3){message('本次挑战的 3 次提示已用完');return}
    const choice=recommend(s)
    if(!choice.length){message('当前首排暂无可选色块');return}
    const apply=()=>{rewards.hints++;s.hintUsed=true;hinted=choice;saveSegmentTools(s)}
    if(ads.takeFreeHint())apply()
    else if(hintOffer)rewardClick(hintOffer,'获得一次提示',apply)()
    else message('通关三幅画后可领取激励奖励')
  })
  const auto=!s.columns.some(col=>col.length)
  const showExtraControls=s.mode!=='friend'&&s.index+1>=CONFIG.earlyCampaign.controlsFrom
  if(showExtraControls)button('⏩ '+(auto?20:speed)+'×',80,y+56,51,27,()=>{
    if(!auto)toolPrompt={levelSpeed:true}
  })
  button(sound?'静音':'开启声音',139,y+56,64,27,toggleSound)
  if(s.mode!=='friend'&&s.index+1>=CONFIG.campaign.segments.firstLevel)label('第 '+((s.segment||0)+1)+' / '+(CONFIG.campaign.segments.fractions.length+1)+' 段',369,y+47,11,'#6740d8','right')
  const rewardText=s.tutorial?'':s.mode==='friend'?'好友挑战':'奖励 '+runReward(s)+' 宝石'+(records[s.index]?' · 已领':'')
  if(s.level.gift){
    const wrapText='包装剩余 '+s.covered
    const width=value=>value.split(/(\d+)/).reduce((n,part)=>{
      ctx.font=/^\d+$/.test(part)?'11px "'+pixelFont+'", sans-serif':'bold 11px sans-serif'
      return n+ctx.measureText(part).width
    },0)
    const gap=369-width(rewardText)-210-width(wrapText)
    label(wrapText,210+Math.max(0,gap)/2,y+70,11,'#6740d8')
  }
  label(rewardText,369,y+70,11,'#6740d8','right')
  if(s.gem&&(gemVisibility?.state!==s||gemVisibility.remaining!==s.remaining)){
    const visible=exposed(s.board,null,[],s.opened).some(p=>p.x===s.gem.x&&p.y===s.gem.y)
    gemVisibility={state:s,remaining:s.remaining,visible}
  }
  rect(18,166+frameShift,354,299-frameShift,cosmetic('frame')?.ink||'#ac7648',23)
  rect(27,175+frameShift,336,281-frameShift,'#d5ac78',17)
  const board=paintBoard(s,186+frameShift,259-frameShift)
  for(const id of s.ice) {
    const [x,y]=id.split(',').map(Number)
    if(!wrapping(s.board[y][x]))iceTile(board.x+x*board.d,board.y+y*board.d,board.d)
  }
  if(s.key)label('🔑',board.x+(s.key.x+.5)*board.d,board.y+(s.key.y+.5)*board.d,Math.max(7,board.d*.9),'#ffd654','center')
  if(s.covered) label('拆开条纹包装，露出的图案即可搬运',195,174+frameShift,12,'#fff1cf','center')
  if(s.pending) { flying.push(...s.pending.map(job=>trip(job,board,now)));s.pending=null }
  if(s.gem&&gemVisibility.visible) {
    label('✦',board.x+(s.gem.x+.5)*board.d,board.y+(s.gem.y+.5)*board.d,board.d*.72,'#fff','center')
  }
  flushRemoved(s,board,now,frameTime)
  drawDebris(frameTime,frameShift)
  rect(165,465,60,30,'#795135',15)
  rect(172,470,46,20,'#26190f',10)
  label(picking?(s.status==='lose'&&s.tray.length===s.trayLimit?'选择可搬运的单块，换掉一个堵槽色块':'从下方三排选择色块'):'待消除 '+s.tray.length+'/'+s.trayLimit,21,460,12,'#645682')
  const slotWidth=355/s.trayLimit-7
  Array.from({length:s.trayLimit},(_,i)=>robot(s.tray[i],trayCenter(s,i)-slotWidth/2,505,slotWidth,34))
  s.tray.forEach((r,i)=>{
    if(r.pair&&r.first&&s.tray[i+1]?.pair===r.pair)pipe(trayCenter(s,i),505,trayCenter(s,i+1),505)
  })
  s.tray.forEach((r,i)=>ant(trayCenter(s,i),505-antSize(board.d)/2,-Math.PI/2,r.c,false,frameTime*.019+i*.5,board.d))
  const lesson=s.tutorial
  const introMechanic=Object.keys(CONFIG.earlyCampaign.lessons).find(key=>CONFIG.earlyCampaign[key]===s.index+1)
  const mechanicText=CONFIG.earlyCampaign.lessons[introMechanic]
  const step=lesson?ftue.steps.findLastIndex(picks=>lesson.picks>=picks):-1
  const allowed=lesson?.order[lesson.picks]
  const showingHint=s.columns.some(col=>hinted.includes(col[0]))
  label(lesson?ftue.lines[step]:showingHint?'建议选择深绿色边框的色块':mechanicText||'点击首排色块 · 后两排预览',21,552,12,showingHint?'#145332':'#645682')
  const w=350/s.limit
  for(let row=0;row<3;row++) s.columns.forEach((col,i)=>{
    const x=23+i*w, y=569+row*38
    if(row===0&&hinted.includes(col[row]))rect(x-3,y-3,w-6,40,'#145332',9)
    if(lesson&&row===0&&i===allowed&&col[row])rect(x-3,y-3,w-6,40,'#145332',9)
    robot(col[row],x,y,w-12,34,row===0,row>0||!!lesson&&i!==allowed)
    if((!row||picking) && col[row] && (!lesson||i===allowed)) buttons.push({x,y,w:w-12,h:34,fn:()=>{
      if(s.segmentMoves&&!trayMayAdvance(s))return
      if(row===0)hinted=[]
      const selected=picking?power(s,1,{col:i,row}):send(s,i)
      selectSound(selected)
      if(lesson){
        if(!selected&&s.tray.length>=s.trayLimit)message('等蚂蚁搬完再点')
        const next=ftue.steps.indexOf(lesson.picks)
        if(selected&&next>0)trackEvent('tutorial_step',{step:next+1})
      }
      if(selected) {
        const peakIncreased=s.tray.length>(s.trayPeak||0)
        s.trayPeak=Math.max(s.trayPeak||0,s.tray.length)
        if(picking)s.boosterUsed=true
        if(picking||peakIncreased)saveSegmentTools(s)
        s.moves=(s.moves||0)+1;picking=false;if(!checkpoint&&!rewards.rewind&&s.tray.length===s.trayLimit-2)checkpoint=capture(s)}
      else if(col[0]?.locked||col[row]?.locked) message('这列已上锁，先找到钥匙')
      else if(picking&&s.status==='lose'&&s.tray.length===s.trayLimit)message('请选择当前可以搬运的单块')
      else if(col[row].pair) message(partner(s,i)<0?'连体格都在首排方可使用':'待消除区需要两格空位')
    }})
  })
  const pairs=new Map()
  s.columns.forEach((col,i)=>col.forEach((robot,row)=>{
    if(!robot.pair)return
    const p={x:23+i*w+(w-12)/2,y:569+Math.min(row,3)*38,visible:row<3}
    if(!pairs.has(robot.pair)){pairs.set(robot.pair,p);return}
    const a=pairs.get(robot.pair)
    if(a.visible||p.visible)pipe(a.x,a.y,p.x,p.y)
  }))
  if(s.keyFlight){keyAnimation={...s.keyFlight,start:now};s.keyFlight=null}
  if(keyAnimation){
    const p=keyAnimation,f=Math.min(1,(now-p.start)/750)
    const x=board.x+(p.x+.5)*board.d,y=board.y+(p.y+.5)*board.d
    label('🔑',x+(20+(p.col+.5)*w-x)*f,y+(581+38*Math.min(2,p.row)-y)*f-Math.sin(Math.PI*f)*42,20,'#f5c849','center')
    if(f>=1)keyAnimation=null
  }
  function useTool(i) {
    if(i===1 && s.tools[i]) {
      if(s.status==='lose'||s.tray.length<s.trayLimit) picking=!picking
      else {selectSound(false);notice={message:'待消除区需要一个空位',until:Date.now()+3000}}
    } else {
      const result=power(s,i)
      if(result) {
        s.boosterUsed=true
        saveSegmentTools(s)
        picking=false;selectSound(true)
        if(Array.isArray(result))effect={type:i,cells:result,start:Date.now()}
      }
    }
  }
  function openTool(i) {
    if(!s.tools[i]){message('当前数量已经使用完毕');return}
    let blocked=false
    if(i===1&&s.tray.length>=s.trayLimit){
      if(s.status!=='lose'){message('待消除区需要一个空位');return}
      blocked=!(s.tray.some(r=>!r.pair&&!exposed(s.board,r.c,[],s.opened))
        &&s.columns.some(col=>!col[0]?.locked&&col.slice(0,3).some(r=>!r.locked&&!r.pair&&exposed(s.board,r.c,[],s.opened))))
    }
    if(rewards.tools[i]&&!blocked)useTool(i)
    else toolPrompt={index:i,name:names[i],blocked,apply:()=>{rewards.tools[i]=true;useTool(i)}}
  }
  if(s.status==='play'&&s.mode!=='friend'&&clearCount()>=ftue.socialAfter&&api.getGameRecorder&&api.operateGameRecorderVideo)
    button(recording?.s===s?'录制中':'录制精彩瞬间',255,747,111,22,()=>startRecording(s))
  if(showExtraControls)names.forEach((name,i)=>button((s.tools[i]&&!rewards.tools[i]?'▸ ':glyphs[i]+' ')+name,18+i*89,697,84,38,()=>{
    openTool(i)
  },s.tools[i]?'#ffd977':'#d9c4a7'))
  flying=flying.filter(p=>now-p.time<p.duration && p.layer===s.layer)
  flying.forEach(p=>{
    const elapsed=now-p.time, returning=elapsed>=p.pickup
    if(returning && !p.sounded){p.sounded=true;tone(p.chip?940:1320,.044,.22,'sine')}
    const x=board.x+(p.x+.5)*board.d,y=board.y+(p.y+.5)*board.d
    if(!returning) {
      voxel(p.c,x-board.d/2,y-board.d/2,board.d,true)
      if(wrapping(p.c))stripes(x-board.d/2,y-board.d/2,board.d-.55,board.d-.55)
      if(p.chip)iceTile(x-board.d/2,y-board.d/2,board.d)
    }
    const turn=Math.max(0,elapsed-p.pickup)/p.turnTime
    const point=returning?at(p.back,Math.max(0,elapsed-p.pickup-p.turnTime)*p.velocity):at(p.out,elapsed*p.velocity)
    const angle=returning&&turn<1?at(p.out,p.out.length).angle+Math.PI*turn:point.angle
    ant(point.x,point.y,angle,p.c,returning&&!p.chip,elapsed*.019,board.d)
  })
  if(effect) {
    drawPower(board,Date.now())
    buttons=[]
    return
  }
  if(s.status==='play' || flying.length || s.status==='lose'&&picking) {
    if(notice && Date.now()<notice.until) {
      rect(83,447,224,28,'#39281dee',10)
      label(notice.message,195,461,13,'#fff','center')
    }
    return
  }
  if(s.status==='win'&&s.tutorial){
    if(!ftueSave.done){ftueSave.done=true;Save.commit();trackEvent('tutorial_complete',{seconds:Math.round((Date.now()-s.startedAt)/1000)})}
    buttons=[]
    rect(36,274,318,174,'#fff',22)
    label('教学完成',195,325,26,'#50331e','center')
    const target=pendingFriendChallenge
    button(target===undefined?'开始第1关':'挑战第 '+(target+1)+' 关',92,380,206,40,
      ()=>target===undefined?launch(templates[0],0):enterFriendChallenge(target),'#6740d8','#fff')
    return
  }
  if(s.status!=='play')finishRecording(s.status==='win')
  if(s.mode==='friend'&&s.status!=='play'){
    if(!resultSaved){
      s.elapsedSeconds=Math.max(0,Math.round((Date.now()-s.startedAt)/1000))
      if(s.status==='win')s.earnedStars=Progress.scoreTrayRun(s)
      trackEvent(s.status==='win'?'challenge_complete':'challenge_fail',{level:s.index+1,source:'share'})
      resultSaved=true
    }
    buttons=[]
    rect(36,274,318,185,'#fff',22)
    label(s.status==='win'?'挑战完成':'挑战未完成',195,320,25,'#50331e','center')
    button('再挑战',52,391,88,34,()=>openFriendChallenge(String(s.index)))
    button('主页',150,391,88,34,()=>{view='home'})
    if(s.status==='win'){
      if(!s.shareExposed){s.shareExposed=true;trackEvent('share_offer',{level:s.index+1,surface:'challenge'})}
      button('分享作品',248,391,88,34,shareGame)
    }
    return
  }
  if(s.status==='win' && !resultSaved) {
    const key=s.index, prior=records[key]
    const moves=s.moves||0, elapsed=Math.max(0,(Date.now()-s.startedAt)/1000), seconds=Math.round(elapsed)
    const gems=runReward(s)
    s.earnedGems=prior?0:gems
    s.finishedAt=Date.now()
    s.elapsedSeconds=seconds
    s.earnedStars=Progress.scoreTimeRun(s,elapsed,Progress.starParSeconds(s.plan))
    Progress.updateStreak(meta,s.earnedStars)
    if(meta.segment?.index===key)delete meta.segment
    records[key]=Progress.clearRecord(prior,{name:s.level.name,gems:prior?.gems??gems,stars:s.earnedStars,moves,seconds,at:s.finishedAt})
    recordWeek(key)
    if(prior)bank.replayXp+=CONFIG.ads.replayXp
    else {
      bank.earned+=gems;bank.gems+=gems;meta.totalClears++
      if(key===0){
        s.revealAt=s.finishedAt
        const duration=Math.max(0,(s.finishedAt-(firstWinStarted??s.startedAt))/1000)
        const bucket=CONFIG.stars.firstWinBuckets.find(limit=>duration<=limit)
        trackEvent('first_win_seconds',{bucket:bucket===undefined?'over_120':'up_to_'+bucket})
        firstWinStarted=undefined
      }
    }
    Save.commit()
    if(!prior&&friends)friends.postMessage({type:'progress',stage:highestClear()})
    trackEvent('level_win',{level:key+1,moves,seconds,stars:s.earnedStars})
    resultSaved=true
  }
  if(s.status==='lose'&&!s.failureReported){s.failureReported=true;Progress.updateStreak(meta,0);Save.commit();trackEvent('level_fail',{level:s.index+1,remaining:s.remaining})}
  buttons=[]
  if(s.status==='win'&&s.level.landmark&&s.level.stage===19&&!s.chapterRevealDismissed){
    drawChapterReveal(s)
    return
  }
  rect(0,0,W,H,'#39261a99',0)
  rect(36,274,318,s.status==='lose'?287:254,'#fff',22)
  if(s.status==='win')drawFirstReveal(s)
  const nearWin=s.remaining<=Math.max(CONFIG.earlyCampaign.nearWinBlocks,s.total*CONFIG.earlyCampaign.nearWinRatio)
  label(s.revealAt!==undefined?'擦亮了！《熊猫》完成':s.status==='win'?'清扫完成！':nearWin?'差一点！还差 '+s.remaining+' 块':'托盘堵住了',195,306,25,'#282149','center')
  label(s.status==='win'?(s.earnedGems?'通关奖励 '+s.earnedGems+' 颗宝石':'已领取本关通关奖励'):'本局 '+(s.moves||0)+' 步 · 最佳 '+(records[s.index]?.bestMoves??'—'),195,353,14,'#645682','center')
  if(s.status==='lose'&&!nearWin)label('这一局还差 '+s.remaining+' 块，再来一次？',195,379,13,'#645682','center')
  if(s.status==='win'){
    const lit=Math.min(s.earnedStars,1+Math.floor((Date.now()-s.finishedAt)/CONFIG.stars.popMs))
    label('★'.repeat(lit)+'☆'.repeat(3-lit),195,332,18,'#ad7000','center')
    label(s.elapsedSeconds+' 秒 · '+(s.moves||0)+' 步 · 托盘峰值 '+(s.trayPeak||0)+'/'+s.trayLimit,195,380,13,'#50331e','center')
  }
  button(s.index+1>=CONFIG.campaign.segments.firstLevel&&s.status==='lose'?'本段重试':'重试',52,405,88,34,()=>chooseRun(s.index),s.status==='lose'?'#6740d8':'#fff',s.status==='lose'?'#fff':'#282149')
  button('主页',150,405,88,34,()=>{view='home'})
  if(s.status==='win'&&templates[s.index+1]) button('下一关',248,405,88,34,()=>chooseRun(s.index+1),'#6740d8','#fff')
  if(s.status==='win'&&clearCount()>=ftue.albumAfter){
    if(!s.shareExposed){s.shareExposed=true;trackEvent('share_offer',{level:s.index+1})}
    button('分享作品',s.recordedDuration?75:150,491,88,27,shareGame)
    if(s.recordedDuration)button('生成擦亮瞬间',180,491,132,27,()=>shareRecording(s))
  }
  if(s.status==='win'&&s.index+1>=CONFIG.ads.doubleFirstLevel&&adsUnlocked()&&!rewards.doubled) {
    button('翻倍领取 · '+ads.label('double'),52,453,286,32,rewardClick(adPlacement('double','win_settlement'),'翻倍领取',ratio=>settlementBonus(s,ratio),true),'#6740d8','#fff')
  }
  if(s.status==='lose'&&adsUnlocked()&&rewards.rescues<CONFIG.ads.rescuesPerRun&&(meta.rescueDeclines||0)<CONFIG.stars.rescueDeclineLimit) {
    const options=[]
    if(s.tray.length)options.push(['清空托盘','clear'])
    if(checkpoint&&!rewards.rewind)options.push(['回退','rewind'])
    if(s.columns.some(col=>col.length))options.push(['洗牌','shuffle'])
    options.forEach(([title,mode],i)=>button(title,52+i*98,510,88,32,rewardClick(adPlacement('revive','failure_'+mode),title,()=>rescueRun(s,mode)),'#6740d8','#fff'))
  }
  if(s.status==='lose'&&showExtraControls) [1,2,3].forEach((i,j)=>{
    button(names[i],52+j*98,461,88,34,()=>openTool(i),s.tools[i]?'#ffd977':'#ded4c5')
  })
}
function drawChapterReveal(s){
  rect(0,0,W,H,'#e8d6b8',0)
  label(chapterNames[s.level.chapter]+' · 章节完成',195,top+40,24,'#282149','center')
  const progress=Math.min(1,Math.max(0,(Date.now()-s.finishedAt)/ftue.revealMs))
  const area={x:22,y:top+79,w:346,h:H-top-186}
  const art=s.level.art
  picture(art,area.x,area.y,area.w,area.h,[],true)
  ctx.save()
  ctx.beginPath()
  ctx.rect(area.x,area.y,area.w,area.h*progress)
  ctx.clip()
  picture(art,area.x,area.y,area.w,area.h)
  ctx.restore()
  button('查看结算',119,H-88,152,42,()=>{s.chapterRevealDismissed=true},'#6740d8','#fff')
}
function drawFirstReveal(s){
  const progress=Math.max(0,Math.min(1,(Date.now()-s.finishedAt)/ftue.revealMs))
  rect(92,119,206,138,'#ac7648',12)
  const art=(s.level.art??s.level.layers.at(-1))
  const area={x:131,y:127,w:128,h:122}
  picture(art,area.x,area.y,area.w,area.h,[],true)
  ctx.save()
  ctx.beginPath()
  ctx.rect(area.x,area.y,area.w*progress,area.h)
  ctx.clip()
  picture(art,area.x,area.y,area.w,area.h)
  ctx.restore()
  if(progress<1)rect(area.x+area.w*progress-1,area.y,2,area.h,'#fff',0)
}
let observedFrameMs=0, auditedState, sampleFrame
const frameAuditEnabled=()=>native?window.GAME?.wxConfig?.frameAudit===true:window.__frameAudit===true
if(native&&frameAuditEnabled())api.onHide?.(()=>{auditedState=null;sampleFrame=null})
function render(frameTime=Date.now()) {
  if(view!=='circle')closeGameClub()
  if(frameAuditEnabled()){
    const eligible=view==='play'&&state?.index===1019&&state.status==='play'
    if(!eligible){auditedState=null;sampleFrame=null}
    else{
      if(auditedState!==state){auditedState=state;sampleFrame=createFrameAudit()}
      const report=sampleFrame?.(frameTime)
      if(report){
        sampleFrame=null
        const result={...report,cleared:state.total-state.remaining,canvasWidth:canvas.width,boardSurface:boardSurfaceKind||'unknown'}
        if(native)console.log('[gate6-frame-audit]',JSON.stringify(result))
        else window.__frameAuditResult=result
      }
    }
  }
  if(view!=='play')finishRecording(false)
  if(view==='rank'&&weeklyRank&&friends&&Date.now()>=nextWeekCheck){
    nextWeekCheck=Date.now()+60000
    const week=weekProgress()
    if(week.weekKey!==shownWeek){shownWeek=week.weekKey;friends.postMessage({type:'week-open',...week})}
  }
  if(previousFrame!==undefined && frameTime>previousFrame) observedFrameMs=frameTime-previousFrame
  const delta=previousFrame===undefined?0:Math.min(50,Math.max(0,frameTime-previousFrame))
  previousFrame=frameTime
  const auto=view==='play' && !state.columns.some(col=>col.length)
  gameClock+=delta*(auto?20/speed:1)
  const now=gameClock
  if(view==='play' && !toolPrompt && !rewardPrompt && !pendingReward && !effect && trayMayAdvance(state) && now-last>=115/speed && flying.length<40 &&
      (state.remaining>0 || !flying.some(p=>now-p.time<p.duration))) {
    if(!checkpoint&&!rewards.rewind&&state.status==='play'&&state.tray.length===state.trayLimit-2) checkpoint=capture(state)
    const jobs=tick(state,true,flying.filter(p=>p.layer===state.layer&&now-p.time<p.pickup))
    if(Array.isArray(jobs)) state.pending=jobs
    last=now-(now-last>=230/speed?0:(now-last)%(115/speed))
  }
  ctx.setTransform(1,0,0,1,0,0)
  ctx.fillStyle='#e9d4b3'; ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.setTransform(scale,0,0,scale,ox,oy)
  buttons=[]
  if(view==='home') home()
  else if(view==='play') game(now,frameTime)
  else if(view==='album')drawAlbum()
  else if(view==='shop')drawShop()
  else panel()
  if(toolPrompt) {
    const prompt=toolPrompt
    buttons=[]
    rect(0,0,W,H,'#39261a99',0);rect(25,278,340,216,'#fff4db',18)
    if(prompt.difficulty!==undefined){
      const easy=prompt.mode==='easy'
      label(easy?'试试轻松模式？':'试试挑战模式？',195,318,22,'#50331e','center')
      label(easy?'额外 1 格托盘，最高 1 星':'增加一种颜色，首通宝石 ×1.5',195,350,14,'#50331e','center')
      const go=mode=>{
        meta.lossRun=0;meta.threeRun=0;Save.commit()
        if(meta.segment?.index===prompt.difficulty){
          resumeSegment(prompt.difficulty)
          if(mode==='easy'){
            state.mode='easy';state.trayLimit++;saveSegment(state)
          }
          return
        }
        launch(mode==='challenge'?prompt.alternate:templates[prompt.difficulty],prompt.difficulty,mode)
      }
      button('普通模式',48,393,144,35,()=>go(null))
      button(easy?'轻松模式':'挑战模式',198,393,144,35,()=>go(prompt.mode),'#ffd977')
    } else if(prompt.skipChapter!==undefined){
      label('开启下一章首关',195,318,22,'#50331e','center')
      label('需要 '+levelUnlockCost(prompt.skipChapter)+' 枚宝石',195,350,14,'#50331e','center')
      button('确认开启',112,393,166,35,()=>{toolPrompt=null;buyNextChapter(prompt.skipChapter)},'#ffd977')
    } else if(prompt.globalSpeed || prompt.speedPurchase){
      label('全局提速',195,318,22,'#50331e','center')
      label('钻石 '+balance()+' 枚 · 默认 '+globalSpeed()+' 倍速',195,350,14,'#50331e','center')
      if(prompt.speedPurchase){
        const multiplier=prompt.speedPurchase
        button('消耗 '+globalSpeedPrices[multiplier]+' 枚解锁 '+multiplier+' 倍速',75,393,240,35,()=>{
          toolPrompt=null;buyGlobalSpeed(multiplier)
        },'#ffd977')
      } else [2,4].forEach((multiplier,i)=>{
        const owned=globalSpeed()>=multiplier
        button(multiplier+' 倍速 · '+(owned?'已解锁':globalSpeedPrices[multiplier]+' 枚'),48+i*150,393,144,35,()=>{
          if(!owned)toolPrompt={speedPurchase:multiplier}
        },owned?'#e0d2bd':'#ffd977')
      })
    } else if(prompt.levelSpeed) {
      label('切换搬运速度',195,318,22,'#50331e','center')
      label('本关当前 '+speed+' 倍速',195,350,14,'#50331e','center')
      const eligible=rewards.speedCap===1?2:4
      ;[1,2,4].forEach((multiplier,i)=>{
        const owned=multiplier<=rewards.speedCap
        const offer=!owned&&multiplier===eligible&&adsUnlocked()?adPlacement('default','level_speed_'+multiplier,prompt):null
        button(multiplier+' 倍速'+(owned?'':offer?' · '+ads.label(offer.slot):' · 未解锁'),44+i*101,393,96,35,()=>{
          if(owned){setLevelSpeed(multiplier);saveSegmentTools(state);toolPrompt=null;return}
          if(!offer)return
          toolPrompt=null
          rewardClick(offer,'解锁 '+multiplier+' 倍速',()=>{rewards.speedCap=multiplier;setLevelSpeed(multiplier);saveSegmentTools(state)})()
        },speed===multiplier?'#ffd977':'#fff')
      })
    } else {
      const cost=toolGemCosts[prompt.index]
      label('解锁'+prompt.name,195,318,21,'#50331e','center')
      label(prompt.blocked?'暂无可用来替换的色块':'持有 '+balance()+' 宝石',195,353,14,'#50331e','center')
      if(adsUnlocked()&&!prompt.blocked){
        const offer=adPlacement('powerup','level_tool_'+prompt.index,prompt)
        button(ads.label(offer.slot),45,389,96,35,()=>{
          toolPrompt=null;rewardClick(offer,'使用'+prompt.name,prompt.apply)()
        },'#ffd977')
      }
      button('消耗 '+cost+' 宝石',147,389,96,35,()=>{
        if(prompt.blocked)return
        toolPrompt=null
        if(spend(cost))prompt.apply()
        else message('宝石不足，需要 '+cost+' 颗')
      },prompt.blocked?'#ded4c5':'#ffd977')
    }
    button('返回',145,443,100,29,()=>{toolPrompt=null})
  }
  if(rewardPrompt || pendingReward){
    buttons=[]
    rect(0,0,W,H,'#39261a99',0)
    rect(34,293,322,149,'#fff4db',18)
    label(rewardPrompt?.name||'正在播放广告',195,328,18,'#50331e','center')
    label(api.previewReward?'浏览器试玩 · 模拟广告奖励':rewardPrompt&&ads.label(rewardPrompt.slot)!=='观看广告'?'确认领取奖励':'完整观看激励广告后领取',195,358,13,'#50331e','center')
    if(rewardPrompt) {
      const prompt=rewardPrompt
      adFunnel.once(prompt,'ad_prompt',prompt.details)
      const variantB=prompt.details.mode==='video'&&adFunnel.variant==='B'
      button(variantB?'稍后':'取消',56,387,109,34,()=>{
        adFunnel.emit('ad_decline',prompt.details)
        if(prompt.slot==='revive')rejectRescue()
        rewardPrompt=null
      })
      button(variantB?'看完领取':ads.label(prompt.slot),214,387,119,34,watchReward,'#6740d8','#fff')
    }
  }
  if(view==='play'&&state.status!=='play'&&!picking&&notice&&Date.now()<notice.until&&!toolPrompt&&!rewardPrompt&&!pendingReward) {
    rect(48,535,294,31,'#39281dee',8)
    label(notice.message,195,551,13,'#fff','center')
  }
  requestAnimationFrame(render)
}
api.onTouchEnd(e=>{
  playMusic()
  const p=e.changedTouches[0], x=(p.clientX*pixelRatio-ox)/scale,y=(p.clientY*pixelRatio-oy)/scale
  const target=buttons.findLast(b=>x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h)
  if(!target)return
  handlingPlayerClick=true
  try {target.fn(x,y)} finally {handlingPlayerClick=false}
})
requestAnimationFrame(render)









const initialChallenge=native?api.getLaunchOptionsSync?.()?.query?.c:new URLSearchParams(window.location?.search||'').get('c')
const arrivedViaChallenge=openFriendChallenge(initialChallenge)
if(!meta.growthSeen){
  const firstVisit=!ftueSave.done&&!clearCount()
  meta.growthSeen=true;Save.commit()
  if(firstVisit)trackEvent('growth_new_open',{source:arrivedViaChallenge?'challenge':'other'})
}
let lastIncomingChallenge=initialChallenge
api.onShow?.(options=>{
  const next=options?.query?.c
  if(next!==lastIncomingChallenge)openFriendChallenge(next)
  lastIncomingChallenge=next
})
if(!native){
  window.addEventListener('keydown',event=>{if(event.key==='Enter'&&view==='home'){launch(templates[0],0);speed=4}})
  window.__gameState=()=>({
    phase:view!=='play'?'title':state.status==='win'?'won':state.status==='lose'?'lost':'playing',
    score:state?state.total-state.remaining:0,
    hearts:state?state.trayLimit-state.tray.length:5,fps:observedFrameMs?1000/observedFrameMs:0,hero:{x:195,y:480},pickups:[],enemies:[],world:{w:390,h:780}
  })
  window.__autoplay=()=>{
    if(view==='home'){launch(templates[0],0);speed=4;return}
    if(view==='play'&&state.status==='play'&&!state.tray.length){
      const next=state.plan.find(r=>r.n>0)
      const col=state.columns.findIndex(q=>q[0]===next)
      if(col>=0)send(state,col)
    }
  }
}
})();












