import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = async name => (await fs.readFile(path.join(root,name),'utf8')).replace(/\r\n/g,'\n')
const [core,game,preamble,template] = await Promise.all(['core.js','game.js','tools/wx-preamble.js','tools/web-template.html'].map(read))
const sourceLine = "const Campaign = require('./core')"
if (game.split(sourceLine).length !== 2) throw new Error('Expected one Campaign import')
const configImport="const CONFIG = require('./js/config')\n"
if(!core.startsWith(configImport)||game.split(configImport).length!==2)throw new Error('Expected shared config import')
let bundled = game.replace(configImport,'').replace(sourceLine, () => configImport+'const Campaign=(function(){\nconst module={exports:{}};\n'+core.slice(configImport.length)+'return module.exports;\n})();')
for (const [name,file] of [['CONFIG','config'],['makeTracker','analytics'],['createAdService','ads'],['Progress','save'],['createFrameAudit','frame-audit']]) {
  const declaration = "const "+name+" = require('./js/"+file+"')"
  if (bundled.split(declaration).length!==2) throw new Error('Expected one import: '+declaration)
  const source=await read('js/'+file+'.js')
  bundled=bundled.replace(declaration,()=> 'const '+name+'=(function(){\nconst module={exports:{}};\n'+source+'\nreturn module.exports;\n})();')
}
const outputs = [
  ['wx-minigame/js/core-game.js',preamble+bundled],
  ['dist/index.html',template.replace('<!-- GAME_BUNDLE -->', () => bundled.replace(/<\/script/gi,'<\\/script'))]
]
for (const [name,body] of outputs) {
  if (process.argv.includes('--check')) {
    if (await read(name) !== body) throw new Error('Out of date: '+name)
  } else await fs.writeFile(path.join(root,name),body)
  console.log((process.argv.includes('--check')?'Verified ':'Built ')+name)
}

