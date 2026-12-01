/**
 * Finding statement rows that are already in the app: payments saved with a tap (Apple
 * Pay), typed in, or brought in by an earlier import of the same statement. Pure, for tests.
 */
import { sameShop } from './merchants';
import { findDate, type StatementTxn } from './statement';

export type Logged = {
  id: number;
  amount: number;
  merchant: string;
  source: string;
  created_at: number;
};

const DAY = 86_400_000;

/** Calendar days from `a` to `b` (local time). */
function days(a: number, b: number): number {
  const da = new Date(a);
  const db = new Date(b);
  return Math.round(
    (new Date(db.getFullYear(), db.getMonth(), db.getDate()).getTime() -
      new Date(da.getFullYear(), da.getMonth(), da.getDate()).getTime()) /
      DAY,
  );
}

/**
 * When the payment was made. Banks post card payments a few days later and print the
 * day it was made in the narration ("… DUBAI:AE 363990 30-10-2026 6.50,AED"): a date in
 * the description up to 10 days before the posting date.
 */
export function spentAt(t: Pick<StatementTxn, 'date' | 'description'>): {
  at: number;
  exact: boolean;
} {
  // Skip the posting date at the start of the line.
  const lead = findDate(t.description);
  const rest =
    lead && lead.index <= 6
      ? t.description.slice(lead.index + lead.length)
      : t.description;
  const found = findDate(rest);
  if (found) {
    const back = days(found.date.getTime(), t.date);
    if (back >= 0 && back <= 10)
      return { at: found.date.getTime(), exact: true };
  }
  return { at: t.date, exact: false };
}

/** The window of logged entries that could be this row, for one query. */
export function matchWindow(txns: Pick<StatementTxn, 'date'>[]): {
  start: number;
  end: number;
} {
  const dates = txns.map(t => t.date);
  return {
    start: Math.min(...dates) - 12 * DAY,
    end: Math.max(...dates) + 2 * DAY,
  };
}

/**
 * Which statement payments (debits) are already logged, as indexes into `txns`. Each
 * logged entry stands for one statement row only, so two 2.50 coffees on the statement
 * and one tapped coffee leave one to import.
 *  - Same amount, on the day of the payment (±1 day) or, without that day in the
 *    narration, up to 4 days before posting; and
 *  - the same shop by name, or else the only such tap (bank and Apple Pay names often
 *    differ completely, e.g. a mall's operator vs the shop's name).
 */
export function findDuplicateDebits(
  txns: Pick<
    StatementTxn,
    'date' | 'description' | 'merchant' | 'amount' | 'kind'
  >[],
  logged: Logged[],
): Set<number> {
  const claimed = new Set<number>();
  const dupes = new Set<number>();
  const near = (t: (typeof txns)[number]) => {
    const spent = spentAt(t);
    return logged.filter(e => {
      if (claimed.has(e.id) || Math.abs(e.amount - t.amount) >= 0.005)
        return false;
      const d = days(spent.at, e.created_at);
      // An earlier import saved the row on its posting date.
      if (e.source === 'statement') return days(t.date, e.created_at) === 0;
      return spent.exact ? d >= -1 && d <= 1 : d >= -4 && d <= 1;
    });
  };
  const debits = txns
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => t.kind === 'debit');
  // Name matches first, so a same-amount tap at another shop isn't taken by mistake.
  for (const { t, i } of debits) {
    const hit = near(t).find(e => sameShop(e.merchant, t.merchant));
    if (hit) {
      claimed.add(hit.id);
      dupes.add(i);
    }
  }
  for (const { t, i } of debits) {
    if (dupes.has(i)) continue;
    const taps = near(t).filter(e => e.source === 'apple_pay');
    if (taps.length === 1 && spentAt(t).exact) {
      claimed.add(taps[0].id);
      dupes.add(i);
    }
  }
  return dupes;
}

/** Which payments in are already saved as money in (same amount, within 2 days). */
export function findDuplicateCredits(
  txns: Pick<StatementTxn, 'date' | 'amount' | 'kind'>[],
  saved: { id: number; amount: number; created_at: number }[],
): Set<number> {
  const claimed = new Set<number>();
  const dupes = new Set<number>();
  txns.forEach((t, i) => {
    if (t.kind !== 'credit') return;
    const hit = saved.find(
      s =>
        !claimed.has(s.id) &&
        Math.abs(s.amount - t.amount) < 0.005 &&
        Math.abs(days(t.date, s.created_at)) <= 2,
    );
    if (hit) {
      claimed.add(hit.id);
      dupes.add(i);
    }
  });
  return dupes;
}
