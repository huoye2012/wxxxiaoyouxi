const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
let failure, onMessage, labels = [], writes = 0, cloud = []
const storageKey = 'pixel_cleanup_week_v1'
const monday = '2026-12-07', oldMonday = '2026-11-30'
const score = (weekKey, weekScore) => [{key:storageKey,value:JSON.stringify({weekKey,weekScore})}]
const rows = [
  {nickname:'本周甲',KVDataList:score(monday,7)},
  {nickname:'上周乙',KVDataList:score(oldMonday,20)},
  {nickname:'本周丙',KVDataList:score(monday,3)}
]
const context = new Proxy({createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),fillText:text=>labels.push(String(text)),clearRect:()=>{labels=[]}}, {get:(target, key)=>target[key]||(()=>{})})
const wx = {
  getSharedCanvas:()=>({getContext:()=>context}),
  onMessage:listener=>{onMessage=listener},
  getUserCloudStorage:({success})=>success({KVDataList:cloud}),
  getFriendCloudStorage:({keyList,success,fail})=>{
    if(failure){fail(failure);return}
    assert.equal(keyList[0],storageKey)
    success({data:rows})
  },
  setUserCloudStorage:({KVDataList,success})=>{cloud=KVDataList;writes++;success()}
}
vm.runInNewContext(fs.readFileSync('wx-minigame/open-data/index.js','utf8'),{wx})
onMessage({type:'week-open',weekKey:monday,weekScore:4})
assert.equal(writes,1)
assert.ok(labels.indexOf('本周甲')<labels.indexOf('本周丙'))
assert.ok(!labels.includes('上周乙'))
onMessage({type:'week-progress',weekKey:monday,weekScore:2})
onMessage({type:'week-progress',weekKey:oldMonday,weekScore:21})
assert.equal(writes,1)
onMessage({type:'week-open',weekKey:'2026-12-14',weekScore:0})
assert.equal(writes,1)
assert.ok(labels.includes('本周暂无好友通关记录'))
console.log('通过：周榜排序、跨周过滤、重复及过期写入')

failure={errMsg:'getFriendCloudStorage:fail privacy not declared'}
onMessage({type:'week-open',weekKey:monday,weekScore:0})
assert.ok(labels.includes('微信好友数据读取失败'))
assert.ok(labels.join('').includes('privacy not declared'))
