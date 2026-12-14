const storageKey='pz.rewarded-ad.v1'

function localDay(time) {
  const day=new Date(time)
  return [day.getFullYear(),day.getMonth()+1,day.getDate()].map(n=>String(n).padStart(2,'0')).join('-')
}

module.exports = function createAdService({api,settings,config,track,notify,now=Date.now}) {
  const ads=new Map()
  let busy=false
  let ledger={}
  try {ledger=api.getStorageSync?.(storageKey)||{}} catch (_) {}
  function day() {
    const time=Math.max(now(), ledger.lastAt||0)
    const date=localDay(time)
    if (ledger.date!==date) ledger={...ledger,date,count:0,hints:0}
    ledger.recent=(ledger.recent||[]).filter(at=>at>time-config.windowMs)
    return time
  }
  function save() {
    try {api.setStorageSync?.(storageKey,ledger)} catch (_) {}
  }
  function unit(slot) {
    return settings.adUnitIds?.[slot]?.trim() || settings.adUnitIds?.default?.trim() || ''
  }
  function reason(clears) {
    const time=day()
    if(clears<config.rewardedStartAfter)return '通关三幅画后可领取激励奖励'
    if(busy)return '正在处理，请稍等'
    if(ledger.count>=config.dailyCap)return '今日激励次数已用完'
    if(ledger.recent.length>=config.per5min)return '近期领取次数较多，请稍后再试'
    if(ledger.lastAt!==undefined && time-ledger.lastAt<config.minGapMs)return '领取间隔未到，请稍后再试'
    return ''
  }
  function charge() {
    const at=day()
    ledger.lastAt=at
    ledger.count=(ledger.count||0)+1
    ledger.recent.push(at)
    save()
  }
  function fallback(slot,apply,canProrate) {
    if(settings.noAdFallbackMode==='free') {
      notify('首发限免领取')
      apply(1)
      return true
    }
    if(canProrate) {
      notify('广告没准备好，先送你一半')
      apply(config.fallbackRatio)
      return true
    }
    notify('广告暂不可用，请稍后再试')
    return false
  }
  function present(ad,onShown) {
    return new Promise(resolve=>{
      let settled=false, shown=false, timer
      const finish=result=>{
        if(settled)return
        settled=true
        clearTimeout(timer)
        ad.offClose?.(close)
        ad.offError?.(error)
        resolve(result)
      }
      const begin=()=>{
        if(shown||settled)return
        shown=true
        clearTimeout(timer)
        onShown()
      }
      const close=result=>{begin();finish({kind:result?.isEnded===true?'complete':'close'})}
      const error=e=>finish({kind:'error',error:e,shown})
      timer=setTimeout(()=>error(new Error('timeout')),config.timeoutMs)
      ad.onClose(close)
      ad.onError(error)
      Promise.resolve().then(()=>ad.show()).catch(async e=>{
        if(settled)return
        if(!ad.load)throw e
        await ad.load()
        if(!settled)await ad.show()
      }).then(begin,error)
    })
  }
  function mode(slot){
    if(api.previewReward)return 'simulation'
    return unit(slot)&&typeof api.createRewardedVideoAd==='function'?'video':'fallback'
  }
  async function show(slot,{clears,apply,canProrate=false,surface='unspecified',variant='unknown'}) {
    const emit=(event,extras)=>track(event,{slot,surface,variant,mode:mode(slot),...extras})
    emit('ad_request')
    const blocked=reason(clears)
    if(blocked){notify(blocked);return false}
    busy=true
    charge()
    try {
      if(api.previewReward) {
        emit('ad_show')
        emit('ad_complete')
        apply(1)
        return true
      }
      const id=unit(slot)
      if(!id || typeof api.createRewardedVideoAd!=='function'){
        emit('ad_error',{reason:'unconfigured'})
        return fallback(slot,apply,canProrate)
      }
      let ad,result
      try {
        ad=ads.get(id)
        if(!ad){ad=api.createRewardedVideoAd({adUnitId:id});ads.set(id,ad)}
        result=await present(ad,()=>emit('ad_show'))
      } catch (error) {result={kind:'error',error}}
      if(result.kind==='error') {
        emit('ad_error',{reason:String(result.error?.errCode||result.error?.message||'load')})
        if(!result.shown)return fallback(slot,apply,canProrate)
        notify('广告播放中断，请稍后再试')
        return false
      }
      emit('ad_close',{ended:result.kind==='complete'})
      Promise.resolve().then(()=>ad.load?.()).catch(()=>{})
      if(result.kind!=='complete'){notify('完整看完后才能领取');return false}
      emit('ad_complete')
      apply(1)
      return true
    } finally {busy=false}
  }
  function hasFreeHint(){day();return (ledger.hints||0)<config.dailyFreeHints}
  return {show,mode,hasFreeHint,label:slot=>mode(slot)==='simulation'?'模拟观看':mode(slot)==='video'?'观看广告':settings.noAdFallbackMode==='free'?'限免领取':'领取奖励',
    takeFreeHint() {
      if(!hasFreeHint())return false
      ledger.hints=(ledger.hints||0)+1
      save()
      return true
    }}
}
