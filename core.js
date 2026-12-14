const CONFIG = require('./js/config')
const early=CONFIG.earlyCampaign
const palette = {
  K:['黑','#241c32'], R:['红','#ed414e'], O:['橙','#ff8b32'],
  Y:['黄','#ffd932'], G:['绿','#3eb84e'], C:['青','#21d1cf'],
  B:['蓝','#3768ed'], P:['紫','#a15ae4'], W:['白','#fff9ec'],
  A:['灰','#9298a8'], N:['棕','#945029']
}
const chapterNames='动物园 夜市 礼物工坊 海洋馆 花园 森林 农场 果园 甜品屋 玩具店 游乐园 太空港 海岛 雪国 沙漠 雨林 山野 湖畔 巴士站 火车站 港口 飞机场 机器人馆 恐龙谷 昆虫王国 蘑菇林 云端城堡 魔法铺 古堡 宝石洞 音乐厅 运动场 文具店 旧书摊 咖啡馆 早餐铺 冰品站 面包房 节日广场 灯笼街 秋日集市 彩虹谷 极光镇 灯塔湾 珊瑚礁 深海站 未来都市 工具仓 时间博物馆 星环基地 银河庆典'.split(' ')
const subjects=[
  '熊猫 狐狸 小兔 老虎 狮子 小象 长颈鹿 斑马 河马 犀牛 考拉 松鼠 猴子 小鹿 棕熊 海豹 企鹅 孔雀 羊驼 大猩猩',
  '糖葫芦 章鱼烧 烤玉米 馄饨 板栗 热狗 肉串 豆花 关东煮 可丽饼 鲷鱼烧 饺子 炸虾 炒面 小笼包 烤红薯 饭团 凉粉 丸子 奶茶',
  '铃铛 缎带 花结 糖罐 八音盒 玩偶 风车 纸星 折扇 玩具车 雪花球 怀表 徽章 小灯 彩球 宝石 积木 纸船 摇铃 礼盒'
].map(s=>s.split(' '))
const chapterMotifs='萌兽 小吃 礼盒 水母 花束 松果 麦穗 果篮 蛋糕 积木 摩天轮 火箭 贝壳 雪人 仙人掌 巨叶 山峰 小舟 公共汽车 蒸汽列车 帆船 飞机 机械臂 恐龙 蝴蝶 彩菇 云堡 法杖 城门 晶石 音符 奖杯 铅笔 书册 咖啡杯 煎蛋 冰棒 面包 花灯 灯笼 枫叶 彩虹 雪晶 灯塔 珊瑚 潜艇 飞车 扳手 沙漏 卫星 星冠'.split(' ')
const variants='初晴 微光 晴空 朝霞 彩绘 薄荷 蜜糖 青柠 枫红 金边 流星 月影 琉璃 海蓝 琥珀 紫晶 雪绒 暮色 银辉 极光'.split(' ')
const dimensions=new Map()
for(let h=12;h<=85;h++)for(let w=h;w<=Math.min(110,h*1.6);w++){
  const area=w*h
  const old=dimensions.get(area)
  if(area>=256 && (!old || w/h<old[0]/old[1])) dimensions.set(area,[w,h])
}
const sizes=[...dimensions].sort(([a],[b])=>a-b).slice(0,1020).map(([,size])=>size)
// Ordinary levels 181–500 above 180 picks in the a60e83b proof table.
const compactMidLevels=new Set([
  271,275,276,291,293,295,296,310,311,313,314,316,326,331,332,334,335,336,
  346,350,351,352,353,355,356,370,371,373,374,375,376,386,389,390,391,392,
  393,394,395,396,397,401,406,407,409,410,411,412,413,414,415,416,419,421,
  427,430,431,432,433,434,435,436,437,439,440,446,448,449,450,451,452,453,
  454,455,456,457,458,460,461,463,466,467,469,470,471,472,473,474,475,476,
  478,479,481,485,486,487,488,490,491,492,493,494,495,496,497,499,500
])
function compactSize(width,height){
  const w=Math.min(width,27)
  return [w,Math.round(height*w/width)]
}
const contentUpdated=index=>index>=61&&index!==200&&index!==500
function originalLevel(index,fullSize=false){
  const [width,height]=sizes[index]
  const shorten=!fullSize&&(compactMidLevels.has(index+1)||index>=500)
  const [w,h]=index===0?[early.firstBoard[0].length,early.firstBoard.length]:shorten
    ?compactSize(width,height):[width,height]
  const chapter=Math.floor(index/20), stage=index%20
  const stars=Math.min(5,1+Math.floor(chapter/13)+Number(stage>=5)+Number(stage>=9&&stage<=15))
  const name=subjects[chapter]?.[stage] || variants[stage]+chapterMotifs[chapter]
  const gift=index<early.last?index+1>=early.wrap:chapter>=2
  let layers
  return {name,chapter,stage,stars,gift,width:w,height:h,difficulty:['入门','简单','困难','挑战','地狱'][stars-1],
    get layers(){return layers ||= levelLayers(w,h,chapter,stage,gift,index)}}
}
const priorLevels=sizes.map((_,index)=>originalLevel(index))
const templates=priorLevels.map((prior,index)=>{
  if(!contentUpdated(index))return prior
  const [width,height]=compactSize(...sizes[index])
  const {name,chapter,stage,stars,gift,difficulty}=prior
  const landmark=stage%10===9
  let art,layers
  const originalArt=()=>art ||= makeLayers(width,height,chapter,stage,gift,landmark)
  return {name,chapter,stage,stars,gift,difficulty,width,height,landmark,
    ...(index>=300?{tray:6}:{}),
    get art(){return originalArt().at(-1)},
    get layers(){return layers ||= limitColors(originalArt(),index<300?7:8)}}
})
function legacyLevel(index){
  return originalLevel(index,true)
}
function checkpointLevel(index,snapshot){
  const challenge=level=>snapshot.mode==='challenge'?challengeLevel(level)||level:level
  const current=templates[index]
  const fits=level=>snapshot.board.length===level.height&&snapshot.board[0]?.length===level.width
  if(contentUpdated(index)&&snapshot.segmentMoves&&fits(current)){
    const effective=challenge(current)
    const plan=start(effective,index).plan
    if(plan.length===snapshot.plan.length&&plan.every((robot,i)=>robot.c===snapshot.plan[i].c))return effective
  }
  const prior=priorLevels[index]
  const priorMoveSegments=index>=500||compactMidLevels.has(index+1)
  return challenge(priorMoveSegments&&(!snapshot.segmentMoves||!fits(prior))?legacyLevel(index):prior)
}
function segmentDue(s){
  const segment=s.segment||0
  if(s.segmentMoves)return (s.moves||0)>=s.segmentMoves[segment]
  return (s.total-s.remaining)/s.total>=CONFIG.campaign.segments.fractions[segment]
}
function usesMoveSegments(index){return contentUpdated(index)||index>=500||compactMidLevels.has(index+1)}
function levelLayers(w,h,chapter,stage,gift,index){
  if(index===0)return [early.firstBoard.map(row=>Array.from(row,c=>c==='.'?null:c))]
  const layers=makeLayers(w,h,chapter,stage,gift)
  if(index>=early.last)return layers
  if(index+1===early.wrap){
    const limit=Math.floor(w*h*early.firstWrapRatio)
    const wrappingColor=layers[0].flat().find(Boolean)
    layers[0]=layers[0].map((row,y)=>row.map((_,x)=>y*w+x<limit?wrappingColor:null))
  }
  const budget=early.colorBands.find(([last])=>index+1<=last)[1]
  return limitColors(layers,budget)
}
function limitColors(layers,budget){
  const frequency=new Map()
  for(const color of layers.flat(2))if(color)frequency.set(color,(frequency.get(color)||0)+1)
  const colors=[...frequency.keys()].sort((a,b)=>(b==='K')-(a==='K')||frequency.get(b)-frequency.get(a))
  if(colors.length<=budget)return layers
  const rgb=color=>palette[color][1].slice(1).match(/../g).map(channel=>parseInt(channel,16))
  const paletteRgb=Object.fromEntries(colors.map(color=>[color,rgb(color)]))
  const distance=(a,b)=>paletteRgb[a].reduce((sum,channel,i)=>sum+(channel-paletteRgb[b][i])**2,0)
  const retained=colors.slice(0,budget)
  const aliases=Object.fromEntries(colors.slice(budget).map(color=>[color,retained.reduce((best,next)=>distance(color,next)<distance(color,best)?next:best)]))
  return layers.map(grid=>grid.map(row=>row.map(color=>aliases[color]??color)))
}
function makeLayers(w,h,chapter,stage,gift,landmark=false) {
  const colors=['R','O','Y','G','C','B','P','N','W']
  const shade=i=>colors[(i+chapter+stage)%colors.length]
  const motif=chapter<3?chapter:(chapter*7)%10
  const shape=(x,y)=>{
    const ax=Math.abs(x), ay=Math.abs(y)
    if(motif===0) {
      const head=x*x+(y-.09)**2<.45
      if([1,3,5,6,13,19].includes(stage))return head || (ax>.23 && ax<.69 && y<-.28 && y>-.87+Math.abs(ax-.46)*2)
      if([2,8,12,18].includes(stage))return head || (ax-.25)**2*8+(y+.59)**2<.19
      if(stage===4||stage===17)return Math.hypot(x,y)<.65+.13*Math.cos(Math.atan2(y,x)*8)
      if(stage===16)return (x/.56)**2+((y-.07)/.77)**2<1 || (ax-.54)**2+(y-.25)**2<.10
      return head || (ax-(.36+.06*(stage%3)))**2+(y+.53)**2<.105
    }
    if(motif===1) {
      if([0,5,6,18].includes(stage))return ax<.55 && [-.48,-.12,.24].some(c=>x*x+(y-c)**2<.16) || ax<.08&&y>.3&&y<.84
      if([3,7,8,13,17,19].includes(stage))return ax<.68-y*.27&&y>-.45&&y<.70 || x*x+(y+.52)**2<.24
      if([9,11,15,16].includes(stage))return ax*.88+ay<.78
      return (ax<.66 && ay<.45+.10*Math.cos(x*6+stage)) || (stage%3===0 && ax+ay<.92)
    }
    if(motif===2) return ax<.62 && y>-.42 && y<.62 || (ax-.24)**2+(y+.52)**2<.065
    if(motif===3) return x*x*1.1+y*y<.55 || ax<.12 && y<.82
    if(motif===4) return ax+ay<.87 || ax<.7 && y>.25 && y<.58
    if(motif===5) return Math.hypot(x,y)<.66+.15*Math.cos(Math.atan2(y,x)*(4+stage%3))
    if(motif===6) return ax<.72 && ay<.47 || ax<.28 && ay<.75
    if(motif===7) return ax<(.74-.48*Math.abs(y+.22)) && ay<.7
    if(motif===8) return x*x+y*y<.58 && (x+.38)**2+(y+.10)**2>.18
    return ax<.59 && y>-.65+ax*.8 && y<.66 || Math.abs(ax-.52)+ay<.39
  }
  const board=Array.from({length:h},(_,y)=>Array.from({length:w},(_,x)=>{
    const px=2*(x+.5)/w-1, py=2*(y+.5)/h-1
    if(!shape(px,py)){
      if([[2/w,0],[-2/w,0],[0,2/h],[0,-2/h]].some(([dx,dy])=>shape(px+dx,py+dy)))return 'K'
      if(landmark&&Math.abs(Math.abs(px)*.75+Math.abs(py)-1.23)<.075)return shade(4)
      const stripe=[Math.floor(Math.hypot(px,py)*8),Math.floor(x/3)+Math.floor(y/4),Math.floor((x+y)/3),Math.floor((x-y+h)/3),Math.floor((y+2*Math.sin(x*.6))/3)][(chapter+stage)%5]
      return shade(stripe%2)
    }
    if(chapter===0 && py>-.18 && py<.04 && Math.abs(Math.abs(px)-.24)<.14)return 'K'
    if(chapter===0 && stage===0) {
      if(py<-.36&&Math.abs(px)>.29)return 'K'
      if(py>.34&&py<.54&&Math.abs(px)>.23)return px<0?'R':'O'
      if(py>.55)return 'Y'
      if(Math.abs(px)>.45&&py>-.16)return 'G'
      return Math.abs(px)<.12&&py>.02&&py<.24?'K':'W'
    }
    if(chapter===0 && py>.08 && py<.43 && Math.abs(px)<.29)return Math.abs(px)<.10&&py<.23?'K':'W'
    const band=Math.floor((py+.84)*5)
    return shade(2+(band+Math.floor((px+1)*3.8)*(stage%3))%7)
  }))
  if(!gift)return [board]
  const wrap=board.map((row,y)=>row.map((_,x)=>{
    const px=2*(x+.5)/w-1,py=2*(y+.5)/h-1
    if(stage%5!==0 && ((stage%2===0?px+py*.45>-0.35:Math.abs(px)<.73 && Math.abs(py)<.75)===false))return null
    if(Math.abs(x-(w-1)/2)<1.25 || Math.abs(y-(h-1)/2)<1.25)return 'Y'
    return [shade(3),shade(5),shade(7)][Math.floor((x+y)/3)%3]
  }))
  return [wrap,board]
}
const wrapping=c=>c?.[0]==='~'
const pigment=c=>wrapping(c)?c[1]:c
const brushes=new Map()
function exposed(board, color, reserved=[], opened=null, surface=wrapping(color)) {
  const h = board.length, w = board[0].length
  const stride=w+2,size=stride*(h+2),edge=[]
  if(!brushes.has(size))brushes.set(size,[new Int32Array(size),new Int32Array(size),new Int32Array(size)])
  const [seen,queue,parent]=brushes.get(size)
  seen.fill(0)
  const first=(h+1)*stride+Math.floor((w-1)/2)+1
  let length=1
  queue[0]=first;parent[first]=-1;seen[first]=1
  for(let i=0;i<length;i++) {
    const at=queue[i],x=at%stride-1,y=Math.floor(at/stride)-1
    const c = board[y]?.[x]
    if(c && surface===wrapping(c)) {
      if(!color) edge.push({x,y,c})
      else if(c===color && !reserved.some(tile=>tile.x===x&&tile.y===y)) {
        const path=[]
        for(let p=parent[at];p>=0;p=parent[p])path.push({x:p%stride-1,y:Math.floor(p/stride)-1})
        return {x,y,c,path:path.reverse()}
      }
    }
    if(c && (wrapping(c)||!surface&&!opened?.has(y*w+x)))continue
    const up=at-stride,down=at+stride
    if(y>=0&&!seen[up]){seen[up]=1;parent[up]=at;queue[length++]=up}
    if(x>=0&&!seen[at-1]){seen[at-1]=1;parent[at-1]=at;queue[length++]=at-1}
    if(x<w&&!seen[at+1]){seen[at+1]=1;parent[at+1]=at;queue[length++]=at+1}
    if(y<h&&!seen[down]){seen[down]=1;parent[down]=at;queue[length++]=down}
  }
  return color?undefined:edge
}
function frontier(board,opened,under) {
  const plain=exposed(board,null,[],opened)
  if(!under)return plain
  return plain.concat(exposed(board,null,[],opened,true))
}
const tileId=(x,y)=>x+','+y
function iceTiles(board,index) {
  const ice=new Set()
  if(index+1===early.lock||index+1===early.wrap)return ice
  if(index>=(index<early.last?early.ice-1:20))
    board.forEach((row,y)=>row.forEach((c,x)=>{
      if(c&&x>0&&y>0&&(x*11+y*17+index*3)%31===0)ice.add(tileId(x,y))
    }))
  return index+1===early.ice?new Set([...ice].slice(0,early.firstIceCount)):ice
}
function hit(board,ice,p,under,opened) {
  if(wrapping(p.c)){
    board[p.y][p.x]=under[p.y][p.x]
    opened.add(p.y*board[0].length+p.x)
    return
  }
  const key=tileId(p.x,p.y)
  if(ice.delete(key)){p.chip=true;return}
  board[p.y][p.x]=null
}
function robots(board, index, stars=1, frozen=new Set(), under=null) {
  const copy = board.map(row => row.slice()), plan = [], steps=[]
  const ice=new Set(frozen)
  const opened=new Set()
  const total=count(copy)+copy.reduce((n,row)=>n+row.filter(wrapping).length,0)
  const hardOpening=index<80||index%3!==2
  let cleared=0
  let edge
  while ((edge = frontier(copy,opened,under)).length) {
    const previous=plan[plan.length-1]?.c
    const c=(edge.find(p=>wrapping(p.c)!==wrapping(previous)&&p.c!==previous)||edge.find(p=>p.c!==previous)||edge[0]).c
    const targets=[]
    let n = 0
    const period=cleared/total
    const regularLimit=index>0&&index<60
      ?Math.max(5,16-(index%5)*2-stars*2-Math.round(12*period*(1-period)*stars))
      :Math.max(9,44-stars*3-Math.round(23*period*(1-period)*stars))
    const limit=hardOpening&&period<.27?Math.min(regularLimit,12):regularLimit
    while (n < limit) {
      const p = exposed(copy,c,[],opened)
      if (!p) break
      hit(copy,ice,p,under,opened)
      targets.push(p)
      n++
      if(!p.chip)cleared++
    }
    plan.push({c,n,wrap:wrapping(c),ordinal:plan.length})
    steps.push(targets)
  }
  const openingColors=new Set(frontier(board,new Set(),under).map(p=>p.c))
  const opening=plan.filter(r=>r.ordinal>1&&!openingColors.has(r.c)).slice(0,hardOpening?13:3)
  if(opening.length>=(hardOpening?5:3)) {
    plan.openingEnd=opening.at(-1).ordinal
    plan.openingLanes=hardOpening?3:1
    opening.forEach((robot,i)=>{robot.openingLane=(i+index)%plan.openingLanes})
  }
  if(index>=(index<early.last?early.pair-1:5)) {
    const interval=8-stars
    const remaining=board.map(row=>row.slice())
    const remainingIce=new Set(frozen)
    const remainingOpen=new Set()
    let nextPair=Math.max(4,(plan.openingEnd??-1)+1)
    for(let i=0;i<plan.length;i++) {
      if(i>=nextPair&&i+1<plan.length&&pairPreservesOrder(remaining,remainingIce,under,remainingOpen,plan.slice(i,i+2),steps.slice(i,i+2))) {
        plan[i].pair=i
        plan[i+1].pair=i
        plan[i].first=true
        nextPair=i+interval+2
      }
      for(const p of steps[i])hit(remaining,remainingIce,{...p},under,remainingOpen)
    }
  }
  if(index+1!==early.wrap&&index>=(index<early.last?early.lock-1:10)&&plan.length>=8) {
    const cut=Math.floor(plan.length*.4)
    const early=new Set(steps.slice(0,cut).flat().filter(p=>!p.chip&&!wrapping(p.c)).map(p=>tileId(p.x,p.y)))
    const keys=steps.slice(0,cut).flat().filter(({x,y,chip,c})=>!chip && !wrapping(c) && x>0 && y>0 && x<board[0].length-1 && y<board.length-1 &&
      [[0,0],[1,0],[-1,0],[0,1],[0,-1]].every(([dx,dy])=>early.has(tileId(x+dx,y+dy))))
    const locked=plan.slice(cut+1).filter(r=>!r.pair&&r.openingLane===undefined)
    if(keys.length&&locked.length) {
      const {x,y}=keys[(index*13)%keys.length]
      plan.key={x,y}
      locked[(index*7)%locked.length].locked=true
    }
  }
  const boardAtJunction=board.map(row=>row.slice()),iceAtJunction=new Set(frozen),openedAtJunction=new Set()
  const introductoryChallenge=index>0&&index<60
  let strongest=null
  function measureJunction(i,at,opened) {
      if(plan[i].pair)return
      const visible=frontier(at,opened,under)
      const counts=new Map()
      for(const {c} of visible)counts.set(c,(counts.get(c)||0)+1)
      const options=plan.slice(i+2,i+8+stars*8+(introductoryChallenge?16:0)).filter(r=>!r.pair&&!r.locked)
      const exposure=r=>(counts.get(r.c)||0)/r.n
      const blocked=options.filter(r=>!counts.has(r.c))
      const pressure=blocked.length*3+options.filter(r=>exposure(r)<.5).length
      if(options.length&&(!strongest||pressure>strongest.pressure)) {
        const limit=introductoryChallenge?8:index<3?2:stars===1?4:6
        const preferred=blocked.length>=2?blocked:options.sort((a,b)=>exposure(a)-exposure(b))
        strongest={pivot:i,pressure,decoys:preferred.slice(0,limit).sort((a,b)=>a.ordinal-b.ordinal)}
      }
  }
  for(let i=0;i<plan.length;i++){
    const fraction=i/plan.length
    if(fraction>=(introductoryChallenge ? .16 : .24)&&fraction<=.67&&i%Math.max(1,Math.floor(plan.length/20))===0) {
      measureJunction(i,boardAtJunction,openedAtJunction)
    }
    for(const p of steps[i])hit(boardAtJunction,iceAtJunction,{...p},under,openedAtJunction)
  }
  if(!strongest) {
    const at=board.map(row=>row.slice()),ice=new Set(frozen),opened=new Set()
    const middle=Math.floor(plan.length*.35)
    for(let i=0;i<Math.floor(plan.length*.76)&&!strongest;i++){
      if(i>=middle)measureJunction(i,at,opened)
      for(const p of steps[i])hit(at,ice,{...p},under,opened)
    }
  }
  if(strongest){
    plan.junction=strongest.pivot
    const sameColumnChallenge=index>0&&index<120
    const firstLane=index%2
    const trapLength=Math.ceil(strongest.decoys.length/2)
    strongest.decoys.forEach((r,i)=>{
      r.detour=sameColumnChallenge?(firstLane+Number(i>=trapLength))%2:i%2
    })
  }
  if(plan.openingEnd!==undefined){
    if(strongest&&strongest.pivot<=plan.openingEnd) {
      for(const robot of plan)delete robot.detour
      plan.junction=0
    }
    plan.junction??=0
  }
  return plan
}
function pairPreservesOrder(board,frozen,under,opened,robots,steps) {
  const copy=board.map(row=>row.slice())
  const ice=new Set(frozen)
  const surface=new Set(opened)
  const id=p=>tileId(p.x,p.y)+p.c+(p.chip?'i':'')
  const allowed=new Set(steps.flat().map(id))
  const counts=robots.map(r=>r.n)
  while(counts.some(n=>n>0)) {
    const round=[]
    robots.forEach(({c},i)=>{
      if(!counts[i])return
      const p=exposed(copy,c,round,surface)
      if(p) {round.push(p);counts[i]--}
    })
    if(!round.length)return false
    for(const p of round) {
      hit(copy,ice,p,under,surface)
      if(!allowed.delete(id(p)))return false
    }
  }
  return !allowed.size
}
const count = board => board.flat().filter(Boolean).length
function start(level, index) {
  const s = {level,index,layer:0,tools:[1,1,1,1],limit:4,treasure:0,status:'play',removed:[]}
  load(s)
  if(usesMoveSegments(index)){
    const picks=s.plan.filter(r=>!r.pair||r.first).length
    s.segmentMoves=[1,2,3].map(part=>Math.ceil(picks*part/4))
  }
  const {base,sixAt,sevenAt}=CONFIG.campaign.tray
  const colors=new Set(level.layers.flat(2).filter(Boolean)).size
  s.trayLimit=level.tray??base+Number(colors>=sixAt)+Number(colors>=sevenAt)
  return s
}
function challengeLevel(level){
  const layers=level.layers
  const used=new Set(layers.flat(2).filter(Boolean))
  const added=Object.keys(palette).find(c=>!used.has(c))
  if(!added)return null
  const board=layers.at(-1)
  const colors=new Map()
  for(const color of board.flat())if(color)colors.set(color,(colors.get(color)||0)+1)
  const replace=[...colors].filter(([c,n])=>c!=='K'&&n>1).sort((a,b)=>b[1]-a[1])[0]?.[0]
  if(!replace)return null
  let seen=0
  const tinted=board.map(row=>row.map(c=>c===replace&&++seen%4===0?added:c))
  if(!tinted.some(row=>row.includes(added)))return null
  return {...level,layers:[...layers.slice(0,-1),tinted]}
}
function load(s) {
  const image=s.level.layers.at(-1)
  s.under=s.level.gift?image:null
  s.board=image.map((row,y)=>row.map((c,x)=>{
    const wrapper=s.under?s.level.layers[0][y][x]:null
    return wrapper?'~'+wrapper:c
  }))
  s.opened=new Set()
  s.covered=s.board.reduce((n,row)=>n+row.filter(wrapping).length,0)
  s.remaining=count(s.board)+s.covered
  s.total=s.remaining
  const colored = image.flatMap((row,y) => row.flatMap((c,x) => c && c !== 'K' ? [{x,y}] : []))
  s.gem = colored[Math.floor(colored.length / 2)]
  s.ice=iceTiles(image,s.index)
  if(s.level.tutorial){
    const {seed,colorRows,size,padding}=s.level.tutorial
    const width=size-padding*2
    s.columns=Array.from({length:s.limit},()=>[])
    s.tutorial={order:[],picks:0}
    s.plan=colorRows.map((c,ordinal)=>{
      const column=(seed+ordinal)%s.limit
      const robot={c,n:width,ordinal}
      s.columns[column].push(robot)
      s.tutorial.order.push(column)
      return robot
    })
    s.gem=null
    s.tray=[]
    return
  }
  s.plan = robots(s.board,s.index,s.level.stars,s.ice,s.under)
  s.junction=s.plan.junction
  s.openingEnd=s.plan.openingEnd
  s.openingLanes=s.plan.openingLanes
  s.key=s.plan.key
  s.keyFlight=null
  arrange(s,s.plan)
  s.tray = []
}
function arrange(s,robots) {
  s.columns = Array.from({length:s.limit},()=>[])
  const compact=s.index>0&&s.index<60
  const ranks=Math.min(3,Math.max(1,s.level.stars))
  const junction=s.junction
  const detours=robots.filter(r=>r.detour!==undefined)
  const endDetour=detours.at(-1)?.ordinal??-1
  const endOpening=robots.some(r=>r.openingLane!==undefined)?s.openingEnd:-1
  let column=0
  for(let i=0;i<robots.length;i++) {
    const robot=robots[i]
    const duringOpening=robot.ordinal<=endOpening
    if(duringOpening&&robot.openingLane!==undefined) {
      s.columns[s.limit-s.openingLanes+robot.openingLane].push(robot)
      continue
    }
    const atJunction=robot.ordinal>=junction&&robot.ordinal<=endDetour
    const available=duringOpening?s.limit-s.openingLanes:atJunction?s.limit-2:s.limit
    if(atJunction&&robot.detour!==undefined) {
      s.columns[s.limit-2+robot.detour].push(robot)
      continue
    }
    column%=available
    if(robot.pair&&robot.first&&robots[i+1]?.pair===robot.pair) {
      column=Math.min(column,available-2)
      if(compact)for(let j=0;j<available-1;j++){
        if(s.columns[j].length+s.columns[j+1].length<s.columns[column].length+s.columns[column+1].length)column=j
      }
      s.columns[column].push(robot)
      s.columns[column+1].push(robots[++i])
      column=(column+2)%available
    } else {
      if(compact)for(let j=0;j<available;j++){
        if(s.columns[j].length<s.columns[column].length)column=j
      }
      s.columns[column].push(robot)
      const segment=i/robots.length
      const pivot=segment>.22&&segment<.75
      if(!(pivot&&(i+s.index)%7<ranks)) column=(column+1)%available
    }
  }
}
function remove(s,p) {
  s.removed.push({x:p.x,y:p.y,c:p.c,layer:s.layer})
  s.remaining--
  if(wrapping(p.c)){
    s.covered--
    s.board[p.y][p.x]=s.under[p.y][p.x]
    s.opened.add(p.y*s.board[0].length+p.x)
    return
  }
  s.board[p.y][p.x] = null
  if (s.gem?.x === p.x && s.gem.y === p.y) { s.treasure++; s.gem = null }
}
function releaseTray(s) {
  const busy=new Set(s.tray.filter(r=>r.n>0&&r.pair).map(r=>r.pair))
  s.tray=s.tray.filter(r=>r.n>0||busy.has(r.pair))
}
function unlock(s,inTransit=[]) {
  if(!s.key)return
  const {x,y}=s.key
  const around=[[0,0],[-1,0],[1,0],[0,-1],[0,1]]
  if(around.some(([dx,dy])=>s.board[y+dy]?.[x+dx]||inTransit.some(p=>p.x===x+dx&&p.y===y+dy)))return
  const locked=s.plan.find(r=>r.locked)
  if(locked) {
    locked.locked=false
    s.keyFlight={x,y,col:s.columns.findIndex(col=>col.includes(locked)),row:s.columns.find(col=>col.includes(locked))?.indexOf(locked)||0}
  }
  s.key=null
}
function tick(s,batch=false,inTransit=[]) {
  if (s.status !== 'play') return
  unlock(s,inTransit)
  if (!s.remaining) {
    s.status = 'win'
    return true
  }
  const jobs=[]
  const visible=inTransit.length?s.board.map(row=>row.slice()):s.board
  for(const tile of inTransit) visible[tile.y][tile.x]=tile.c
  for (let i = 0; i < s.tray.length; i++) {
    const robot = s.tray[i]
    if(!robot.n)continue
    const p = exposed(visible,robot.c,[...inTransit,...jobs],s.opened)
    if (p) jobs.push({...p,slot:i})
    if(p && !batch) break
  }
  if(jobs.length) {
    for(const job of jobs) {
      if(!wrapping(job.c)&&s.ice.delete(tileId(job.x,job.y)))job.chip=true
      else remove(s,job)
      s.tray[job.slot].n--
    }
    releaseTray(s)
    return batch?jobs:jobs[0]
  }
  if(inTransit.length) return
  const heads=s.columns.filter(col=>col.length&&!col[0].locked)
  if (s.tray.length >= s.trayLimit || !heads.length ||
      (heads.every(col=>col[0].pair) && (s.tray.length===s.trayLimit-1 || !s.columns.some((_,i)=>partner(s,i)>=0)))) s.status = 'lose'
}
function difficultyCurve(s) {
  const profile=Array.from({length:9},()=>({sum:0,n:0}))
  const total=s.plan.reduce((n,r)=>n+r.n,0)
  let removed=0
  for(const robot of s.plan) {
    const bucket=profile[Math.min(8,Math.floor(removed/total*9))]
    bucket.sum+=1/(1+robot.n/8)+(robot.pair?.25:0)+(robot.wrap?.15:0)
    bucket.n++
    removed+=robot.n
  }
  return profile.map(({sum,n},i)=>{
    const t=i/8
    return .1+(n?sum/n:.35)*4*t*(1-t)
  })
}
function partner(s,i) {
  const id=s.columns[i]?.[0]?.pair
  return id ? s.columns.findIndex((col,j)=>Math.abs(j-i)===1 && col[0]?.pair===id) : -1
}
function send(s,i) {
  if(s.tutorial&&i!==s.tutorial.order[s.tutorial.picks])return false
  if (s.status !== 'play' || s.tray.length >= s.trayLimit || !s.columns[i]?.length || s.columns[i][0].locked) return false
  const pair=s.columns[i][0].pair
  const j=partner(s,i)
  if(pair && (j<0 || s.tray.length>s.trayLimit-2)) return false
  if(j<0) s.tray.push(s.columns[i].shift())
  else {
    const first=s.columns[i][0].first?i:j,second=first===i?j:i
    s.tray.push(s.columns[first].shift(),s.columns[second].shift())
  }
  if(s.tutorial)s.tutorial.picks++
  return true
}
function power(s,i,p) {
  const rescue=s.status==='lose'&&i>=1
  if (s.status!=='play'&&!rescue || !s.tools[i]) return false
  if (i === 0) {
    const waiting=new Set(s.columns.flat())
    s.limit++
    arrange(s,s.plan.filter(robot=>waiting.has(robot)))
  } else if(i===1) {
    const robot=s.columns[p?.col]?.[p?.row]
    if(!robot || p.row<0 || p.row>2 || s.columns[p.col][0].locked || robot.locked)return false
    if(s.tray.length>=s.trayLimit) {
      if(!rescue||robot.pair||!exposed(s.board,robot.c,[],s.opened))return false
      const slot=s.tray.findIndex(waiting=>!waiting.pair&&!exposed(s.board,waiting.c,[],s.opened))
      if(slot<0)return false
      s.columns[p.col][p.row]=s.tray[slot]
      s.tray[slot]=robot
    } else if(robot.pair) {
      const otherCol=s.columns.findIndex((col,j)=>j!==p.col && col.slice(0,3).some(r=>r.pair===robot.pair))
      if(otherCol<0 || s.tray.length>s.trayLimit-2)return false
      const other=s.columns[otherCol].findIndex(r=>r.pair===robot.pair)
      const mate=s.columns[otherCol].splice(other,1)[0]
      s.columns[p.col].splice(p.row,1)
      s.tray.push(...(robot.first?[robot,mate]:[mate,robot]))
    } else s.tray.push(s.columns[p.col].splice(p.row,1)[0])
  } else {
    let cells = s.board.flatMap((row,y)=>row.flatMap((c,x)=>c?[{c,x,y}]:[]))
    if (i === 2 && cells.length) {
      const rows=[...new Set(cells.map(cell=>cell.y))]
      const cols=[...new Set(cells.map(cell=>cell.x))]
      const row=rows[Math.floor(Math.random()*rows.length)]
      const col=cols[Math.floor(Math.random()*cols.length)]
      cells=cells.filter(cell=>cell.y===row||cell.x===col)
    }
    if (i === 3) {
      for (let j=cells.length-1;j>0;j--) {
        const k=Math.floor(Math.random()*(j+1))
        ;[cells[j],cells[k]]=[cells[k],cells[j]]
      }
      cells = cells.slice(0,Math.min(cells.length,cells.length<10?2:Math.floor(cells.length*.1)))
    }
    if (!cells.length) return false
    for (const cell of cells) {
      remove(s,cell)
      const hits=!wrapping(cell.c)&&s.ice.delete(tileId(cell.x,cell.y))?2:1
      for(let shot=0;shot<hits;shot++){
        const robot = [...s.tray,...s.columns.flat()].find(r=>r.c===cell.c && r.n>0)
        if (robot) robot.n--
      }
    }
    releaseTray(s)
    const emptiedPairs=new Set(s.columns.flat().filter(r=>!r.n && r.pair).map(r=>r.pair))
    s.columns = s.columns.map(col=>col.filter(r=>r.n>0))
    s.columns.flat().forEach(r=>{if(emptiedPairs.has(r.pair)) delete r.pair})
    if(rescue)s.status='play'
    s.tools[i]--
    return cells
  }
  if(rescue)s.status='play'
  s.tools[i]--
  return true
}
function rescue(s,mode) {
  if (s.status!=='lose'||!['clear','shuffle'].includes(mode)) return false
  if(mode==='clear'&&!s.tray.length)return false
  const waiting=new Set([...s.columns.flat(),...s.tray].filter(r=>r.n>0))
  const retained=s.plan.filter(r=>waiting.has(r))
  if(!retained.length)return false
  const pairCounts=new Map()
  for(const r of retained)if(r.pair)pairCounts.set(r.pair,(pairCounts.get(r.pair)||0)+1)
  for(const r of retained){
    if(r.pair&&pairCounts.get(r.pair)!==2){delete r.pair;delete r.first}
    if(mode==='shuffle'){delete r.detour;delete r.openingLane}
  }
  s.tray=[]
  arrange(s,retained)
  s.status='play'
  return true
}
module.exports = {rescue,challengeLevel,legacyLevel,checkpointLevel,segmentDue,usesMoveSegments,palette,templates,chapterNames,exposed,count,start,tick,send,power,partner,difficultyCurve,wrapping,pigment}
