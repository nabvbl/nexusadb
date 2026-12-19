const fs = require('node:fs')
const path = require('node:path')
const delay = ms => new Promise(r => setTimeout(r, ms))
const profile = process.argv[2], output = process.argv[3]
async function main() {
  for(let i=0;i<60&&!fs.existsSync(path.join(profile,'DevToolsActivePort'));i++) await delay(500)
  const port=Number(fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0])
  let page
  for(let i=0;i<60&&!page;i++){page=(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(p=>p.type==='page'&&p.url.includes('index.html'));if(!page)await delay(500)}
  const ws=new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j})
  let seq=0; const pending=new Map()
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}}
  const send=(method,params={})=>new Promise((r,j)=>{const id=++seq;pending.set(id,m=>m.error?j(Error(m.error.message)):r(m.result));ws.send(JSON.stringify({id,method,params}))})
  const evalJs=async expression=>(await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})).result.value
  const click=async(label,selector='button')=>evalJs(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.textContent.trim()===${JSON.stringify(label)});if(!b)return false;b.click();return true})()`)
  async function capture(name){await delay(2200);const data=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,name+'.png'),Buffer.from(data.data,'base64'));console.log(name,await evalJs('({width:innerWidth,height:innerHeight,scroll:document.querySelector("main").scrollWidth,client:document.querySelector("main").clientWidth,heading:document.querySelector("main h1")?.textContent})'))}
  await delay(3500)
  if(process.argv.includes('--before')) { await capture('before-dashboard'); ws.close(); return }
  for(const [label,name] of [['Dashboard','dashboard'],['Devices','devices'],['Packages','packages'],['Debloat','debloat'],['File Manager','files'],['Screen Mirror','mirror'],['Operations','operations'],['Intelligence','intelligence'],['Snapshots','snapshots'],['Settings','settings'],['Diagnostics','console'],['Logcat','logcat'],['Automation','macros']]){
    if(!await click(label,'.rail-link'))throw Error('Missing '+label)
    await capture(name)
  }
  await click('Diagnostics','.rail-link')
  for(const [label,name] of [['Audit Log','audit']]){if(await click(label))await capture(name)}
  await click('Dashboard','.rail-link')
  await click('Screen Mirror','.rail-link')
  if(await click('Presets'))await capture('presets')
  await click('Dashboard','.rail-link')
  await send('Emulation.setDeviceMetricsOverride',{width:1100,height:720,deviceScaleFactor:1,mobile:false})
  await capture('dashboard-minimum')
  await click('Packages','.rail-link')
  await capture('packages-minimum')
  await click('File Manager','.rail-link')
  await capture('files-minimum')
  await send('Emulation.clearDeviceMetricsOverride')
  await click('Dashboard','.rail-link')
  await evalJs(`document.querySelector('button[title="Connect TCP/IP Device"]')?.click()`)
  await capture('connect-dialog')
  await evalJs(`document.querySelector('[role="dialog"] button[aria-label="Close dialog"]')?.click()`)
  ws.close()
}
main().catch(e=>{console.error(e);process.exit(1)})
