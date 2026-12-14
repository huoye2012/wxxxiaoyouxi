const fs=require('node:fs')
const vm=require('node:vm')
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const next=require('../core')
const config=require('../js/config')
const source=execFileSync(process.env.GIT_BINARY||'git',['show','5efa06b:core.js'],{encoding:'utf8'})
const sandbox={module:{exports:{}}}
vm.runInNewContext(source,sandbox)
const before=sandbox.module.exports
const array=file=>fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'').trim().split(/\r?\n/)
const result=process.argv[2]
if(!result)throw Error('Specify the new levels 1–60 audit CSV')
const base=array('docs/qa-after-wp1.csv'), changed=array(result)
assert.equal(base.length,1021)
assert.equal(changed.length,61)
assert.equal(base[0],changed[0])
assert.ok(base.slice(61).every(line=>line.split(',')[5]==='有解'))
assert.ok(changed.slice(1).every((line,i)=>Number(line.split(',')[0])===i+1&&line.split(',')[5]==='有解'))
for(let i=60;i<1020;i++)assert.equal(JSON.stringify(next.templates[i]),JSON.stringify(before.templates[i]),'Later level changed: '+(i+1))
const stats=(campaign,i)=>{
 const level=campaign.templates[i],s=campaign.start(level,i)
 return [level.width+'×'+level.height,s.total-s.covered,new Set(level.layers.flat(2).filter(Boolean)).size,s.ice.size,Number(!!s.key),s.covered]
}
const rating={1:0,2:0,3:0}
const rows=changed.slice(1).map((line,i)=>{
 const moves=Number(line.split(',')[6]),par=Math.ceil(moves*config.stars.parFactor)
 const stars=require('../js/save').scoreRun({moves,par,boosterUsed:false},config.stars.threeStar)
 rating[stars]++
 return [i+1,next.templates[i].name,...stats(before,i),...stats(next,i),base[i+1].split(',')[6],moves,par,stars,'有解']
})
const headers=['关卡','名称','改前尺寸','改前底图块','改前颜色','改前冰壳','改前锁','改前包装','改后尺寸','改后底图块','改后颜色','改后冰壳','改后锁','改后包装','改前基准步','改后基准步','改后标准步','改后基准解星级','改后可解']
const write=(file,contents)=>fs.writeFileSync(file,'\uFEFF'+contents.join('\n')+'\n')
write('docs/qa-wp6-a-comparison.csv',[headers.join(','),...rows.map(row=>row.join(','))])
write('docs/qa-wp6-a-coverage.csv',[changed[0],...changed.slice(1),...base.slice(61)])
console.log(JSON.stringify({replayed:60,unchangedDefinitionMatches:960,covered:1020,proofStarsFirst60:rating}))
