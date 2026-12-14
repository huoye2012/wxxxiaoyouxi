const assert = require('node:assert/strict')
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const {chromium} = require(process.env.PLAYWRIGHT_CORE || 'playwright-core')

async function run(){
  const browser = await chromium.launch({executablePath:process.env.QA_EDGE})
  try{
    const page = await browser.newPage({viewport:{width:390,height:780},deviceScaleFactor:3})
    const errors = []
    page.on('pageerror', error=>errors.push(error.message))
    const url = pathToFileURL(path.resolve('dist/index.html'))
    url.searchParams.set('c','1019')
    await page.addInitScript(()=>{
      localStorage.setItem('pz.ftue.v1',JSON.stringify({done:true}))
      window.__frameAudit=true
    })
    await page.goto(url.href)
    await page.waitForFunction(()=>window.__gameState?.().phase==='playing')
    const result=await page.evaluate(async()=>{
      let frames=0
      return await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error('末关帧时间采样超时')),75000)
        const step=()=>{
          if(window.__frameAuditResult){clearTimeout(timeout);resolve(window.__frameAuditResult);return}
          if(++frames%20===0)window.__autoplay()
          requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
      })
    })
    assert.deepEqual(errors,[])
    assert.ok(result.cleared>0,'末关应实际产生搬运')
    assert.equal(result.canvasWidth,780)
    assert.ok(result.p99Ms>=result.p95Ms)
    console.log(JSON.stringify(result))
  }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1})
