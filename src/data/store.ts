import { useEffect, useSyncExternalStore } from 'react'
import { showToast } from '../components/toast'
import { addedInSheetBatch, fromOldLounge, newLoungeEntry } from '../domain/lounge'
import {
  buyAgainFromScore,
  computeScore,
  convertToBook,
  emptyRatings,
  ratingsFromMarks,
  restoreOldScore,
  scoreFromMarks,
} from '../domain/scoring'
import { processPhoto } from '../photos/pipeline'
import { requestPersist } from '../pwa/storage'
import { seedVersion } from '../seed/version.json'
import { newPhoto, newSmoke, withSmokeDefaults } from './factories'
import { IdbRepository, nowIso, type RecordBatch, type Repository } from './repository'
import { type SeedCatalog, seedCatalog } from './seed'
import {
  CIGAR_DEFAULTS,
  type Cigar,
  type CustomTag,
  type Lot,
  type LoungeEntry,
  type Meta,
  type Photo,
  type PhotoKind,
  type Prelight,
  type PriceTier,
  type RecordMap,
  type Smoke,
  STORE_NAMES,
  type StoreName,
  type Third,
  type ThirdKey,
  type WishlistItem,
} from './types'

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

export interface State {
  ready: boolean
  loadError: string | null
  cigars: Map<string, Cigar>
  smokes: Map<string, Smoke>
  lots: Map<string, Lot>
  wishlist: Map<string, WishlistItem>
  customTags: Map<string, CustomTag>
  photos: Map<string, Photo>
}

export interface SaveState {
  status: SaveStatus
  message: string | null
}

let state: State = {
  ready: false,
  loadError: null,
  cigars: new Map(),
  smokes: new Map(),
  lots: new Map(),
  wishlist: new Map(),
  customTags: new Map(),
  photos: new Map(),
}

// "Saving" and "Saved" have their own signal. A save changes the records once; the two
// status changes that follow redraw only the small badge that shows them.
let saveState: SaveState = { status: 'idle', message: null }
const saveListeners = new Set<() => void>()

function setSave(next: SaveState) {
  if (next.status === saveState.status && next.message === saveState.message) return
  saveState = next
  for (const listener of saveListeners) listener()
}

export function useSaveStatus(): SaveState {
  return useSyncExternalStore(
    (listener) => {
      saveListeners.add(listener)
      return () => saveListeners.delete(listener)
    },
    () => saveState,
  )
}

let repo: Repository | null = null
const listeners = new Set<() => void>()

function setState(next: Partial<State>) {
  state = { ...state, ...next }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getState(): State {
  return state
}

export function useStore(): State {
  return useSyncExternalStore(subscribe, getState)
}

/** Whether the journal has opened. The shell reads only this, so a save never redraws it. */
export function useReady(): boolean {
  return useSyncExternalStore(subscribe, () => state.ready)
}

export function useLoadError(): string | null {
  return useSyncExternalStore(subscribe, () => state.loadError)
}

export function getRepo(): Repository {
  if (!repo) throw new Error('The journal is not open yet')
  return repo
}

const PHOTO_BYTES_KEEP_DAYS = 30

export async function initStore(options: { repository?: Repository } = {}) {
  try {
    repo = options.repository ?? (await IdbRepository.open())
    // The cigar list is a big file. It is only loaded when this device is behind it.
    if (((await repo.getMeta('seedVersion')) ?? 0) < seedVersion) {
      const { default: catalog } = await import('../seed/catalog.json')
      await seedCatalog(repo, catalog as SeedCatalog)
    }
    await Promise.all([reloadFromDisk(), primeMeta(repo)])
    await clearLoungeSheetBatch()
    await clearOldLounge()
    const converted = await convertOldScores()
    setState({ ready: true })
    if (converted > 0) {
      showToast(
        {
          message: `${converted} old ${converted === 1 ? 'score' : 'scores'} moved to the new sheet. Each kept its score.`,
        },
        6000,
      )
    }
    void purgeOldPhotoBytes()
  } catch (error) {
    setState({ loadError: describeError(error) })
  }
}

// Ids saved while a re-read is under way. The read may have picked up the copy from
// just before the save, so those records keep what is in memory.
let reloading = 0
const savedDuringReload = new Map<StoreName, Set<string>>()

function noteSavedDuringReload(batch: RecordBatch) {
  if (reloading === 0) return
  for (const name of STORE_NAMES) {
    const records = batch[name]
    if (!records?.length) continue
    let ids = savedDuringReload.get(name)
    if (!ids) {
      ids = new Set()
      savedDuringReload.set(name, ids)
    }
    for (const record of records) ids.add(record.id)
  }
}

/** Re-reads every record store. Used at startup and after an import or restore. */
export async function reloadFromDisk() {
  reloading += 1
  try {
    await readAllStores()
  } finally {
    reloading -= 1
    if (reloading === 0) savedDuringReload.clear()
  }
}

async function readAllStores() {
  const r = getRepo()
  const [cigars, smokes, lots, wishlist, customTags, photos] = await Promise.all([
    r.getAll('cigars'),
    r.getAll('smokes'),
    r.getAll('lots'),
    r.getAll('wishlist'),
    r.getAll('customTags'),
    r.getAll('photos'),
  ])
  const toMap = <S extends StoreName>(name: S, rows: RecordMap[S][]) => {
    const map = new Map(rows.map((row) => [row.id, row]))
    const current = state[name] as Map<string, RecordMap[S]>
    for (const id of savedDuringReload.get(name) ?? []) {
      const mine = current.get(id)
      if (mine) map.set(id, mine)
    }
    return map
  }
  setState({
    // Cigars saved before the researched fields existed get them as empty.
    cigars: toMap('cigars', cigars.map(withCigarDefaults)),
    // Smokes saved before the size, aroma, and note fields existed get them as empty.
    smokes: toMap('smokes', smokes.map(withSmokeDefaults)),
    lots: toMap('lots', lots),
    wishlist: toMap('wishlist', wishlist),
    customTags: toMap('customTags', customTags),
    photos: toMap('photos', photos),
  })
}

function withCigarDefaults(cigar: Cigar): Cigar {
  return { ...CIGAR_DEFAULTS, ...cigar }
}

/**
 * Takes records that sync just wrote to disk into memory. A record already here with the
 * same or a newer updatedAt stays as it is. Nothing is written by this.
 */
export function absorbRecords(batch: RecordBatch) {
  const next: Partial<State> = {}
  for (const name of STORE_NAMES) {
    const records = batch[name]
    if (!records?.length) continue
    const current = state[name] as Map<string, RecordMap[typeof name]>
    let map: Map<string, RecordMap[typeof name]> | null = null
    for (const record of records) {
      const mine = current.get(record.id)
      if (mine && mine.updatedAt >= record.updatedAt) continue
      map ??= new Map(current)
      const shaped =
        name === 'cigars'
          ? withCigarDefaults(record as Cigar)
          : name === 'smokes'
            ? withSmokeDefaults(record as Smoke)
            : record
      map.set(record.id, shaped as RecordMap[typeof name])
    }
    // biome-ignore lint/suspicious/noExplicitAny: map type is paired with the store name
    if (map) (next as any)[name] = map
  }
  if (Object.keys(next).length > 0) setState(next)
}

// Photos that arrived from the other device. Cards still waiting on one look again.
let photoBytesVersion = 0
const photoBytesListeners = new Set<() => void>()

export function photoBytesArrived() {
  photoBytesVersion += 1
  for (const listener of photoBytesListeners) listener()
}

export function usePhotoBytesVersion(): number {
  return useSyncExternalStore(
    (listener) => {
      photoBytesListeners.add(listener)
      return () => photoBytesListeners.delete(listener)
    },
    () => photoBytesVersion,
  )
}

async function purgeOldPhotoBytes() {
  const cutoff = new Date(Date.now() - PHOTO_BYTES_KEEP_DAYS * 86_400_000).toISOString()
  const old = [...state.photos.values()].filter((p) => p.deletedAt && p.deletedAt < cutoff)
  if (old.length > 0) await getRepo().deletePhotoBytes(old.map((p) => p.id))
}

export function describeError(error: unknown): string {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return 'Storage is full. Export a backup, then free up space.'
  }
  if (error instanceof Error && error.message) return error.message
  return 'Something went wrong while saving.'
}

// Writes go to memory and to disk in the same tick as the tap. The browser runs
// transactions on the same stores in the order they were started, so order is kept
// without waiting on the one before. "Saved" shows only after the last one completes.
let queue: Promise<void> = Promise.resolve()
let pending = 0
let firstSaveDone = false
const savedListeners = new Set<() => void>()

/** Tells sync that something was just saved on this device. */
export function onSaved(listener: () => void): () => void {
  savedListeners.add(listener)
  return () => savedListeners.delete(listener)
}
// True once any write in the current run of saves has failed, so a later success in the
// same run does not hide the error.
let runFailed = false

function persist(batch: RecordBatch): Promise<void> {
  if (pending === 0) runFailed = false
  pending += 1
  setSave({ status: 'saving', message: null })
  // Started right now, not after the previous write settles: a reload or a closed app
  // a moment after a tap must not be able to lose it.
  let write: Promise<void>
  try {
    write = getRepo().putMany(batch)
  } catch (error) {
    write = Promise.reject(error)
  }
  const settled = write.then(
    () => {
      pending -= 1
      if (pending === 0 && !runFailed) {
        setSave({ status: 'saved', message: null })
      }
      if (!firstSaveDone) {
        firstSaveDone = true
        void requestPersist(getRepo())
      }
      for (const listener of savedListeners) listener()
    },
    (error) => {
      pending -= 1
      runFailed = true
      setSave({ status: 'error', message: describeError(error) })
    },
  )
  queue = Promise.all([queue, settled]).then(() => undefined)
  return settled
}

/** Resolves once everything queued so far is on disk. */
export function whenSaved(): Promise<void> {
  return queue
}

function withRecords(batch: RecordBatch): Partial<State> {
  const next: Partial<State> = {}
  for (const name of STORE_NAMES) {
    const records = batch[name]
    if (!records?.length) continue
    const map = new Map(state[name] as Map<string, RecordMap[typeof name]>)
    for (const record of records)
      map.set(record.id, record)
      // biome-ignore lint/suspicious/noExplicitAny: map type is paired with the store name
    ;(next as any)[name] = map
  }
  return next
}

/** Stamps updatedAt, updates memory, and queues the disk write. */
export function saveBatch(batch: RecordBatch): Promise<void> {
  const now = nowIso()
  const stamped: RecordBatch = {}
  for (const name of STORE_NAMES) {
    const records = batch[name]
    if (!records?.length) continue
    // biome-ignore lint/suspicious/noExplicitAny: record type is paired with the store name
    ;(stamped as any)[name] = records.map((record) => ({ ...record, updatedAt: now }))
  }
  noteSavedDuringReload(stamped)
  setState(withRecords(stamped))
  return persist(stamped)
}

export function saveRecord<S extends StoreName>(store: S, record: RecordMap[S]): Promise<void> {
  return saveBatch({ [store]: [record] } as RecordBatch)
}

export function patchSmoke(id: string, patch: Partial<Smoke>): Promise<void> {
  const current = state.smokes.get(id)
  if (!current) return Promise.resolve()
  const next = { ...current, ...patch }
  // Only a smoke still on the old 1 to 10 scales takes its score from its ratings.
  if (patch.ratings && next.rubricVersion !== 3) {
    next.score = computeScore(next.ratings)?.exact ?? null
  }
  return saveRecord('smokes', next)
}

/**
 * Gives one trait on the scoresheet its points. The four section ratings and the score
 * follow in the same save. A smoke whose old 1 to 10 score was kept holds that score until
 * all 15 traits are answered, so a stray tap never changes it.
 */
export function markSmoke(id: string, key: string, points: number): Promise<void> {
  const current = state.smokes.get(id)
  if (!current || current.marks[key] === points) return Promise.resolve()
  // Answers from the ten-item sheet were positions, not points. They never carry over.
  const marks = { ...(current.rubricVersion === 2 ? {} : current.marks), [key]: points }
  const score = scoreFromMarks(marks)
  const keepsOldScore = current.rubricVersion === 1 && current.score !== null
  if (keepsOldScore && !score) return saveRecord('smokes', { ...current, marks })
  const before = current.rubricVersion === 3 ? current.ratings : emptyRatings()
  return saveRecord('smokes', {
    ...current,
    marks,
    ratings: ratingsFromMarks(before, marks),
    score: score?.exact ?? null,
    rubricVersion: 3,
    wouldBuyAgain: score ? buyAgainFromScore(score.shown) : current.wouldBuyAgain,
  })
}

/**
 * Brings every smoke scored an older way onto the 15-trait sheet. Runs when the journal
 * opens. Each smoke keeps the score it shows. Doing it again finds nothing.
 */
export async function convertOldScores(): Promise<number> {
  const changed: Smoke[] = []
  let scored = 0
  for (const smoke of state.smokes.values()) {
    const patch = convertToBook(smoke)
    if (!patch) continue
    changed.push({ ...smoke, ...patch })
    if (smoke.score !== null) scored += 1
  }
  if (changed.length > 0) await saveBatch({ smokes: changed })
  return scored
}

/** Puts every converted smoke back to the score it was given. Returns how many. */
export async function restoreOldScores(): Promise<number> {
  const changed: Smoke[] = []
  for (const smoke of state.smokes.values()) {
    const patch = restoreOldScore(smoke)
    if (patch) changed.push({ ...smoke, ...patch })
  }
  if (changed.length > 0) await saveBatch({ smokes: changed })
  return changed.length
}

/** Converts again the smokes whose old score was put back. Returns how many. */
export async function convertKeptScores(): Promise<number> {
  const changed: Smoke[] = []
  for (const smoke of state.smokes.values()) {
    if (!smoke.scoreKept) continue
    const patch = convertToBook({ ...smoke, scoreKept: false })
    if (patch) changed.push({ ...smoke, ...patch, scoreKept: false })
  }
  if (changed.length > 0) await saveBatch({ smokes: changed })
  return changed.length
}

export function softDelete<S extends StoreName>(store: S, id: string): Promise<void> {
  const current = (state[store] as Map<string, RecordMap[S]>).get(id)
  if (!current) return Promise.resolve()
  return saveRecord(store, { ...current, deletedAt: nowIso() })
}

export function restoreRecord<S extends StoreName>(store: S, id: string): Promise<void> {
  const current = (state[store] as Map<string, RecordMap[S]>).get(id)
  if (!current) return Promise.resolve()
  return saveRecord(store, { ...current, deletedAt: null })
}

/** Deletes a smoke and its photos together. Returns what Undo needs. */
export function deleteSmoke(id: string): { undo: () => Promise<void> } {
  const smoke = state.smokes.get(id)
  if (!smoke) return { undo: () => Promise.resolve() }
  const now = nowIso()
  const photos = [...state.photos.values()].filter((p) => p.smokeId === id && !p.deletedAt)
  void saveBatch({
    smokes: [{ ...smoke, deletedAt: now }],
    photos: photos.map((p) => ({ ...p, deletedAt: now })),
  })
  return {
    undo: () => {
      const latest = getState()
      const back = latest.smokes.get(id)
      if (!back) return Promise.resolve()
      return saveBatch({
        smokes: [{ ...back, deletedAt: null }],
        photos: photos.flatMap((p) => {
          const current = latest.photos.get(p.id)
          return current ? [{ ...current, deletedAt: null }] : []
        }),
      })
    },
  }
}

export function photosForSmoke(photos: Map<string, Photo>, smokeId: string): Photo[] {
  return [...photos.values()]
    .filter((p) => p.smokeId === smokeId && !p.deletedAt)
    .sort((a, b) => a.order - b.order)
}

/** Compresses on the device, stores the bytes, then the record. Text is never blocked by this. */
export async function addPhoto(smokeId: string, file: Blob, kind: PhotoKind): Promise<Photo> {
  const processed = await processPhoto(file)
  const order = photosForSmoke(state.photos, smokeId).length
  const photo = newPhoto(
    smokeId,
    kind,
    { width: processed.width, height: processed.height, byteSize: processed.full.byteLength },
    order,
  )
  await getRepo().putPhotoBytes(
    { id: photo.id, mime: 'image/jpeg', bytes: processed.full },
    { id: photo.id, mime: 'image/jpeg', bytes: processed.thumb },
  )
  await saveRecord('photos', photo)
  return photo
}

/** Where a log picks up: the quick flow's scores, or the full log's first step. */
export function logPath(smoke: Pick<Smoke, 'id' | 'draftStep'>): string {
  return `/log/${smoke.id}/${smoke.draftStep ?? 'scores'}`
}

/** Starts a log for a cigar from outside the picker, in the mode used last time. Returns its path. */
export async function startLog(cigarId: string, lotId: string | null = null): Promise<string> {
  const mode = (await getRepo().getMeta('lastLogMode')) ?? 'full'
  const draftStep = mode === 'full' ? 'full/prelight' : 'scores'
  const smoke = newSmoke(cigarId, { lotId, mode, draftStep })
  void saveRecord('smokes', smoke)
  return logPath(smoke)
}

// The lounge humidor: an entry on the cigar record, so no new store or table is needed.
export function addToLounge(cigarId: string, fields: Partial<LoungeEntry> = {}): Promise<void> {
  const cigar = state.cigars.get(cigarId)
  if (!cigar) return Promise.resolve()
  const lounge = cigar.lounge ? { ...cigar.lounge, ...fields } : newLoungeEntry(fields)
  return saveRecord('cigars', { ...cigar, lounge })
}

/**
 * Puts several cigars on the lounge list in one write, all with the same shelf note. One
 * already on the list keeps its entry and only takes the shelf when one is given. Returns
 * how many were new and an Undo that restores every record as it was.
 */
export function addManyToLounge(
  cigarIds: Iterable<string>,
  fields: Partial<LoungeEntry> = {},
): { added: number; undo: () => Promise<void> } {
  const before: Cigar[] = []
  const after: Cigar[] = []
  let added = 0
  for (const id of cigarIds) {
    const cigar = state.cigars.get(id)
    if (!cigar || cigar.deletedAt) continue
    before.push(cigar)
    if (cigar.lounge) {
      const patch = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== ''))
      after.push({ ...cigar, lounge: { ...cigar.lounge, ...patch } })
    } else {
      after.push({ ...cigar, lounge: newLoungeEntry(fields) })
      added += 1
    }
  }
  if (after.length > 0) void saveBatch({ cigars: after })
  return { added, undo: () => (before.length ? saveBatch({ cigars: before }) : Promise.resolve()) }
}

/**
 * Takes off the sticks the old "Add them" button put on in one tap. Runs at startup, before
 * sync, so the cleared copies are the newer ones. Doing it again finds nothing.
 */
export async function clearLoungeSheetBatch(): Promise<number> {
  const clearing = [...state.cigars.values()].filter(addedInSheetBatch)
  if (clearing.length === 0) return 0
  await saveBatch({ cigars: clearing.map((cigar) => ({ ...cigar, lounge: null })) })
  return clearing.length
}

/**
 * Empties the list he kept at his last lounge, for the move on 2026-12-07. Runs at startup,
 * before sync, so the cleared copies are the newer ones. A stick added since stays, and
 * doing it again finds nothing.
 */
export async function clearOldLounge(): Promise<number> {
  const clearing = [...state.cigars.values()].filter(fromOldLounge)
  if (clearing.length === 0) return 0
  await saveBatch({ cigars: clearing.map((cigar) => ({ ...cigar, lounge: null })) })
  return clearing.length
}

/** Takes a cigar off the lounge list. Returns what Undo needs to put it back. */
export function removeFromLounge(cigarId: string): { undo: () => Promise<void> } {
  const cigar = state.cigars.get(cigarId)
  const was = cigar?.lounge ?? null
  if (!cigar || !was) return { undo: () => Promise.resolve() }
  void saveRecord('cigars', { ...cigar, lounge: null })
  return { undo: () => addToLounge(cigarId, was) }
}

export function patchLounge(cigarId: string, patch: Partial<LoungeEntry>): Promise<void> {
  const cigar = state.cigars.get(cigarId)
  if (!cigar?.lounge) return Promise.resolve()
  return saveRecord('cigars', { ...cigar, lounge: { ...cigar.lounge, ...patch } })
}

/**
 * The price he read off the lounge shelf. A tier sets it and marks it checked. Null takes the
 * mark off and leaves the tier as it was.
 */
export function setShelfPrice(cigarId: string, tier: PriceTier | null): Promise<void> {
  const cigar = state.cigars.get(cigarId)
  if (!cigar) return Promise.resolve()
  return saveRecord(
    'cigars',
    tier === null
      ? { ...cigar, priceCheckedAt: null }
      : { ...cigar, priceTier: tier, priceCheckedAt: nowIso() },
  )
}

// Nested parts of a smoke are patched from the latest saved copy, so two quick edits
// to different fields never overwrite each other.
export function patchPrelight(id: string, patch: Partial<Prelight>): Promise<void> {
  const current = state.smokes.get(id)
  if (!current) return Promise.resolve()
  return patchSmoke(id, { prelight: { ...current.prelight, ...patch } })
}

export function patchThird(id: string, third: ThirdKey, patch: Partial<Third>): Promise<void> {
  const current = state.smokes.get(id)
  if (!current) return Promise.resolve()
  return patchSmoke(id, {
    thirds: { ...current.thirds, [third]: { ...current.thirds[third], ...patch } },
  })
}

// Device settings (meta) are not part of the record stores, so they get their own signal.
// The ones the screens read are kept in memory once loaded, so a screen shows the saved
// choice on its first frame instead of a default that flips a moment later.
const metaCache = new Map<keyof Meta, unknown>()
const metaListeners = new Set<() => void>()

function emitMeta() {
  for (const listener of metaListeners) listener()
}

function subscribeMeta(listener: () => void) {
  metaListeners.add(listener)
  return () => metaListeners.delete(listener)
}

/** The settings a screen needs at once. Read while the journal opens. */
const PRIMED: (keyof Meta)[] = ['lastExportAt', 'backupBannerSnoozedUntil', 'lastLogMode']

async function primeMeta(r: Repository) {
  await Promise.all(
    PRIMED.map(async (key) => {
      metaCache.set(key, await r.getMeta(key))
    }),
  )
}

export async function setMeta<K extends keyof Meta>(key: K, value: Meta[K]): Promise<void> {
  metaCache.set(key, value)
  emitMeta()
  await getRepo().setMeta(key, value)
}

/** A device setting, kept current as it changes. Undefined until loaded or when unset. */
export function useMeta<K extends keyof Meta>(key: K): Meta[K] | undefined {
  const value = useSyncExternalStore(subscribeMeta, () => metaCache.get(key) as Meta[K] | undefined)
  useEffect(() => {
    if (metaCache.has(key)) return
    let cancelled = false
    getRepo()
      .getMeta(key)
      .then((next) => {
        if (cancelled || metaCache.has(key)) return
        metaCache.set(key, next)
        emitMeta()
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [key])
  return value
}
