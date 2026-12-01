import {
  findDuplicateCredits,
  findDuplicateDebits,
  spentAt,
} from '../src/lib/duplicates';
import { parseStatement } from '../src/lib/statement';

const at = (d: number, h = 12) => new Date(2026, 10, d, h).getTime();

// Posted on 05/11; the card payments were made on 02/11 and 03/11.
const statement = parseStatement(`
  Opening balance 1,000.00
  05/11/2026 CARD NO.4439XXXX7320 BRIGHT MOON MINI DUBAI:AE 123456 02-11-2026 6.50,AED 6.50 993.50
  05/11/2026 CARD NO.4439XXXX7320 BRIGHT MOON MINI DUBAI:AE 123457 02-11-2026 6.50,AED 6.50 987.00
  05/11/2026 CARD NO.4439XXXX7320 MAF RETAIL DUBAI:AE 123458 03-11-2026 42.00,AED 42.00 945.00
  05/11/2026 CARD NO.4439XXXX7320 ENOC 1023 DUBAI:AE 123459 03-11-2026 90.00,AED 90.00 855.00
  06/11/2026 MOBILE BANKING TRANSFER FROM JOHN SMITH 500.00 1,355.00
`);

describe('spentAt', () => {
  it('reads the day the card was used from the narration', () => {
    const s = spentAt(statement[0]);
    expect(s.exact).toBe(true);
    expect(new Date(s.at).getDate()).toBe(2);
  });

  it('falls back to the posting date', () => {
    expect(spentAt(statement[4])).toEqual({
      at: statement[4].date,
      exact: false,
    });
  });
});

describe('findDuplicateDebits', () => {
  it('matches a tap made days before the bank posted it', () => {
    const logged = [
      {
        id: 1,
        amount: 6.5,
        merchant: 'Bright Moon Mini',
        source: 'apple_pay',
        created_at: at(2, 8),
      },
    ];
    // One tap covers one of the two identical coffees, not both.
    expect([...findDuplicateDebits(statement, logged)]).toEqual([0]);
  });

  it('matches a tap whose name differs when it is the only one that day', () => {
    const logged = [
      {
        id: 1,
        amount: 42,
        merchant: 'Carrefour',
        source: 'apple_pay',
        created_at: at(3, 19),
      },
    ];
    expect([...findDuplicateDebits(statement, logged)]).toEqual([2]);
  });

  it('does not match a same-amount entry on another day', () => {
    const logged = [
      {
        id: 1,
        amount: 90,
        merchant: 'Enoc',
        source: 'apple_pay',
        created_at: at(10),
      },
    ];
    expect(findDuplicateDebits(statement, logged).size).toBe(0);
  });

  it('matches rows from an earlier import of the same statement', () => {
    const logged = statement
      .filter(t => t.kind === 'debit')
      .map((t, i) => ({
        id: i + 1,
        amount: t.amount,
        merchant: t.merchant,
        source: 'statement',
        created_at: t.date,
      }));
    expect([...findDuplicateDebits(statement, logged)].sort()).toEqual([
      0, 1, 2, 3,
    ]);
  });
});

describe('findDuplicateCredits', () => {
  it('finds money in that was already saved', () => {
    expect([
      ...findDuplicateCredits(statement, [
        { id: 1, amount: 500, created_at: at(6) },
      ]),
    ]).toEqual([4]);
    expect(
      findDuplicateCredits(statement, [
        { id: 1, amount: 50, created_at: at(6) },
      ]).size,
    ).toBe(0);
  });
});
