import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { newCigar, newSmoke } from '../src/data/factories'
import { IdbRepository } from '../src/data/repository'
import {
  absorbRecords,
  getState,
  initStore,
  patchSmoke,
  reloadFromDisk,
  whenSaved,
} from '../src/data/store'
import { syncOnce } from '../src/sync/engine'
import type { OutgoingRow, Remote, RemoteRow } from '../src/sync/remote'

let n = 0
const device = () => IdbRepository.open(`race-test-${++n}`)

const cigar = newCigar({
  id: 'seed-1',
  brand: 'Padron',
  line: '1964 Anniversary',
  source: 'seed',
  createdAt: '2026-10-10T00:00:00.000Z',
  updatedAt: '2026-10-10T00:00:00.000Z',
})

const at = (seconds: number) => new Date(Date.UTC(2026, 9, 10, 12, 0, seconds)).toISOString()

function serverWith(rows: RemoteRow[], beforeAnswer?: () => Promise<void>): Remote {
  return {
    async pull() {
      await beforeAnswer?.()
      return rows
    },
    async push(_rows: OutgoingRow[]) {},
    async uploadPhoto() {},
    async downloadPhoto() {
      return null
    },
    async removePhotos() {},
  }
}

describe('writing only what is newer', () => {
  it('adds new records, takes newer ones, and leaves a newer local copy alone', async () => {
    const repo = await device()
    const mine = { ...newSmoke(cigar.id, { summary: 'Mine' }), updatedAt: at(30) }
    const stale = { ...newSmoke(cigar.id, { summary: 'Old here' }), updatedAt: at(10) }
    await repo.putMany({ smokes: [mine, stale] })

    const fresh = { ...newSmoke(cigar.id, { summary: 'New' }), updatedAt: at(5) }
    const written = await repo.putManyIfNewer({
      smokes: [
        { ...mine, summary: 'Older from the server', updatedAt: at(20) },
        { ...stale, summary: 'Newer from the server', updatedAt: at(40) },
        fresh,
      ],
    })

    expect(written.smokes?.map((s) => s.summary).sort()).toEqual(['New', 'Newer from the server'])
    const after = new Map((await repo.getAll('smokes')).map((s) => [s.id, s.summary]))
    expect(after.get(mine.id)).toBe('Mine')
    expect(after.get(stale.id)).toBe('Newer from the server')
    expect(after.get(fresh.id)).toBe('New')
  })

  it('keeps the local copy on a tie', async () => {
    const repo = await device()
    const mine = { ...newSmoke(cigar.id, { summary: 'Mine' }), updatedAt: at(30) }
    await repo.putMany({ smokes: [mine] })
    const written = await repo.putManyIfNewer({ smokes: [{ ...mine, summary: 'Theirs' }] })
    expect(written.smokes).toBeUndefined()
    expect((await repo.getAll('smokes'))[0]?.summary).toBe('Mine')
  })
})

describe('an edit made while sync is running', () => {
  it('is not replaced by an older copy the pull was already carrying', async () => {
    const repo = await device()
    const smoke = { ...newSmoke(cigar.id, { summary: 'First' }), updatedAt: at(1) }
    await repo.putMany({ smokes: [smoke] })

    const fromServer: RemoteRow = {
      store: 'smokes',
      id: smoke.id,
      updatedAt: at(20),
      deleted: false,
      data: { ...smoke, summary: 'From the laptop', updatedAt: at(20) },
      serverAt: at(21),
    }
    // The edit lands on this device after the server answered and before the write.
    const server = serverWith([fromServer], async () => {
      await repo.putMany({ smokes: [{ ...smoke, summary: 'Typed just now', updatedAt: at(50) }] })
    })

    const pulled: string[] = []
    const result = await syncOnce(repo, server, undefined, (written) => {
      for (const s of written.smokes ?? []) pulled.push(s.summary)
    })

    expect(result.pulled).toBe(0)
    expect(pulled).toEqual([])
    expect((await repo.getAll('smokes'))[0]?.summary).toBe('Typed just now')
  })

  it('hands the screen exactly the records the pull wrote', async () => {
    const repo = await device()
    const smoke = { ...newSmoke(cigar.id, { summary: 'From the laptop' }), updatedAt: at(20) }
    const server = serverWith([
      {
        store: 'smokes',
        id: smoke.id,
        updatedAt: smoke.updatedAt,
        deleted: false,
        data: smoke,
        serverAt: at(21),
      },
    ])
    const seen: string[] = []
    await syncOnce(repo, server, undefined, (written) => {
      for (const s of written.smokes ?? []) seen.push(s.id)
    })
    expect(seen).toEqual([smoke.id])
  })
})

describe('the journal in memory', () => {
  it('opens, re-reads, and takes in synced records without writing anything', async () => {
    const repo = await device()
    const smoke = newSmoke(cigar.id, { status: 'complete', summary: 'First' })
    await repo.putMany({ cigars: [cigar], smokes: [smoke] })
    // The cigar list is already at this version, so nothing is seeded in the test.
    await repo.setMeta('seedVersion', Number.MAX_SAFE_INTEGER)

    const putMany = vi.spyOn(repo, 'putMany')
    const put = vi.spyOn(repo, 'put')
    await initStore({ repository: repo })
    expect(getState().loadError).toBeNull()
    expect(getState().ready).toBe(true)
    await reloadFromDisk()

    // A newer copy from sync shows up. An older one is ignored.
    // Dated from the smoke itself, so the test does not go stale as the calendar moves on.
    const later = new Date(Date.parse(smoke.updatedAt) + 60_000).toISOString()
    const newer = { ...smoke, summary: 'Newer', updatedAt: later }
    absorbRecords({ smokes: [newer] })
    expect(getState().smokes.get(smoke.id)?.summary).toBe('Newer')
    absorbRecords({ smokes: [{ ...smoke, summary: 'Older', updatedAt: at(1) }] })
    expect(getState().smokes.get(smoke.id)?.summary).toBe('Newer')

    expect(putMany).not.toHaveBeenCalled()
    expect(put).not.toHaveBeenCalled()
    // The seeded cigar still counts as untouched.
    const stored = (await repo.getAll('cigars'))[0]
    expect(stored?.updatedAt).toBe(stored?.createdAt)
  })

  it('keeps an edit saved while a re-read is still reading', async () => {
    const repo = await device()
    const smoke = newSmoke(cigar.id, { status: 'complete', summary: 'First' })
    await repo.putMany({ cigars: [cigar], smokes: [smoke] })
    await repo.setMeta('seedVersion', Number.MAX_SAFE_INTEGER)
    await initStore({ repository: repo })

    // The read of smokes returns what was on disk before the edit, and returns it late.
    const realGetAll = repo.getAll.bind(repo)
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    vi.spyOn(repo, 'getAll').mockImplementation(async (store) => {
      const rows = await realGetAll(store)
      if (store === 'smokes') await held
      return rows
    })

    const reading = reloadFromDisk()
    await new Promise((resolve) => setTimeout(resolve, 5))
    void patchSmoke(smoke.id, { summary: 'Typed during the read' })
    release()
    await reading
    await whenSaved()

    expect(getState().smokes.get(smoke.id)?.summary).toBe('Typed during the read')
    expect((await realGetAll('smokes'))[0]?.summary).toBe('Typed during the read')

    // The next edit builds on that copy, not on a stale one.
    await patchSmoke(smoke.id, { status: 'complete' })
    expect((await realGetAll('smokes'))[0]?.summary).toBe('Typed during the read')
  })
})

describe('searching the cigar list', () => {
  it('reads the records and changes none of them', async () => {
    const { filterCigars } = await import('../src/domain/cigars')
    const { closestCigars, searchCigars } = await import('../src/domain/search')
    const list = [cigar, newCigar({ brand: 'Oliva', line: 'Serie V', source: 'seed' })]
    const before = JSON.stringify(list)
    const filter = { query: 'padron 1964', strength: null, wrapper: null, only: 'all' as const }
    expect(filterCigars(list, filter, new Map()).map((c) => c.id)).toEqual([cigar.id])
    expect(searchCigars(list, 'oliva')).toHaveLength(1)
    expect(closestCigars(list, 'padrone anniversary')[0]?.id).toBe(cigar.id)
    // Asked twice: the kept search text gives the same answer.
    expect(searchCigars(list, 'OLIVA serie')).toHaveLength(1)
    expect(JSON.stringify(list)).toBe(before)
  })
})

describe('old scores when the journal opens', () => {
  it('are moved to the sheet once, keep the old numbers, and can be put back', async () => {
    const { convertKeptScores, restoreOldScores } = await import('../src/data/store')
    const repo = await device()
    const ratings = { appearance: 8, smoking: 7, flavor: 9, overall: 8.5 }
    const scored = newSmoke(cigar.id, {
      status: 'complete',
      ratings,
      score: 90.875,
      rubricVersion: 1,
    })
    // Saved before the sheet existed: the record has none of the new fields.
    const { marks: _m, oldRatings: _r, oldScore: _s, scoreKept: _k, ...legacy } = scored
    const unscored = newSmoke(cigar.id, { status: 'draft', rubricVersion: 1 })
    await repo.putMany({ cigars: [cigar], smokes: [legacy as typeof scored, unscored] })
    await repo.setMeta('seedVersion', Number.MAX_SAFE_INTEGER)

    await initStore({ repository: repo })
    await whenSaved()
    const after = getState().smokes.get(scored.id)
    expect(after?.rubricVersion).toBe(3)
    expect(Object.keys(after?.marks ?? {})).toHaveLength(15)
    expect(after?.oldScore).toBe(90.875)
    expect(after?.oldRatings).toEqual(ratings)
    expect(after?.score).toBe(91)
    expect(getState().smokes.get(unscored.id)?.updatedAt).toBe(unscored.updatedAt)
    const onDisk = (await repo.getAll('smokes')).find((s) => s.id === scored.id)
    expect(onDisk?.oldScore).toBe(90.875)

    // Opening again changes nothing more.
    const stamp = after?.updatedAt
    await initStore({ repository: repo })
    await whenSaved()
    expect(getState().smokes.get(scored.id)?.updatedAt).toBe(stamp)

    expect(await restoreOldScores()).toBe(1)
    const back = getState().smokes.get(scored.id)
    expect(back?.score).toBe(90.875)
    expect(back?.ratings).toEqual(ratings)
    expect(back?.scoreKept).toBe(true)
    // Put back on purpose, so the next opening leaves it alone.
    await initStore({ repository: repo })
    await whenSaved()
    expect(getState().smokes.get(scored.id)?.score).toBe(90.875)

    expect(await convertKeptScores()).toBe(1)
    expect(getState().smokes.get(scored.id)?.rubricVersion).toBe(3)
  })
})

describe('giving points on the sheet', () => {
  it('saves each tap, and scores the smoke when all 15 traits are in', async () => {
    const { markSmoke } = await import('../src/data/store')
    const { SHEET } = await import('../src/domain/scoring')
    const repo = await device()
    const smoke = newSmoke(cigar.id, { status: 'draft' })
    await repo.putMany({ cigars: [cigar], smokes: [smoke] })
    await repo.setMeta('seedVersion', Number.MAX_SAFE_INTEGER)
    await initStore({ repository: repo })

    for (const item of SHEET.slice(0, 14)) void markSmoke(smoke.id, item.key, item.max - 1)
    expect(getState().smokes.get(smoke.id)?.score).toBeNull()
    void markSmoke(smoke.id, 'price', 5)
    await whenSaved()
    const done = (await repo.getAll('smokes')).find((s) => s.id === smoke.id)
    expect(done?.score).toBe(100 - 14)
    expect(done?.rubricVersion).toBe(3)
    expect(done?.wouldBuyAgain).toBe('few')
    expect(done?.ratings.appearance).toBe(7.33)
  })

  it('holds a kept 1 to 10 score until the whole sheet is answered', async () => {
    const { markSmoke } = await import('../src/data/store')
    const { SHEET } = await import('../src/domain/scoring')
    const repo = await device()
    const ratings = { appearance: 7, smoking: 7, flavor: 7, overall: 7 }
    const kept = newSmoke(cigar.id, {
      status: 'complete',
      ratings,
      score: 85,
      rubricVersion: 1,
      scoreKept: true,
    })
    await repo.putMany({ cigars: [cigar], smokes: [kept] })
    await repo.setMeta('seedVersion', Number.MAX_SAFE_INTEGER)
    await initStore({ repository: repo })

    void markSmoke(kept.id, 'wrapper', 5)
    expect(getState().smokes.get(kept.id)?.score).toBe(85)
    expect(getState().smokes.get(kept.id)?.rubricVersion).toBe(1)
    for (const item of SHEET) void markSmoke(kept.id, item.key, item.max)
    await whenSaved()
    expect(getState().smokes.get(kept.id)?.score).toBe(100)
    expect(getState().smokes.get(kept.id)?.rubricVersion).toBe(3)
  })
})

describe('the move to a new lounge', () => {
  it('empties the old list once and keeps what is added after', async () => {
    const { newLoungeEntry, OLD_LOUNGE_BEFORE } = await import('../src/domain/lounge')
    const repo = await device()
    const old = newCigar({
      id: 'old-lounge',
      brand: 'CAO',
      line: 'Gold',
      lounge: newLoungeEntry({ shelf: 'Top' }, new Date('2026-11-02T18:00:00.000Z')),
    })
    // Dated when it was added, so the check below does not turn on two stamps in one millisecond.
    old.createdAt = '2026-11-02T18:00:00.000Z'
    old.updatedAt = '2026-11-02T18:00:00.000Z'
    const fresh = newCigar({
      id: 'new-lounge',
      brand: 'Oliva',
      line: 'Serie V',
      lounge: newLoungeEntry({}, new Date('2026-12-08T18:00:00.000Z')),
    })
    await repo.putMany({ cigars: [cigar, old, fresh] })
    await repo.setMeta('seedVersion', Number.MAX_SAFE_INTEGER)

    await initStore({ repository: repo })
    await whenSaved()
    expect(old.lounge && old.lounge.addedAt < OLD_LOUNGE_BEFORE).toBe(true)
    const cleared = getState().cigars.get(old.id)
    expect(cleared?.lounge).toBeNull()
    expect(cleared?.brand).toBe('CAO')
    expect(getState().cigars.get(fresh.id)?.lounge?.addedAt).toBe('2026-12-08T18:00:00.000Z')
    expect((await repo.getAll('cigars')).find((c) => c.id === old.id)?.lounge).toBeNull()
    // The newer copy is what sync sends to his other devices.
    expect((cleared?.updatedAt ?? '') > old.updatedAt).toBe(true)

    const stamp = cleared?.updatedAt
    await initStore({ repository: repo })
    await whenSaved()
    expect(getState().cigars.get(old.id)?.updatedAt).toBe(stamp)
    expect(getState().cigars.get(fresh.id)?.lounge).not.toBeNull()
  })
})
