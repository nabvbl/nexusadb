// Run against a fresh-profile packaged application launched with loopback DevTools.
// Usage: node tests/acceptance/connection.cjs <profile> [duration-seconds]
const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
const profile = process.argv[2]
const duration = Number(process.argv[3] || 900) * 1000
const results = { samples: 0, navigation: {}, reads: {}, errors: [], transportTransitions: 0, stateTransitions: 0 }
const log = (event, fields = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), event, ...fields }))
let independent = new Map()
let rawReady = false
let rawFailure = false
const raw = net.connect(5037, '127.0.0.1', () => raw.write('0012host:track-devices'))
let pending = Buffer.alloc(0)
let acknowledged = false
raw.on('error', () => { rawFailure = true })
raw.on('close', () => { rawFailure = true })
raw.on('data', data => {
  pending = Buffer.concat([pending, data])
  if (!acknowledged && pending.length >= 4) {
    if (pending.subarray(0, 4).toString() !== 'OKAY') { rawFailure = true; return }
    acknowledged = true
    pending = pending.subarray(4)
  }
  while (acknowledged && pending.length >= 4) {
    const length = parseInt(pending.subarray(0, 4).toString(), 16)
    if (!Number.isFinite(length)) { rawFailure = true; return }
    if (pending.length < 4 + length) return
    const next = new Map(pending.subarray(4, 4 + length).toString().trim().split('\n').filter(Boolean).map(line => line.split('\t')))
    if (rawReady && JSON.stringify([...next]) !== JSON.stringify([...independent])) results.transportTransitions++
    independent = next
    rawReady = true
    pending = pending.subarray(4 + length)
  }
})
let ws
async function main() {
  const portFile = path.join(profile, 'DevToolsActivePort')
  for (let i = 0; i < 60 && !fs.existsSync(portFile); i++) await delay(500)
  const port = Number(fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0])
  let page
  for (let i = 0; i < 60 && !page; i++) {
    page = (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(p => p.type === 'page' && p.url.includes('index.html'))
    if (!page) await delay(500)
  }
  if (!page) throw Error('Renderer unavailable')
  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  let seq = 0
  const requests = new Map()
  ws.onmessage = event => {
    const message = JSON.parse(event.data)
    const request = requests.get(message.id)
    if (request) { requests.delete(message.id); clearTimeout(request.timer); request.resolve(message) }
  }
  function evaluate(expression) {
    const id = ++seq
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { requests.delete(id); reject(Error('CDP timeout')) }, 90000)
      requests.set(id, { timer, resolve: message => {
        if (message.error || message.result?.exceptionDetails) reject(Error('Renderer evaluation failed'))
        else resolve(message.result.result.value)
      } })
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
    })
  }
  let device
  for (let i = 0; i < 30 && !device; i++) {
    device = await evaluate(`(async()=>{const r=await window.nexus.invoke('adb:listDevices');return r.ok&&r.data.devices.find(d=>d.isConnected&&d.status==='device'&&d.connectionType==='tcpip')})()`)
    if (!device) await delay(1000)
  }
  if (!device || !rawReady || independent.get(device.id) !== 'device') throw Error('No independently confirmed TCP/IP device')
  const id = JSON.stringify(device.id)
  const generation = device.connectionGeneration
  await evaluate(`(()=>{window.__acceptanceEvents=[];window.nexus.subscribe('devices:changed',x=>{const d=x.devices.find(d=>d.id===${id});window.__acceptanceEvents.push({ready:!!(d?.isConnected&&d.status==='device'),generation:d?.connectionGeneration,server:x.serverRunning})});return true})()`)
  for (let i = 0; i < 30; i++) {
    if (await evaluate(`document.querySelector('.rail-device.selected small')?.textContent === 'Connected'`)) break
    await delay(500)
  }
  if (!(await evaluate(`document.querySelector('.rail-device.selected small')?.textContent === 'Connected'`))) throw Error('Renderer did not synchronize with the connected device')
  const started = Date.now()
  let lastErrorCount = 0
  let nextNavigation = 0
  let nextRead = 0
  let nextProgress = 0
  const pages = ['Dashboard', 'Packages', 'File Manager', 'Dashboard', 'Intelligence', 'Snapshots', 'Dashboard', 'Settings', 'Diagnostics']
  let navIndex = 0
  const reads = [['adb:telemetry', device.id], ['packages:list', device.id], ['adb:securityInspect', device.id], ['files:list', {deviceId:device.id, remotePath:'/sdcard'}], ['adb:hardwareInfo', device.id]]
  let readIndex = 0
  log('started', { durationSeconds: duration / 1000 })
  while (Date.now() - started < duration) {
    const elapsed = Date.now() - started
    const sample = await evaluate(`(async()=>{const r=await window.nexus.invoke('adb:listDevices');const d=r.ok&&r.data.devices.find(d=>d.id===${id});return {ready:!!(d?.isConnected&&d.status==='device'),generation:d?.connectionGeneration,server:r.ok&&r.data.serverRunning,ui:document.querySelector('.rail-device.selected small')?.textContent,events:window.__acceptanceEvents.splice(0)}})()`)
    results.samples++
    if (!sample.ready || sample.generation !== generation || !sample.server || sample.ui !== 'Connected') results.errors.push({ elapsed, kind: 'state-mismatch', ready: sample.ready, server: sample.server, ui: sample.ui })
    for (const state of sample.events) if (!state.ready || !state.server || state.generation !== generation) results.stateTransitions++
    if (rawFailure || independent.get(device.id) !== 'device') results.errors.push({ elapsed, kind: 'independent-transport-unavailable' })
    if (elapsed >= nextNavigation) {
      const pageName = pages[navIndex++ % pages.length]
      const clicked = await evaluate(`(()=>{const b=[...document.querySelectorAll('.rail-link')].find(b=>b.textContent.trim()===${JSON.stringify(pageName)});if(!b)return false;b.click();return true})()`)
      if (!clicked) results.errors.push({ elapsed, kind: 'navigation-failed', pageName })
      else results.navigation[pageName] = (results.navigation[pageName] || 0) + 1
      if (pageName === 'Dashboard') {
        await delay(500)
        const refresh = await evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Refresh Telemetry');if(!b)return false;b.click();return true})()`)
        if (!refresh) results.errors.push({ elapsed, kind: 'refresh-missing' })
      }
      nextNavigation += 25000
    }
    if (elapsed >= nextRead) {
      const [channel, payload] = reads[readIndex++ % reads.length]
      const success = await evaluate(`(async()=>{const r=await window.nexus.invoke(${JSON.stringify(channel)},${JSON.stringify(payload)});return r.ok})()`)
      if (!success) results.errors.push({ elapsed, kind: 'read-failed', channel })
      else results.reads[channel] = (results.reads[channel] || 0) + 1
      nextRead += 20000
    }
    if (results.errors.length > lastErrorCount) {
      log('anomaly', { errors: results.errors.slice(lastErrorCount) })
      lastErrorCount = results.errors.length
    }
    if (elapsed >= nextProgress) {
      log('progress', { elapsedSeconds: Math.floor(elapsed / 1000), samples: results.samples, errors: results.errors.length, transportTransitions: results.transportTransitions, stateTransitions: results.stateTransitions })
      nextProgress += 60000
    }
    await delay(2000)
  }
  results.elapsedSeconds = (Date.now() - started) / 1000
  results.passed = !results.errors.length && !results.transportTransitions && !results.stateTransitions && !rawFailure && results.elapsedSeconds >= duration / 1000
  log('finished', results)
  if (!results.passed) process.exitCode = 1
}
main().catch(error => { log('failed', { message: error.message }); process.exitCode = 1 }).finally(() => { raw.destroy(); ws?.close() })

