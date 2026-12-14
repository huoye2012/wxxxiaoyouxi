const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')

async function run(){
  const file=path.resolve('dist/index.html')
  const url=pathToFileURL(file)
  const html=fs.readFileSync(file,'utf8')
  const ending=/\}\)\(\);(?=\s*<\/script>\s*<\/body>)/
  assert.match(html,ending)
  const fixture=html.replace(ending,`window.__p3Scene=(level,reveal)=>{
    launch(templates[level-1],level-1);
    if(reveal){
      state.status='win';
      state.remaining=0;
      state.segment=3;
    }
    return state.trayLimit;
  };})();`)
  const tray6=process.argv.includes('--tray6')
  const out=path.resolve('docs/screenshots',tray6?'p3-c-tray6':'p3-b-content')
  fs.mkdirSync(out,{recursive:true})
  const browser=await chromium.launch({executablePath:process.env.QA_EDGE})
  try{
    const page=await browser.newPage({viewport:{width:390,height:780}})
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.route(url.href,route=>route.fulfill({contentType:'text/html',body:fixture}))
    await page.goto(url.href)
    for(const level of (tray6?[301,500,501,801,1020]:[62,300,301,500,501,1020])){
      const capacity=await page.evaluate(level=>window.__p3Scene(level,false),level)
      if(tray6)assert.equal(capacity,level===501?7:6)
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
      await page.screenshot({path:path.join(out,level+'.png')})
    }
    if(!tray6){
    await page.evaluate(()=>window.__p3Scene(1020,true))
    await page.waitForTimeout(1100)
    await page.screenshot({path:path.join(out,'1020-chapter-reveal.png')})
    await page.mouse.click(195,711)
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)))
    await page.screenshot({path:path.join(out,'1020-settlement.png')})
    }
    assert.deepEqual(errors,[])
    console.log((tray6?5:8)+' screenshots at 390x780, zero page errors')
  }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1})
