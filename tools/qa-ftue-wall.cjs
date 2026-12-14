const { chromium }=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const {performance}=require('node:perf_hooks')
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.EDGE_BINARY,headless:true,args:['--no-sandbox']})
  try {
    const page=await browser.newPage({viewport:{width:390,height:780}})
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    const html=fs.readFileSync('dist/index.html','utf8')
    const end=html.lastIndexOf('})();')
    assert.ok(end>0)
    const observer=`window.wallQA=()=>({
      index:state?.index,status:state?.status,moves:state?.moves||0,remaining:state?.remaining,flying:flying.length,
      col:(()=>{if(state?.tutorial)return state.tray.length<5?(state.tutorial.order[state.tutorial.picks]??-1):-1;
        const next=state?.plan.find(r=>r.n&&state.columns.some(c=>c.includes(r)));
        return next&&state.tray.length===0?state.columns.findIndex(c=>c[0]===next):-1})()
    });`
    await page.setContent(html.slice(0,end)+observer+html.slice(end))
    await page.waitForFunction(()=>Boolean(window.wallQA))
    const started=performance.now()
    await page.mouse.click(80,207)
    const pick=async()=>{
      await page.waitForFunction(()=>wallQA().col>=0,{},{timeout:30000})
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
      const {col,moves}=await page.evaluate(()=>wallQA())
      await page.mouse.click(30+col*87.5,581)
      await page.waitForFunction(moves=>wallQA().moves===moves+1,moves,{timeout:3000})
    }
    // Waiting for the fourth selection avoids filling the tray before any shipment launches.
    for(let i=0;i<6;i++){if(i===4)await page.waitForFunction(()=>wallQA().remaining<46);await pick()}
    await page.waitForFunction(()=>wallQA().status==='win'&&wallQA().flying===0)
    const tutorialSeconds=(performance.now()-started)/1000
    await page.mouse.click(195,400)
    await page.waitForFunction(()=>wallQA().index===0)
    while(await page.evaluate(()=>wallQA().remaining>0)){
      const result=await page.waitForFunction(()=>wallQA().col>=0?'next':wallQA().remaining===0?'done':null)
      if(await result.jsonValue()==='done')break
      await pick()
    }
    await page.waitForFunction(()=>wallQA().status==='win'&&wallQA().flying===0)
    const totalSeconds=(performance.now()-started)/1000
    assert.deepEqual(errors,[])
    if(process.env.WALL_SCREENSHOT)await page.screenshot({path:process.env.WALL_SCREENSHOT})
    console.log(JSON.stringify({browser:'Edge Chromium mobile viewport 390x780',clock:'monotonic wall clock; native RAF',tutorialSeconds,totalSeconds,errors}))
    if(totalSeconds>90)process.exitCode=1
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1})
