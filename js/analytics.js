module.exports = function makeTracker(api,debug=false) {
  return (event, params={}) => {
    try {
      if (typeof api.reportAnalytics==='function') api.reportAnalytics(event,params)
      else if (debug) console.log('[analytics]',event,params)
    } catch (error) {
      if (debug) console.log('[analytics]',event,error)
    }
  }
}

module.exports.createAdFunnel = function createAdFunnel({meta,commit,track,random=Math.random}) {
  if(meta.adVariant!=='A'&&meta.adVariant!=='B'){
    meta.adVariant=random()<.5?'A':'B'
    commit()
  }
  const variant=meta.adVariant
  const observed=new WeakMap()
  function context(slot,surface,mode){
    return {slot,surface,variant,mode}
  }
  function emit(event,details,extra){
    track(event,{...details,...extra})
  }
  function once(scope,event,details){
    if(!observed.has(scope))observed.set(scope,new Set())
    const seen=observed.get(scope)
    const key=event+':'+details.slot+':'+details.surface
    if(seen.has(key))return
    seen.add(key)
    emit(event,details)
  }
  return {variant,context,emit,once}
}
