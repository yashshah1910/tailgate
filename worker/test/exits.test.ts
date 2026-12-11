import { describe, expect, it } from 'vitest'

import { exitAvgPriceSql, exitFromLedger, exitSellSql, exitsOf } from '../src/exits'
import { createTestD1 } from './helpers/d1'

const W = 'Wallet111111111111111111111111111111111111'
const T = 'TokMint1111111111111111111111111111111111'

/** A small deterministic generator, so a failure reproduces. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
}

describe('exitsOf', () => {
  it('finds the same exit as the SQL rule, on random histories with ties and trims', async () => {
    let found = 0
    for (let seed = 1; seed <= 30; seed++) {
      const db = createTestD1()
      const r = rng(seed)
      const n = 4 + Math.floor(r() * 14)
      for (let i = 0; i < n; i++) {
        // Few distinct times, so same-time trades (ordered by id) are common.
        const ts = 1_000 + Math.floor(r() * 6) * 1_000
        const side = r() < 0.5 ? 'buy' : 'sell'
        await db
          .prepare(
            `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
             VALUES (?, ?, ?, ?, ?, ?, 'So11111111111111111111111111111111111111112', ?, ?, ?)`,
          )
          .bind(
            `t${String(i).padStart(2, '0')}`,
            W,
            ts,
            `tx${seed}-${i}`,
            side,
            T,
            // Whole amounts on odd seeds, fractional ones on even, some of them tiny.
            seed % 2 ? 1 + Math.floor(r() * 9) : Math.round(r() * 1e6) / 1e5 + 1e-6,
            1,
            1 + r() * 4,
          )
          .run()
      }
      const sql = (
        await db
          .prepare(
            `SELECT t.id, t.wallet, t.token_address, t.block_ts,
               ${exitSellSql('t', `s.id || '|' || s.block_ts || '|' || COALESCE(${exitAvgPriceSql('t')}, 0)`)} AS sold
             FROM trades t WHERE t.side = 'buy'`,
          )
          .all<{ id: string; wallet: string; token_address: string; block_ts: number; sold: string | null }>()
      ).results
      const code = await exitsOf(db, sql)
      for (const b of sql) {
        const want = b.sold ? b.sold.split('|') : null
        const got = code.get(b.id)
        expect(got ? [got.id, got.at] : null, `seed ${seed}, buy ${b.id}`).toEqual(want ? [want[0], Number(want[1])] : null)
        if (got && want) expect(got.avgPriceUsd).toBeCloseTo(Number(want[2]), 9)
        if (got) found++
      }
    }
    // The histories do reach exits, so the match isn't only on nulls.
    expect(found).toBeGreaterThan(10)
  })

  it('counts a sale of half an odd balance, and halves that only miss in floating point', () => {
    const buy = (id: string, ts: number, amt: number) => ({ block_ts: ts, id, side: 'buy', token_amount: amt, volume_usd: amt })
    const sell = (id: string, ts: number, amt: number) => ({ block_ts: ts, id, side: 'sell', token_amount: amt, volume_usd: amt })
    expect(exitFromLedger([buy('a', 1, 0.1), buy('b', 1, 0.2), sell('c', 2, 0.15)], 1)?.id).toBe('c')
    expect(exitFromLedger([buy('a', 1, 1.000001), sell('b', 2, 0.5)], 1)?.id).toBe('b')
    // A real trim is still a trim.
    expect(exitFromLedger([buy('a', 1, 1), sell('b', 2, 0.49)], 1)).toBeNull()
  })

  it("doesn't count a trim of an older bag as getting out of a new buy", () => {
    const ledger = [
      { block_ts: 1, id: 'a', side: 'buy', token_amount: 100, volume_usd: 100 },
      { block_ts: 2, id: 'b', side: 'buy', token_amount: 10, volume_usd: 10 },
      { block_ts: 3, id: 'c', side: 'sell', token_amount: 20, volume_usd: 30 },
    ]
    expect(exitFromLedger(ledger, 2)).toBeNull()
    expect(exitFromLedger([...ledger, { block_ts: 4, id: 'd', side: 'sell', token_amount: 40, volume_usd: 40 }], 2)).toEqual({
      at: 4,
      avgPriceUsd: 70 / 60,
      id: 'd',
    })
  })

  it('keeps a worked-out exit on the buy, and forgets it when a new trade in that token comes in', async () => {
    const db = createTestD1()
    const add = (id: string, ts: number, side: string, amt: number) =>
      db
        .prepare(
          `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
           VALUES (?, ?, ?, ?, ?, ?, 'So11111111111111111111111111111111111111112', ?, 1, ?)`,
        )
        .bind(id, W, ts, `tx-${id}`, side, T, amt, amt)
        .run()
    const known = async () =>
      (await db
        .prepare('SELECT exit_known, exit_id FROM trades WHERE id = ?')
        .bind('b')
        .first<{ exit_known: number; exit_id: string | null }>())!
    await add('b', 1_000, 'buy', 10)
    await add('s1', 2_000, 'sell', 3)
    const buy = { block_ts: 1_000, id: 'b', token_address: T, wallet: W }
    expect((await exitsOf(db, [buy])).get('b')).toBeUndefined()
    // Still held, and that's remembered too.
    expect(await known()).toEqual({ exit_id: null, exit_known: 1 })

    await add('s2', 3_000, 'sell', 3)
    expect((await known()).exit_known).toBe(0)
    expect((await exitsOf(db, [buy])).get('b')?.id).toBe('s2')
    expect(await known()).toEqual({ exit_id: 's2', exit_known: 1 })

    // A later trade doesn't unsettle an exit that came before it.
    await add('b2', 4_000, 'buy', 50)
    expect(await known()).toEqual({ exit_id: 's2', exit_known: 1 })
  })

  it('still works out exits on a database without the stored-exit columns', async () => {
    const db = createTestD1()
    await db.prepare('DROP TRIGGER trades_forget_exits').run()
    await db.prepare('DROP INDEX trades_known_exits').run()
    for (const col of ['exit_known', 'exit_id', 'exit_at', 'exit_price']) await db.prepare(`ALTER TABLE trades DROP COLUMN ${col}`).run()
    for (const [id, ts, side, amt] of [
      ['b', 1_000, 'buy', 10],
      ['s', 2_000, 'sell', 6],
    ] as const)
      await db
        .prepare(
          `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
           VALUES (?, ?, ?, ?, ?, ?, 'So11111111111111111111111111111111111111112', ?, 1, ?)`,
        )
        .bind(id, W, ts, `tx-${id}`, side, T, amt, amt)
        .run()
    expect((await exitsOf(db, [{ block_ts: 1_000, id: 'b', token_address: T, wallet: W }])).get('b')?.id).toBe('s')
  })
})

describe('an old bag from before the trades Tailgate has read', () => {
  async function setup() {
    const db = createTestD1()
    const add = (id: string, ts: number, side: string, amt: number) =>
      db
        .prepare(
          `INSERT INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address, token_amount, price_usd, volume_usd)
           VALUES (?, ?, ?, ?, ?, ?, 'So11111111111111111111111111111111111111112', ?, 1, ?)`,
        )
        .bind(id, W, ts, `tx-${id}`, side, T, amt, amt)
        .run()
    const known = async () =>
      (await db.prepare('SELECT exit_known FROM trades WHERE id = ?').bind('b').first<{ exit_known: number }>())!.exit_known
    return { add, db, known }
  }
  const buy = { block_ts: 1_000, id: 'b', token_address: T, wallet: W }

  it('counts as held before the buy: trimming it is not selling out of a small new buy', () => {
    const ledger = [
      { block_ts: 1_000, id: 'b', side: 'buy', token_amount: 10_000, volume_usd: 1 },
      { block_ts: 2_000, id: 's', side: 'sell', token_amount: 100_000, volume_usd: 1 },
    ]
    expect(exitFromLedger(ledger, 1_000)?.id).toBe('s')
    // They still hold 910k: a 1M bag they had before, trimmed 10%.
    expect(exitFromLedger(ledger, 1_000, 1_000_000)).toBeNull()
  })

  it("is read from the trader's live balance when the ledger finds an exit", async () => {
    const { add, db, known } = await setup()
    await add('b', 1_000, 'buy', 10_000)
    await add('s1', 2_000, 'sell', 100_000)
    const asked: string[] = []
    const balance = (n: number | null) => async (wallet: string, mint: string) => {
      asked.push(`${wallet}|${mint}`)
      return n
    }
    // 910k left: an old 1M bag, trimmed. No exit, and that's kept.
    expect((await exitsOf(db, [buy], balance(910_000))).get('b')).toBeUndefined()
    expect(asked).toEqual([`${W}|${T}`])
    expect(await known()).toBe(1)

    // Then they dump the rest: out, by the same rule.
    await add('s2', 3_000, 'sell', 910_000)
    expect((await exitsOf(db, [buy], balance(0))).get('b')?.id).toBe('s2')
  })

  it("shows the ledger's exit when the balance can't be read, but keeps it only once checked", async () => {
    const { add, db, known } = await setup()
    await add('b', 1_000, 'buy', 10)
    await add('s1', 2_000, 'sell', 10)
    expect((await exitsOf(db, [buy], async () => null)).get('b')?.id).toBe('s1')
    expect(await known()).toBe(0)
    // Nothing unseen: the exit stands and is kept.
    expect((await exitsOf(db, [buy], async () => 0)).get('b')?.id).toBe('s1')
    expect(await known()).toBe(1)
  })
})
