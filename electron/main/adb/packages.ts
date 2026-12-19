import { createHash, randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { createReadStream, createWriteStream } from 'node:fs'
import { basename, join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { createRequire } from 'node:module'
import { parsePmListPackages } from '../../../src/shared/parsers'
import type {
  ApkInspectResult,
  PackageBatchAction,
  PackageEntry,
  PackageState,
  PackagesProgressEvent
} from '../../../src/shared/types'
import { packageIdSchema, quoteShellArg } from '../../../src/shared/validators'
import { catalogRepo, logsRepo } from '../db/repositories'
import { captureDeviceConnection, getAdbClient, runDeviceShell } from './client'

export async function inspectDevicePackage(deviceId: string, packageId: string) {
  const pkg = packageIdSchema.parse(packageId)
  const current = captureDeviceConnection(deviceId)
  const [paths, dump] = await Promise.all([
    runDeviceShell(deviceId, `pm path --user 0 ${quoteShellArg(pkg)}`),
    runDeviceShell(deviceId, `dumpsys package ${quoteShellArg(pkg)}`)
  ])
  current()
  return {
    packageId: pkg,
    apkPaths: paths.split(/\r?\n/).filter(line => line.startsWith('package:')).map(line => line.slice(8)),
    versionName: /versionName=(.*)/.exec(dump)?.[1]?.trim() ?? null,
    versionCode: /versionCode=(\d+)/.exec(dump)?.[1] ?? null,
    targetSdk: /targetSdk=(\d+)/.exec(dump)?.[1] ?? null,
    permissions: [...new Set(Array.from(dump.matchAll(/^\s+(android\.permission\.[A-Z0-9_]+)(?::|\s|$)/gm), match => match[1]))].sort()
  }
}

export async function listDevicePackages(deviceId: string): Promise<PackageEntry[]> {
  const [enabledRaw, disabledRaw, allRaw, systemRaw] = await Promise.all([
    runDeviceShell(deviceId, 'pm list packages --user 0 -e'),
    runDeviceShell(deviceId, 'pm list packages --user 0 -d'),
    runDeviceShell(deviceId, 'pm list packages --user 0 -u'),
    runDeviceShell(deviceId, 'pm list packages --user 0 -s')
  ])

  const enabledSet = new Set(parsePmListPackages(enabledRaw))
  const disabledSet = new Set(parsePmListPackages(disabledRaw))
  const allSet = new Set(parsePmListPackages(allRaw))
  const systemSet = new Set(parsePmListPackages(systemRaw))

  for (const pkg of enabledSet) allSet.add(pkg)
  for (const pkg of disabledSet) allSet.add(pkg)

  const catalogMap = catalogRepo.getAllMap()
  const entries: PackageEntry[] = []

  for (const packageId of Array.from(allSet).sort((a, b) => a.localeCompare(b))) {
    let state: PackageState = 'uninstalled'
    if (enabledSet.has(packageId)) state = 'enabled'
    else if (disabledSet.has(packageId)) state = 'disabled'

    const meta = catalogMap.get(packageId.toLowerCase())
    entries.push({
      packageId,
      state,
      isSystem: systemSet.has(packageId),
      listCategory: meta?.listCategory ?? null,
      description: meta?.description ?? null,
      dependencies: meta?.dependencies ?? [],
      neededBy: meta?.neededBy ?? [],
      removalTier: meta?.removalTier ?? 'Unknown',
      updatedAt: meta?.updatedAt ?? null
    })
  }

  return entries
}

export async function executePackageBatch(
  deviceId: string,
  packageIds: string[],
  action: PackageBatchAction,
  onProgress?: (event: PackagesProgressEvent) => void
): Promise<{ succeeded: number; failed: number }> {
  const assertConnection = captureDeviceConnection(deviceId)
  let succeeded = 0
  let failed = 0
  const total = packageIds.length

  for (let i = 0; i < total; i++) {
    const pkg = packageIdSchema.parse(packageIds[i])
    let cmd = ''
    switch (action) {
      case 'disable':
        cmd = `pm disable-user --user 0 ${quoteShellArg(pkg)}`
        break
      case 'enable':
        cmd = `pm enable --user 0 ${quoteShellArg(pkg)}`
        break
      case 'uninstall':
        cmd = `pm uninstall --user 0 ${quoteShellArg(pkg)}`
        break
      case 'restore':
        cmd = `cmd package install-existing --user 0 ${quoteShellArg(pkg)}`
        break
    }

    try {
      assertConnection()
      const output = await runDeviceShell(deviceId, cmd)
      assertConnection()
      const lowered = output.toLowerCase()
      if (lowered.includes('failure') || lowered.includes('exception') || lowered.includes('unknown package')) {
        throw new Error(output.trim() || 'ADB package command failed')
      }
      const expected = action === 'disable' ? 'disabled' : action === 'enable' ? 'enabled' : action === 'uninstall' ? 'uninstalled' : null
      const observed = (await listDevicePackages(deviceId)).find(entry => entry.packageId === pkg)?.state
      assertConnection()
      if (expected ? observed !== expected && !(expected === 'uninstalled' && !observed) : !observed || observed === 'uninstalled') {
        throw new Error('Package state could not be verified')
      }
      succeeded++
      logsRepo.add({ deviceId, command: cmd, status: 'ok', output: output.trim() })
      onProgress?.({
        deviceId,
        current: i + 1,
        total,
        packageId: pkg,
        action,
        status: 'ok',
        message: output.trim()
      })
    } catch (err) {
      failed++
      const msg = err instanceof Error ? err.message : String(err)
      logsRepo.add({ deviceId, command: cmd, status: 'error', output: msg })
      onProgress?.({
        deviceId,
        current: i + 1,
        total,
        packageId: pkg,
        action,
        status: 'error',
        message: msg
      })
    }
  }

  return { succeeded, failed }
}

interface ApkManifest {
  package?: string
  versionName?: string
  versionCode?: number
  usesSdk?: { minSdkVersion?: number; targetSdkVersion?: number }
  usesPermissions?: Array<{ name?: string }>
  application?: { label?: string }
}

function readApkManifest(filePath: string): Promise<ApkManifest> {
  const require = createRequire(import.meta.url)
  const modulePath = require.resolve('@devicefarmer/adbkit-apkreader')
  return new Promise((resolve, reject) => {
    const worker = new Worker(`
      const { parentPort, workerData } = require('node:worker_threads')
      const mod = require(workerData.modulePath)
      const reader = typeof mod.open === 'function' ? mod : mod.default
      ;(async () => {
        const apk = await reader.open(workerData.filePath)
        const m = await apk.readManifest()
        parentPort.postMessage({
          package: m.package, versionName: m.versionName, versionCode: m.versionCode,
          usesSdk: m.usesSdk, usesPermissions: m.usesPermissions, application: { label: m.application?.label }
        })
      })().catch(error => { throw error })
    `, { eval: true, workerData: { modulePath, filePath },
      resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 24 } })
    const finish = (error?: Error, manifest?: ApkManifest) => {
      clearTimeout(timer)
      void worker.terminate()
      if (error) reject(error)
      else resolve(manifest!)
    }
    const timer = setTimeout(() => finish(new Error('APK inspection timed out')), 12000)
    worker.once('message', manifest => finish(undefined, manifest))
    worker.once('error', error => finish(error))
    worker.once('exit', code => { if (code !== 0) finish(new Error('APK parser stopped')) })
  })
}

export async function inspectApkFile(filePath: string): Promise<ApkInspectResult> {
  const manifest = await readApkManifest(filePath)

  const permissions = (manifest.usesPermissions ?? [])
    .map((p) => p.name)
    .filter((n): n is string => Boolean(n))

  return {
    filePath,
    packageName: manifest.package ?? 'unknown',
    versionName: manifest.versionName ?? null,
    versionCode: typeof manifest.versionCode === 'number' ? manifest.versionCode : null,
    minSdkVersion:
      typeof manifest.usesSdk?.minSdkVersion === 'number' ? manifest.usesSdk.minSdkVersion : null,
    targetSdkVersion:
      typeof manifest.usesSdk?.targetSdkVersion === 'number'
        ? manifest.usesSdk.targetSdkVersion
        : null,
    permissions,
    applicationLabel:
      typeof manifest.application?.label === 'string' ? manifest.application.label : null
  }
}

export async function installApkFile(deviceId: string, filePath: string): Promise<void> {
  const client = getAdbClient()
  await client.getDevice(deviceId).install(filePath)
  logsRepo.add({
    deviceId,
    command: `adb install ${filePath}`,
    status: 'ok',
    output: 'APK installed successfully'
  })
}

export async function pullPackageApk(
  deviceId: string,
  packageId: string,
  destDir: string
): Promise<string> {
  const pkg = packageIdSchema.parse(packageId)
  const raw = await runDeviceShell(deviceId, `pm path ${quoteShellArg(pkg)}`)
  const paths = raw.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith('package:')).map(line => line.slice(8))
  if (!paths.length) throw new Error('No APK paths found')
  const assertConnection = captureDeviceConnection(deviceId)
  const name = `${pkg}-${randomUUID().slice(0, 8)}`
  const temp = join(destDir, name + '.partial')
  const outPath = join(destDir, name)
  await mkdir(temp)
  try {
    const files = []
    for (const [index, path] of paths.entries()) {
      assertConnection()
      const file = `${index}-${basename(path).replace(/[^a-zA-Z0-9._-]/g, '_')}`
      const output = join(temp, file)
      const transfer = await getAdbClient().getDevice(deviceId).pull(path)
      await pipeline(transfer, createWriteStream(output, { flags: 'wx' }))
      const hash = createHash('sha256')
      for await (const chunk of createReadStream(output)) hash.update(chunk)
      const sha256 = hash.digest('hex')
      const remote = (await runDeviceShell(deviceId, `sha256sum ${quoteShellArg(path)}`, 120000)).trim().split(/\s+/)[0]
      if (sha256 !== remote) throw new Error('APK checksum mismatch')
      files.push({ file, sha256 })
    }
    assertConnection()
    await writeFile(join(temp, 'manifest.json'), JSON.stringify({ packageId: pkg, files }, null, 2))
    await rename(temp, outPath)
    return outPath
  } catch (error) {
    await rm(temp, { recursive: true, force: true })
    throw error
  }
}
