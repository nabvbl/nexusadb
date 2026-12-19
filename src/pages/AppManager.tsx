import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  type ColumnDef,
  type SortingState,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  AlertTriangle,
  ArrowUpDown,
  Camera,
  Download,
  FileArchive,
  Filter,
  Flag,
  Layers,
  LayoutGrid,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Table2,
  Trash2,
  X
} from 'lucide-react'
import {
  IPC_CHANNELS,
  type PackageBatchAction,
  type PackageEntry,
  type PackageState,
  type PackageTier,
  type PackagesProgressEvent,
  type UadSyncStatus
} from '@shared/types'
import { ipcInvoke, ipcSubscribe } from '@/lib/ipc'
import { cn } from '@/lib/utils'
import { useDeviceStore } from '@/store/useDeviceStore'
import { ApkDropzoneModal } from '@/components/debloat/ApkDropzoneModal'
import { BloatwareWizardModal } from '@/components/debloat/BloatwareWizardModal'
import { RiskWarningDialog } from '@/components/debloat/RiskWarningDialog'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'

function tierTone(tier: PackageTier): 'emerald' | 'cyan' | 'orange' | 'rose' | 'neutral' {
  switch (tier) {
    case 'Recommended':
      return 'emerald'
    case 'Advanced':
      return 'cyan'
    case 'Expert':
      return 'orange'
    case 'Unsafe':
      return 'rose'
    default:
      return 'neutral'
  }
}

function stateTone(state: PackageState): 'emerald' | 'amber' | 'rose' {
  switch (state) {
    case 'enabled':
      return 'emerald'
    case 'disabled':
      return 'amber'
    case 'uninstalled':
      return 'rose'
  }
}

export function AppManager({ cleanup = false, initialInstall = false }: { cleanup?: boolean; initialInstall?: boolean }) {
  const queryClient = useQueryClient()
  const devices = useDeviceStore((s) => s.devices)
  const activeDeviceId = useDeviceStore((s) => s.activeDeviceId)
  const batchQueue = useDeviceStore((s) => s.batchQueue)
  const toggleBatchPackage = useDeviceStore((s) => s.toggleBatchPackage)
  const clearBatchQueue = useDeviceStore((s) => s.clearBatchQueue)
  const pushToast = useDeviceStore((s) => s.pushToast)

  const activeDevice = devices.find((d) => d.id === activeDeviceId)
  const isReady = Boolean(activeDevice && activeDevice.isConnected && activeDevice.status === 'device')

  const [inspectedPackage, setInspectedPackage] = useState<string | null>(null)
  const detailQuery = useQuery({ queryKey: ['package-detail', activeDeviceId, activeDevice?.connectionGeneration, inspectedPackage], queryFn: () => ipcInvoke<{packageId:string; apkPaths:string[]; versionName:string|null; versionCode:string|null; targetSdk:string|null; permissions:string[]}>(IPC_CHANNELS.PACKAGE_DETAIL, {deviceId:activeDeviceId,packageId:inspectedPackage}), enabled: Boolean(isReady && inspectedPackage) })
  const [viewMode, setViewMode] = useState<'table' | 'board'>('table')
  const [subTab, setSubTab] = useState<'all' | 'safe' | 'disabled' | 'user'>(cleanup ? 'safe' : 'all')
  const [scopePill, setScopePill] = useState<'ALL' | 'SYSTEM' | 'USER'>('ALL')

  const [search, setSearch] = useState('')
  const [showFilters, setShowFilters] = useState(false)
  const [tierFilter, setTierFilter] = useState<string>('ALL')
  const [stateFilter, setStateFilter] = useState<string>('ALL')
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL')
  const [sorting, setSorting] = useState<SortingState>([])

  const [syncingUad, setSyncingUad] = useState(false)
  const [apkModalOpen, setApkModalOpen] = useState(initialInstall)
  const [wizardOpen, setWizardOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [batchBusy, setBatchBusy] = useState(false)
  const [progressInfo, setProgressInfo] = useState<PackagesProgressEvent | null>(null)
  const [riskModal, setRiskModal] = useState<{ open: boolean; action: PackageBatchAction }>({
    open: false,
    action: 'disable'
  })

  const packagesQuery = useQuery({
    queryKey: ['packages', activeDeviceId, activeDevice?.connectionGeneration],
    queryFn: () => ipcInvoke<PackageEntry[]>(IPC_CHANNELS.PACKAGES_LIST, activeDeviceId!),
    enabled: Boolean(activeDeviceId && isReady)
  })

  const uadQuery = useQuery({
    queryKey: ['uad-status'],
    queryFn: () => ipcInvoke<UadSyncStatus>(IPC_CHANNELS.UAD_STATUS)
  })

  useEffect(() => {
    const unsub = ipcSubscribe<PackagesProgressEvent>(IPC_CHANNELS.PACKAGES_PROGRESS, (evt) => {
      if (evt.deviceId === activeDeviceId) setProgressInfo(evt)
    })
    return () => unsub()
  }, [activeDeviceId])

  const allPackages = packagesQuery.data ?? []

  const categories = useMemo(() => {
    const set = new Set<string>()
    for (const pkg of allPackages) {
      if (pkg.listCategory) set.add(pkg.listCategory)
    }
    return Array.from(set).sort()
  }, [allPackages])

  // Analytics metrics
  const stats = useMemo(() => {
    let disabledOrUninstalled = 0
    let thirdParty = 0
    let rec = 0
    let adv = 0
    let exp = 0
    let unsafe = 0
    let oem = 0
    let google = 0
    let carrier = 0
    let aosp = 0
    let misc = 0
    let enabled = 0
    let disabled = 0
    let uninstalled = 0

    for (const p of allPackages) {
      if (p.state !== 'enabled') disabledOrUninstalled++
      if (!p.isSystem) thirdParty++

      if (p.removalTier === 'Recommended') rec++
      else if (p.removalTier === 'Advanced') adv++
      else if (p.removalTier === 'Expert') exp++
      else if (p.removalTier === 'Unsafe') unsafe++

      const cat = (p.listCategory ?? '').toLowerCase()
      if (cat === 'oem') oem++
      else if (cat === 'google') google++
      else if (cat === 'carrier') carrier++
      else if (cat === 'aosp') aosp++
      else if (cat) misc++

      if (p.state === 'enabled') enabled++
      else if (p.state === 'disabled') disabled++
      else uninstalled++
    }

    return {
      total: allPackages.length,
      disabledOrUninstalled,
      thirdParty,
      tierTotal: rec + adv + exp + unsafe,
      rec,
      adv,
      exp,
      unsafe,
      catTotal: oem + google + carrier + aosp + misc,
      oem,
      google,
      carrier,
      aosp,
      misc,
      enabled,
      disabled,
      uninstalled
    }
  }, [allPackages])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allPackages.filter((pkg) => {
      if (scopePill === 'SYSTEM' && !pkg.isSystem) return false
      if (scopePill === 'USER' && pkg.isSystem) return false

      if (subTab === 'safe' && pkg.removalTier !== 'Recommended') return false
      if (subTab === 'disabled' && pkg.state === 'enabled') return false
      if (subTab === 'user' && pkg.isSystem) return false

      if (tierFilter !== 'ALL' && pkg.removalTier !== tierFilter) return false
      if (stateFilter !== 'ALL' && pkg.state !== stateFilter) return false
      if (categoryFilter !== 'ALL' && (pkg.listCategory ?? 'Uncategorized') !== categoryFilter) {
        return false
      }
      if (q) {
        const matchId = pkg.packageId.toLowerCase().includes(q)
        const matchDesc = (pkg.description ?? '').toLowerCase().includes(q)
        if (!matchId && !matchDesc) return false
      }
      return true
    })
  }, [allPackages, scopePill, subTab, search, tierFilter, stateFilter, categoryFilter])

  const selectedEntries = useMemo(() => {
    const set = new Set(batchQueue)
    return allPackages.filter((p) => set.has(p.packageId))
  }, [allPackages, batchQueue])

  const handleSyncUad = async () => {
    setSyncingUad(true)
    try {
      const res = await ipcInvoke<UadSyncStatus>(IPC_CHANNELS.UAD_SYNC)
      await queryClient.invalidateQueries({ queryKey: ['uad-status'] })
      await queryClient.invalidateQueries({ queryKey: ['packages', activeDeviceId] })
      pushToast({
        title: 'UAD-ng Catalog Synced',
        description: `${res.totalPackages} package definitions cached locally`,
        variant: 'success'
      })
    } catch (err) {
      pushToast({
        title: 'UAD-ng Sync Failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setSyncingUad(false)
    }
  }

  const handleQuickSnapshot = async () => {
    if (!activeDeviceId) return
    try {
      const snapName = `Packages ${new Date().toLocaleTimeString()}`
      await ipcInvoke(IPC_CHANNELS.SNAPSHOT_CREATE, { deviceId: activeDeviceId, name: snapName })
      await queryClient.invalidateQueries({ queryKey: ['snapshots'] })
      pushToast({ title: 'Snapshot Created', description: snapName, variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Snapshot failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const handlePullApk = async (packageId: string) => {
    if (!activeDeviceId) return
    try {
      const res = await ipcInvoke<{ cancelled: boolean; path: string | null }>(
        IPC_CHANNELS.APK_PULL,
        { deviceId: activeDeviceId, packageId }
      )
      if (!res.cancelled && res.path) {
        pushToast({ title: 'APK Backed Up', description: res.path, variant: 'success' })
      }
    } catch (err) {
      pushToast({
        title: 'APK Pull Failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const runBatch = async (action: PackageBatchAction) => {
    if (!activeDeviceId || batchQueue.length === 0) return
    setBatchBusy(true)
    setProgressInfo(null)
    try {
      const res = await ipcInvoke<{ succeeded: number; failed: number }>(
        IPC_CHANNELS.PACKAGES_BATCH,
        {
          connectionGeneration: activeDevice?.connectionGeneration,
          deviceId: activeDeviceId,
          packageIds: batchQueue,
          action
        }
      )
      await queryClient.invalidateQueries({ queryKey: ['packages', activeDeviceId] })
      if (useDeviceStore.getState().activeDeviceId === activeDeviceId) clearBatchQueue()
      setDrawerOpen(false)
      setRiskModal({ open: false, action: 'disable' })
      pushToast({
        title: `Batch ${action} complete`,
        description: `${res.succeeded} succeeded, ${res.failed} failed`,
        variant: res.failed > 0 ? 'warning' : 'success'
      })
    } catch (err) {
      pushToast({
        title: 'Batch execution error',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setBatchBusy(false)
      setProgressInfo(null)
    }
  }

  const triggerBatchAction = (action: PackageBatchAction) => {
    const needsWarning =
      action === 'uninstall' ||
      selectedEntries.some(
        (p) => p.removalTier !== 'Recommended' || p.neededBy.length > 0
      )
    if (needsWarning) {
      setRiskModal({ open: true, action })
    } else {
      void runBatch(action)
    }
  }

  const handleCreateSnapshotFirst = async () => {
    if (!activeDeviceId) return
    try {
      const snapName = `Pre-${riskModal.action} ${new Date().toLocaleTimeString()}`
      await ipcInvoke(IPC_CHANNELS.SNAPSHOT_CREATE, { deviceId: activeDeviceId, name: snapName })
      await queryClient.invalidateQueries({ queryKey: ['snapshots'] })
      pushToast({ title: 'Snapshot Created', description: snapName, variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Snapshot failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const columns = useMemo<ColumnDef<PackageEntry>[]>(
    () => [
      {
        id: 'select',
        header: '',
        size: 40,
        enableSorting: false,
        cell: ({ row }) => {
          const pkgId = row.original.packageId
          const checked = batchQueue.includes(pkgId)
          return (
            <input
              type="checkbox"
              checked={checked}
              onChange={() => toggleBatchPackage(pkgId)}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-[#e83d50] cursor-pointer"
            />
          )
        }
      },
      {
        accessorKey: 'packageId',
        header: 'Package ID',
        size: 270,
        cell: ({ row }) => (
          <div className="min-w-0">
            <button title={row.original.packageId} className="block max-w-full break-all text-left font-mono text-xs font-medium text-slate-800 hover:underline" onClick={() => setInspectedPackage(row.original.packageId)}>{row.original.packageId}</button>
            <div className="text-[11px] text-slate-400">
              {row.original.isSystem ? 'System' : '3rd-Party'}
              {row.original.listCategory ? ` • ${row.original.listCategory}` : ''}
            </div>
          </div>
        )
      },
      {
        accessorKey: 'removalTier',
        header: 'Risk Tier',
        size: 120,
        cell: ({ row }) => (
          <Badge tone={tierTone(row.original.removalTier)}>{row.original.removalTier}</Badge>
        )
      },
      {
        accessorKey: 'state',
        header: 'State',
        size: 110,
        cell: ({ row }) => <Badge tone={stateTone(row.original.state)}>{row.original.state}</Badge>
      },
      {
        id: 'safety',
        header: 'Safety',
        size: 80,
        accessorFn: (row) => (row.neededBy.length > 0 ? 2 : row.removalTier === 'Recommended' ? 0 : 1),
        cell: ({ row }) => {
          const hasDeps = row.original.neededBy.length > 0
          const isSafe = row.original.removalTier === 'Recommended' && !hasDeps
          return (
            <span
              title={
                hasDeps
                  ? `Needed by: ${row.original.neededBy.join(', ')}`
                  : isSafe
                    ? 'Catalog recommendation; review device dependencies'
                    : 'Review before removal'
              }
              className={cn(
                'inline-flex h-6 w-6 items-center justify-center rounded-full border',
                hasDeps
                  ? 'border-rose-200 bg-rose-50 text-rose-500'
                  : isSafe
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-500'
                    : 'border-slate-200 bg-slate-50 text-slate-400'
              )}
            >
              {hasDeps ? <AlertTriangle className="h-3 w-3" /> : <Flag className="h-3 w-3" />}
            </span>
          )
        }
      },
      {
        accessorKey: 'description',
        header: 'Description',
        size: 380,
        cell: ({ row }) => (
          <div className="line-clamp-2 text-xs text-slate-500">
            {row.original.description || 'No catalog description available.'}
          </div>
        )
      },
      {
        id: 'actions',
        header: '',
        size: 56,
        enableSorting: false,
        cell: ({ row }) => (
          <button
            type="button"
            title="Pull/Backup APK"
            onClick={() => void handlePullApk(row.original.packageId)}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[#e83d50] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        )
      }
    ],
    [batchQueue, toggleBatchPackage]
  )

  const table = useReactTable({
    data: filtered,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel()
  })

  const tableContainerRef = useRef<HTMLDivElement>(null)
  const { rows } = table.getRowModel()
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => tableContainerRef.current,
    estimateSize: () => 54,
    overscan: 12
  })

  return (
    <div className="flex h-full flex-col gap-5">
      {/* Page Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{cleanup ? 'Debloat & Cleanup' : 'Packages'}</h1>
            {uadQuery.data && (
              <span className="rounded-full border border-slate-200 bg-workspace-card px-2.5 py-0.5 font-mono text-[11px] text-slate-500">
                Catalog: {uadQuery.data.totalPackages} entries
              </span>
            )}
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            {(
              [
                { id: 'ALL', label: 'All Apps' },
                { id: 'SYSTEM', label: 'System' },
                { id: 'USER', label: '3rd-Party' }
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setScopePill(pill.id)}
                className={cn(
                  'rounded-full px-3.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                  scopePill === pill.id
                    ? 'bg-[#b52e40] text-white shadow-2xs'
                    : 'border border-slate-200 bg-workspace-card text-slate-600 hover:bg-slate-50'
                )}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setWizardOpen(true)}>
            <Sparkles className="h-3.5 w-3.5 text-[#e83d50]" />
            Find &amp; Disable Bloatware
          </Button>
          <Button variant="outline" disabled={syncingUad} onClick={() => void handleSyncUad()}>
            <RefreshCw className={`h-3.5 w-3.5 ${syncingUad ? 'animate-spin' : ''}`} />
            Update catalog
          </Button>
          {batchQueue.length > 0 && (
            <Button variant="cyan" onClick={() => setDrawerOpen(true)}>
              <Layers className="h-3.5 w-3.5" />
              Batch ({batchQueue.length})
            </Button>
          )}
          <Button variant="primary" onClick={() => setApkModalOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Install APK
          </Button>
        </div>
      </div>

      <div className="package-metrics">
        {[
          ['Total packages', stats.total], ['System', stats.total - stats.thirdParty],
          ['User', stats.thirdParty], ['Disabled / removed', stats.disabledOrUninstalled],
          ['Recommended', uadQuery.data?.totalPackages ? stats.rec : 'Unavailable']
        ].map(([label, value]) => <div key={label}><span>{label}</span><strong>{packagesQuery.isSuccess ? value : 'Unavailable'}</strong></div>)}
      </div>

      {/* Tabbed View + Toolbar + Full-Width Table */}
      <div className="flex min-h-[420px] flex-1 flex-col rounded-lg border border-slate-200 bg-workspace-card shadow-2xs">
        {/* View Switcher Tabs (Table | Board) */}
        <div className="flex items-center gap-6 border-b border-slate-100 px-4 pt-3">
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={cn(
              'flex items-center gap-1.5 border-b-2 pb-2.5 text-xs font-semibold transition-colors cursor-pointer',
              viewMode === 'table'
                ? 'border-[#e83d50] text-[#e83d50]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            )}
          >
            <Table2 className="h-3.5 w-3.5" />
            Table
          </button>
          <button
            type="button"
            onClick={() => setViewMode('board')}
            className={cn(
              'flex items-center gap-1.5 border-b-2 pb-2.5 text-xs font-semibold transition-colors cursor-pointer',
              viewMode === 'board'
                ? 'border-[#e83d50] text-[#e83d50]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            )}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            Board
          </button>
        </div>

        {/* Sub-tabs + Right-Aligned Inline Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5">
          <div className="flex items-center gap-5">
            {(
              [
                { id: 'all', label: 'All packages' },
                { id: 'safe', label: 'Recommended' },
                { id: 'disabled', label: 'Disabled' },
                { id: 'user', label: '3rd party' }
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={cn(
                  'border-b-2 pb-1 text-xs font-semibold transition-colors cursor-pointer',
                  subTab === t.id
                    ? 'border-[#e83d50] text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-48">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search..."
                className="h-7 pl-8 text-xs"
              />
            </div>

            <Button size="xs" variant="ghost" onClick={() => setApkModalOpen(true)}>
              <FileArchive className="h-3.5 w-3.5 text-slate-500" />
              Import APK
            </Button>

            <Button
              size="xs"
              variant="ghost"
              disabled={!isReady}
              onClick={() => void handleQuickSnapshot()}
            >
              <Camera className="h-3.5 w-3.5 text-slate-500" />
              Snapshot
            </Button>

            <Button
              size="xs"
              variant={showFilters ? 'outline' : 'ghost'}
              onClick={() => setShowFilters((v) => !v)}
            >
              <Filter className="h-3.5 w-3.5 text-slate-500" />
              Filters
            </Button>
          </div>
        </div>

        {/* Optional Collapsible Filter Strip */}
        {showFilters && (
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-2 text-xs">
            <select
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value)}
              className="h-7 rounded-md border border-slate-200 bg-workspace-card px-2 text-xs text-slate-700 focus:border-[#e83d50] focus:outline-none"
            >
              <option value="ALL">All Tiers</option>
              <option value="Recommended">Recommended</option>
              <option value="Advanced">Advanced</option>
              <option value="Expert">Expert</option>
              <option value="Unsafe">Unsafe</option>
              <option value="Unknown">Unknown</option>
            </select>

            <select
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value)}
              className="h-7 rounded-md border border-slate-200 bg-workspace-card px-2 text-xs text-slate-700 focus:border-[#e83d50] focus:outline-none"
            >
              <option value="ALL">All States</option>
              <option value="enabled">Enabled</option>
              <option value="disabled">Disabled</option>
              <option value="uninstalled">Uninstalled</option>
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-7 rounded-md border border-slate-200 bg-workspace-card px-2 text-xs text-slate-700 focus:border-[#e83d50] focus:outline-none"
            >
              <option value="ALL">All Categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <span className="ml-auto font-mono text-[11px] text-slate-500">
              {filtered.length} / {allPackages.length} packages
            </span>
          </div>
        )}

        {/* Table or Board View */}
        {!isReady ? (
          <div className="flex flex-1 items-center justify-center py-12 text-xs text-slate-400">
            Connect an authorized Android device to inspect installed packages.
          </div>
        ) : packagesQuery.isLoading ? (
          <div className="flex flex-1 items-center justify-center py-12 text-xs text-slate-400">
            Loading package list from device...
          </div>
        ) : packagesQuery.isError ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-slate-500"><AlertTriangle size={24}/><span>Package list unavailable.</span><Button onClick={() => void packagesQuery.refetch()}>Retry</Button></div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-sm text-slate-500"><Package size={30}/><strong className="text-slate-800">{subTab === 'safe' && !uadQuery.data?.totalPackages ? 'Recommendation catalog unavailable' : 'No matching packages'}</strong><span>{subTab === 'safe' && !uadQuery.data?.totalPackages ? 'Update the catalog to review package recommendations.' : 'Try changing the package filters or search.'}</span>{subTab === 'safe' && !uadQuery.data?.totalPackages && <Button disabled={syncingUad} onClick={() => void handleSyncUad()}>Update catalog</Button>}</div>
        ) : viewMode === 'board' ? (
          <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-4">
            {(['Recommended', 'Advanced', 'Expert', 'Unsafe'] as const).map((tier) => {
              const items = filtered.filter((p) => p.removalTier === tier)
              return (
                <div
                  key={tier}
                  className="flex flex-col rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                >
                  <div className="mb-2.5 flex items-center justify-between">
                    <Badge tone={tierTone(tier)}>{tier}</Badge>
                    <span className="font-mono text-xs font-semibold text-slate-500">
                      {items.length}
                    </span>
                  </div>
                  <div className="max-h-96 space-y-2 overflow-y-auto">
                    {items.slice(0, 60).map((pkg) => {
                      const checked = batchQueue.includes(pkg.packageId)
                      return (
                        <div
                          key={pkg.packageId}
                          className="rounded-md border border-slate-200 bg-workspace-card p-2.5 shadow-2xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="truncate font-mono text-[11px] font-semibold text-slate-800">
                              {pkg.packageId}
                            </span>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleBatchPackage(pkg.packageId)}
                              className="mt-0.5 h-3.5 w-3.5 accent-[#e83d50] cursor-pointer"
                            />
                          </div>
                          <div className="mt-1 line-clamp-2 text-[11px] text-slate-500">
                            {pkg.description || 'No UAD-ng description'}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div ref={tableContainerRef} className="flex-1 overflow-auto">
            <div className="min-w-[680px]">
              <div className="sticky top-0 z-10 grid grid-cols-[36px_minmax(175px,1.2fr)_104px_88px_60px_minmax(155px,1.5fr)_40px] items-center border-b border-slate-200 bg-slate-50/95 px-3 py-2.5 text-[11px] font-semibold text-slate-500">
                {table.getHeaderGroups()[0].headers.map((header) => {
                  const canSort = header.column.getCanSort()
                  return (
                    <button
                      key={header.id}
                      type="button"
                      disabled={!canSort}
                      onClick={canSort ? header.column.getToggleSortingHandler() : undefined}
                      className={cn(
                        'flex items-center gap-1 text-left',
                        canSort ? 'hover:text-slate-800 cursor-pointer' : 'cursor-default'
                      )}
                    >
                      {flexRender(header.column.columnDef.header, header.getContext())}
                      {canSort && <ArrowUpDown className="h-3 w-3 text-slate-400" />}
                    </button>
                  )
                })}
              </div>

              <div
                style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative' }}
              >
                {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                  const row = rows[virtualRow.index]
                  const selected = batchQueue.includes(row.original.packageId)
                  return (
                    <div
                      key={row.id}
                      data-index={virtualRow.index}
                      ref={rowVirtualizer.measureElement}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        minHeight: `${virtualRow.size}px`,
                        transform: `translateY(${virtualRow.start}px)`
                      }}
                      className={cn(
                        'grid grid-cols-[36px_minmax(175px,1.2fr)_104px_88px_60px_minmax(155px,1.5fr)_40px] items-center border-b border-slate-100 px-3 py-2 text-xs transition-colors hover:bg-slate-50',
                        selected && 'bg-emerald-50/40'
                      )}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <div key={cell.id} className="min-w-0 pr-2">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </div>
                      ))}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Batch Queue Slide-over Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/60">
          <div className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-workspace-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  Batch Queue ({batchQueue.length})
                </div>
                <div className="text-[11px] text-slate-500">
                  Disable is fully reversible; uninstall removes for user 0.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
              {selectedEntries.map((pkg) => (
                <div
                  key={pkg.packageId}
                  className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono font-medium text-slate-800">
                      {pkg.packageId}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5">
                      <Badge tone={tierTone(pkg.removalTier)}>{pkg.removalTier}</Badge>
                      <Badge tone={stateTone(pkg.state)}>{pkg.state}</Badge>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleBatchPackage(pkg.packageId)}
                    className="ml-2 rounded p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            {progressInfo && (
              <div className="border-t border-slate-200 bg-slate-50 px-4 py-2 font-mono text-[11px] text-sky-600">
                Running {progressInfo.action}: {progressInfo.current}/{progressInfo.total} (
                {progressInfo.packageId})
              </div>
            )}

            <div className="space-y-2 border-t border-slate-200 p-4">
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="primary"
                  disabled={batchBusy || batchQueue.length === 0}
                  onClick={() => triggerBatchAction('disable')}
                >
                  Disable Selected
                </Button>
                <Button
                  variant="cyan"
                  disabled={batchBusy || batchQueue.length === 0}
                  onClick={() => triggerBatchAction('enable')}
                >
                  Enable Selected
                </Button>
                <Button
                  variant="outline"
                  disabled={batchBusy || batchQueue.length === 0}
                  onClick={() => triggerBatchAction('restore')}
                >
                  Restore (install-existing)
                </Button>
                <Button
                  variant="danger"
                  disabled={batchBusy || batchQueue.length === 0}
                  onClick={() => triggerBatchAction('uninstall')}
                >
                  Uninstall (--user 0)
                </Button>
              </div>
              <Button
                variant="ghost"
                size="xs"
                className="w-full"
                disabled={batchBusy}
                onClick={() => {
                  clearBatchQueue()
                  setDrawerOpen(false)
                }}
              >
                Clear Selection
              </Button>
            </div>
          </div>
        </div>
      )}

      <Modal open={Boolean(inspectedPackage)} onOpenChange={open => { if (!open) setInspectedPackage(null) }} title="Package inspection" description={inspectedPackage ?? ''}>
        {detailQuery.isFetching ? <p>Reading installed package metadata...</p> : detailQuery.error ? <p className="text-red-700">{String(detailQuery.error)}</p> : detailQuery.data && <div className="space-y-4 text-sm max-h-[60vh] overflow-auto">
          <dl className="grid grid-cols-2 gap-2"><dt>Version</dt><dd>{detailQuery.data.versionName ?? 'Unavailable'}</dd><dt>Version code</dt><dd>{detailQuery.data.versionCode ?? 'Unavailable'}</dd><dt>Target SDK</dt><dd>{detailQuery.data.targetSdk ?? 'Unavailable'}</dd><dt>APK components</dt><dd>{detailQuery.data.apkPaths.length}</dd></dl>
          <h3 className="font-semibold">Installed APK paths</h3><ul className="space-y-1 break-all">{detailQuery.data.apkPaths.map(path => <li key={path}>{path}</li>)}</ul>
          <h3 className="font-semibold">Observed Android permissions</h3><ul className="space-y-1 font-mono text-xs break-all">{detailQuery.data.permissions.map(permission => <li key={permission}>{permission}</li>)}</ul>
          <Button onClick={() => inspectedPackage && void handlePullApk(inspectedPackage)}>Export APK set with checksums</Button>
        </div>}
      </Modal>
      <ApkDropzoneModal
        open={apkModalOpen}
        onOpenChange={setApkModalOpen}
        deviceId={activeDeviceId}
        isReady={isReady}
        onInstalled={() => void queryClient.invalidateQueries({ queryKey: ['packages', activeDeviceId] })}
      />

      <BloatwareWizardModal
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        deviceId={activeDeviceId}
        isReady={isReady}
      />

      <RiskWarningDialog
        open={riskModal.open}
        onOpenChange={(open) => setRiskModal((prev) => ({ ...prev, open }))}
        action={riskModal.action}
        packages={selectedEntries}
        busy={batchBusy}
        onCreateSnapshotFirst={handleCreateSnapshotFirst}
        onConfirm={() => runBatch(riskModal.action)}
      />
    </div>
  )
}
