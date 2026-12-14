const SAVE_KEY='pz.save.v3'
const RECORDS_KEY='pixel-cleanup-campaign-v2'
const BANK_KEY='pixel-cleanup-gem-bank'
const FTUE_KEY='pz.ftue.v1'
const valid=n=>Number.isFinite(n)&&n>=0
const amount=n=>valid(n)?n:0

function migrate(records,bank,ftue,rewardFor){
  const converted={}
  let earned=amount(bank.invites)+amount(bank.adBonus),totalClears=0
  for(const [key,value] of Object.entries(records)){
    if(!value||(key!=='custom'&&!/^\d+$/.test(key)))continue
    const reward=key==='custom'?amount(value.gems):valid(rewardFor(Number(key)))?(valid(value.gems)?value.gems:rewardFor(Number(key))):undefined
    if(!valid(reward))continue
    converted[key]=value.scoreV3||{name:value.name||'',gems:reward,stars:0,bestMoves:valid(value.moves)?value.moves:null,bestTime:null,clears:1,firstClearAt:null}
    earned+=reward
    if(key!=='custom')totalClears++
  }
  const spent=amount(bank.spent)
  return {version:3,records:converted,
    wallet:{earned,spent,gems:earned-spent,unlocked:{...bank.unlocked},globalSpeed:[2,4].includes(bank.globalSpeed)?bank.globalSpeed:1,replayXp:amount(bank.replayXp)},
    meta:{totalClears,ftue:{...ftue}}}
}
function openSave({api,rewardFor,onFailure}){
  const current=api.getStorageSync(SAVE_KEY)
  if(current?.version===3&&current.records&&current.wallet&&current.meta?.ftue){
    return {data:current,commit:()=>api.setStorageSync(SAVE_KEY,current)}
  }
  const prior=api.getStorageSync(RECORDS_KEY)||{}
  const priorBank=api.getStorageSync(BANK_KEY)||{}
  const priorFtue=api.getStorageSync(FTUE_KEY)||{}
  const data=migrate(prior,priorBank,priorFtue,rewardFor)
  let legacy=false
  try {api.setStorageSync(SAVE_KEY,data)} catch(error){legacy=true;onFailure?.(error)}
  return {data,commit(){
    if(!legacy){api.setStorageSync(SAVE_KEY,data);return}
    const {records,wallet,meta}=data
    const encoded=Object.fromEntries(Object.entries(records).map(([key,r])=>[key,{name:r.name,gems:r.gems,moves:r.bestMoves,scoreV3:r}]))
    const recorded=Object.values(records).reduce((sum,r)=>sum+r.gems,0)
    api.setStorageSync(RECORDS_KEY,encoded)
    api.setStorageSync(BANK_KEY,{spent:wallet.spent,unlocked:wallet.unlocked,globalSpeed:wallet.globalSpeed,replayXp:wallet.replayXp,invites:Math.max(0,wallet.earned-recorded)})
    api.setStorageSync(FTUE_KEY,meta.ftue)
  }}
}
function scoreRun({moves,par,boosterUsed},threeStar){
  if(moves<=par*threeStar&&!boosterUsed)return 3
  return moves<=par?2:1
}
function scoreTrayRun({trayPeak=0,trayLimit,boosterUsed,hintUsed}){
  if(trayPeak<=trayLimit-2&&!boosterUsed&&!hintUsed)return 3
  return trayPeak<=trayLimit-1?2:1
}
function starParSeconds(plan,secondsPerPick=2.69){
  return plan.filter(robot=>!robot.pair||robot.first).length*secondsPerPick
}
function scoreTimeRun({mode,boosterUsed,hintUsed},seconds,parSeconds){
  if(mode==='easy')return 1
  if(seconds<=parSeconds&&!boosterUsed&&!hintUsed)return 3
  return seconds<=parSeconds*1.4?2:1
}
function clearRecord(prior,{name,gems,stars,moves,seconds,at}){
  const better=(old,value)=>valid(old)?Math.min(old,value):value
  return {name,gems,stars:Math.max(prior?.stars||0,stars),
    bestMoves:better(prior?.bestMoves,moves),bestTime:better(prior?.bestTime,seconds),
    clears:(prior?.clears||0)+1,firstClearAt:prior?prior.firstClearAt:at}
}
function bonusAmount(quantity,ratio){return Math.floor(quantity*ratio)}

function updateStreak(meta,stars){
  if(stars===0){meta.lossRun=(meta.lossRun||0)+1;meta.threeRun=0}
  else {meta.lossRun=0;meta.threeRun=stars===3?(meta.threeRun||0)+1:0}
}
function offeredMode(meta,rules){
  if((meta.lossRun||0)>=rules.fails)return 'easy'
  if((meta.threeRun||0)>=rules.threeStars)return 'challenge'
  return null
}
function encodeSegment(state){
  const {level,under,plan,columns,tray,ice,opened,pending,removed,...simple}=state
  return {...simple,board:state.board.map(row=>row.slice()),tools:state.tools.slice(),plan:plan.map(robot=>({...robot})),columns:columns.map(col=>col.map(r=>r.ordinal)),
    tray:tray.map(r=>r.ordinal),ice:[...ice],opened:[...opened]}
}
function decodeSegment(snapshot,level){
  const plan=snapshot.plan.map(r=>({...r}))
  const byId=new Map(plan.map(r=>[r.ordinal,r]))
  return {...snapshot,level,under:level.gift?level.layers.at(-1):null,plan,removed:[],
    board:snapshot.board.map(row=>row.slice()),tools:snapshot.tools.slice(),ice:new Set(snapshot.ice),opened:new Set(snapshot.opened),
    columns:snapshot.columns.map(col=>col.map(id=>byId.get(id))),tray:snapshot.tray.map(id=>byId.get(id))}
}

module.exports={openSave,scoreRun,scoreTrayRun,starParSeconds,scoreTimeRun,clearRecord,bonusAmount,updateStreak,offeredMode,encodeSegment,decodeSegment}
