import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatMonthDay,
  calculateRoomCharge,
  generateSmsText,
  calculateSummary,
  rolloverToNextMonth,
} from '../js/calculator.js';
import { createDemoState } from '../js/demo-data.js';
import {
  loadState,
  saveState,
  resetToDemo,
  exportStateJson,
  parseImportedJson,
} from '../js/storage.js';

describe('formatMonthDay', () => {
  it('formats standard ISO date YYYY-MM-DD to MM/DD', () => {
    assert.equal(formatMonthDay('2026-11-28'), '11/28');
    assert.equal(formatMonthDay('2026-03-05'), '03/05');
  });

  it('handles invalid dates cleanly without throwing', () => {
    const emptyRes = formatMonthDay('');
    assert.equal(typeof emptyRes, 'string');
    const invalidRes = formatMonthDay('not-a-date');
    assert.equal(typeof invalidRes, 'string');
  });
});

describe('calculateRoomCharge & generateSmsText (formula parity)', () => {
  // Uses anonymized names & synthetic meter bases while testing the exact diffs,
  // rates, rents, electricity fees, room totals, grand total (35424), and SMS template.
  const billingDate = '2026-11-28';
  const fixtureRooms = [
    {
      id: 'room-a',
      name: '房間 A',
      tenantName: '甲小姐',
      previousMeter: 10000,
      currentMeter: 10134,
      rate: 7,
      rent: 7200,
      paid: false,
    },
    {
      id: 'room-b',
      name: '房間 B',
      tenantName: '乙小姐',
      previousMeter: 20000,
      currentMeter: 20270,
      rate: 7,
      rent: 7500,
      paid: false,
    },
    {
      id: 'room-c',
      name: '房間 C',
      tenantName: '丙小姐',
      previousMeter: 15000,
      currentMeter: 15075,
      rate: 5,
      rent: 9000,
      paid: false,
    },
    {
      id: 'room-d',
      name: '房間 D',
      tenantName: '丁小姐',
      previousMeter: 12000,
      currentMeter: 12103,
      rate: 7,
      rent: 7800,
      paid: false,
    },
  ];

  const expected = [
    { diff: 134, elec: 938, rent: 7200, total: 8138, curr: 10134, rate: 7, tenant: '甲小姐' },
    { diff: 270, elec: 1890, rent: 7500, total: 9390, curr: 20270, rate: 7, tenant: '乙小姐' },
    { diff: 75, elec: 375, rent: 9000, total: 9375, curr: 15075, rate: 5, tenant: '丙小姐' },
    { diff: 103, elec: 721, rent: 7800, total: 8521, curr: 12103, rate: 7, tenant: '丁小姐' },
  ];

  it('computes exact electricity fees, room totals, and SMS wording for all 4 rooms', () => {
    fixtureRooms.forEach((room, idx) => {
      const exp = expected[idx];
      const charge = calculateRoomCharge(room);
      assert.equal(charge.isValid, true);
      assert.equal(charge.errors.length, 0);
      assert.equal(charge.diff, exp.diff);
      assert.equal(charge.electricityFee, exp.elec);
      assert.equal(charge.total, exp.total);

      const sms = generateSmsText(room, billingDate, '');
      assert.equal(sms.isValid, true);
      assert.equal(
        sms.text,
        `房客${exp.tenant}妳好：至11/28為止，電錶度數為 ${exp.curr}，雜電費為${exp.diff}*${exp.rate}=${exp.elec}元，連同房租 ${exp.rent} 共 ${exp.total}元，請抽空繳納，謝謝`,
      );
    });
  });

  it('appends smsFooter only when non-empty after trim', () => {
    const room = fixtureRooms[0];
    const withSpaces = generateSmsText(room, billingDate, '   ');
    assert.equal(withSpaces.text.includes('\n'), false);

    const withFooter = generateSmsText(room, billingDate, '  匯款帳號：123-456789  ');
    assert.equal(withFooter.isValid, true);
    assert.equal(
      withFooter.text,
      '房客甲小姐妳好：至11/28為止，電錶度數為 10134，雜電費為134*7=938元，連同房租 7200 共 8138元，請抽空繳納，謝謝\n匯款帳號：123-456789',
    );
  });

  it('calculates grandTotal 35424 and summary counts accurately', () => {
    const summary = calculateSummary(fixtureRooms);
    assert.equal(summary.totalRent, 31500);
    assert.equal(summary.totalElectricity, 3924);
    assert.equal(summary.grandTotal, 35424);
    assert.equal(summary.totalUsage, 582);
    assert.equal(summary.roomCount, 4);
    assert.equal(summary.paidCount, 0);
    assert.equal(summary.hasErrors, false);
  });
});

describe('calculateRoomCharge validation & warnings', () => {
  const baseRoom = {
    id: 'r1',
    name: '測試室',
    tenantName: '測試房客',
    previousMeter: 1000,
    currentMeter: 1100,
    rate: 7,
    rent: 7000,
    paid: false,
  };

  it('flags error when currentMeter < previousMeter and blocks SMS', () => {
    const badRoom = { ...baseRoom, previousMeter: 1200, currentMeter: 1100 };
    const charge = calculateRoomCharge(badRoom);
    assert.equal(charge.isValid, false);
    assert.ok(charge.errors.length > 0);

    const sms = generateSmsText(badRoom, '2026-11-28');
    assert.equal(sms.isValid, false);
    assert.ok(sms.errors.length > 0);
  });

  it('flags error when meter, rate, or rent is negative', () => {
    for (const patch of [
      { previousMeter: -1 },
      { currentMeter: -5 },
      { rate: -1 },
      { rent: -100 },
    ]) {
      const charge = calculateRoomCharge({ ...baseRoom, ...patch });
      assert.equal(charge.isValid, false);
      assert.ok(charge.errors.length > 0);
    }
  });

  it('flags error when values are NaN or non-numeric', () => {
    for (const patch of [
      { currentMeter: Number.NaN },
      { previousMeter: 'abc' },
      { rate: undefined },
      { rent: null },
    ]) {
      const charge = calculateRoomCharge({ ...baseRoom, ...patch });
      assert.equal(charge.isValid, false);
      assert.ok(charge.errors.length > 0);
    }
  });

  it('emits warning for high usage (diff > 1000) while remaining valid', () => {
    const highRoom = { ...baseRoom, previousMeter: 1000, currentMeter: 2050 };
    const charge = calculateRoomCharge(highRoom);
    assert.equal(charge.isValid, true);
    assert.equal(charge.diff, 1050);
    assert.ok(charge.warnings.length > 0);
  });
});

describe('rolloverToNextMonth', () => {
  it('appends history, advances meters, resets paid status, and updates billingDate', () => {
    const initialState = {
      version: 1,
      mode: 'demo',
      billingDate: '2026-11-28',
      smsFooter: '請於 5 日前匯款',
      rooms: [
        {
          id: 'r1',
          name: '貓窩 A 室',
          tenantName: '王小姐',
          previousMeter: 10000,
          currentMeter: 10134,
          rate: 7,
          rent: 7200,
          paid: true,
        },
        {
          id: 'r2',
          name: '貓窩 B 室',
          tenantName: '林小姐',
          previousMeter: 20000,
          currentMeter: 20270,
          rate: 7,
          rent: 7500,
          paid: true,
        },
      ],
      history: [
        {
          date: '2026-10-28',
          rooms: { '貓窩 A 室': 8000, '貓窩 B 室': 9000 },
          total: 17000,
        },
      ],
    };

    const nextState = rolloverToNextMonth(initialState, '2026-12-28');

    assert.equal(nextState.billingDate, '2026-12-28');
    assert.equal(nextState.history.length, 2);
    assert.deepEqual(nextState.history[1], {
      date: '2026-11-28',
      rooms: { '貓窩 A 室': 8138, '貓窩 B 室': 9390 },
      total: 17528,
    });

    assert.equal(nextState.rooms[0].previousMeter, 10134);
    assert.equal(nextState.rooms[0].currentMeter, 10134);
    assert.equal(nextState.rooms[0].paid, false);
    assert.equal(nextState.rooms[1].previousMeter, 20270);
    assert.equal(nextState.rooms[1].paid, false);

    // Original state must remain untouched
    assert.equal(initialState.billingDate, '2026-11-28');
    assert.equal(initialState.history.length, 1);
    assert.equal(initialState.rooms[0].paid, true);
  });
});

describe('createDemoState & storage helpers', () => {
  it('createDemoState returns valid schema v1 demo data with 4 rooms and >=12 history rows', () => {
    const demo = createDemoState();
    assert.equal(demo.version, 1);
    assert.equal(demo.mode, 'demo');
    assert.match(demo.billingDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(Array.isArray(demo.rooms), true);
    assert.equal(demo.rooms.length, 4);
    assert.equal(Array.isArray(demo.history), true);
    assert.ok(demo.history.length >= 12);

    const summary = calculateSummary(demo.rooms);
    assert.equal(summary.hasErrors, false);
  });

  it('exportStateJson and parseImportedJson round-trip cleanly', () => {
    const demo = createDemoState();
    const json = exportStateJson(demo);
    const parsed = parseImportedJson(json);
    assert.equal(parsed.version, 1);
    assert.equal(parsed.rooms.length, demo.rooms.length);
    assert.equal(parsed.history.length, demo.history.length);
  });

  it('parseImportedJson rejects invalid JSON or malformed schemas', () => {
    assert.throws(() => parseImportedJson('{not valid json'), Error);
    assert.throws(() => parseImportedJson(JSON.stringify({ version: 99, rooms: [], history: [] })), Error);
    assert.throws(() => parseImportedJson(JSON.stringify({ version: 1, billingDate: '2026-11-28', rooms: 'bad', history: [] })), Error);
    assert.throws(
      () =>
        parseImportedJson(
          JSON.stringify({
            version: 1,
            billingDate: '2026-11-28',
            rooms: [{ id: '1', name: 'A', tenantName: 'X', previousMeter: 'nan', currentMeter: 10, rate: 5, rent: 5000 }],
            history: [],
          }),
        ),
      Error,
    );
    assert.throws(
      () =>
        parseImportedJson(
          JSON.stringify({
            version: 1,
            billingDate: '2026-11-28',
            rooms: [],
            history: 'not-array',
          }),
        ),
      Error,
    );
  });

  it('loadState, saveState, and resetToDemo work safely in Node without localStorage', () => {
    const loaded = loadState();
    assert.equal(loaded.version, 1);
    assert.equal(loaded.rooms.length, 4);
    assert.doesNotThrow(() => saveState(loaded));
    const reset = resetToDemo();
    assert.equal(reset.mode, 'demo');
  });
});
