import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import {
  compareSemver,
  formatDateIndo,
  formatDateIndoFull,
  getAreaForDateAndShift,
  getCycleDayForDate,
  getLocalTodayStr,
  getNextDateForCycleDay,
  getOffsetDateStr,
  getOperationalShiftInfo,
  getScheduleForDate,
} from '../src/data/tpmData';

// Zona waktu pabrik. Di UTC (default bun test) bug toISOString() tidak akan terdeteksi.
process.env.TZ = 'Asia/Jakarta';

afterEach(() => {
  setSystemTime();
});

test('tes berjalan di zona waktu WIB', () => {
  expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(-420);
});

describe('shift operasional', () => {
  test.each([
    ['2026-11-15T00:00:00', '2026-11-14', 'MALAM'],
    ['2026-11-15T06:59:59', '2026-11-14', 'MALAM'],
    ['2026-11-15T07:00:00', '2026-11-15', 'PAGI'],
    ['2026-11-15T14:59:59', '2026-11-15', 'PAGI'],
    ['2026-11-15T15:00:00', '2026-11-15', 'SORE'],
    ['2026-11-15T22:59:59', '2026-11-15', 'SORE'],
    ['2026-11-15T23:00:00', '2026-11-15', 'MALAM'],
    // Shift malam lintas bulan, tahun, dan kabisat
    ['2026-12-01T03:00:00', '2026-11-30', 'MALAM'],
    ['2027-01-01T03:00:00', '2026-12-31', 'MALAM'],
    ['2028-03-01T03:00:00', '2028-02-29', 'MALAM'],
  ])('%s -> %s %s', (now, dateStr, shift) => {
    expect(getOperationalShiftInfo(new Date(now))).toEqual({ dateStr, shift } as never);
  });
});

describe('rotasi 15 hari', () => {
  test.each([
    ['2026-11-01', 1],
    ['2026-11-15', 15],
    ['2026-11-16', 1],
    ['2026-11-30', 15],
  ])('%s = hari ke-%i', (date, day) => {
    expect(getCycleDayForDate(date)).toBe(day);
  });

  test('area sesuai tanggal dan shift', () => {
    expect(getAreaForDateAndShift('2026-11-01', 'PAGI')).toBe('GA122');
    expect(getAreaForDateAndShift('2026-11-16', 'SORE')).toBe('GA123 & GB801');
    expect(getAreaForDateAndShift('2026-11-30', 'MALAM')).toBe('FLARE');
  });

  test('tanggal 31 libur', () => {
    expect(getCycleDayForDate('2026-12-31')).toBeNull();
    expect(getAreaForDateAndShift('2026-12-31', 'PAGI')).toBe('TIDAK ADA KEGIATAN');
    expect(getScheduleForDate('2026-12-31')).toMatchObject([{ shift: 'INFO', isOff: true }]);
  });

  test('tanggal 1-30 selalu punya 3 shift dengan area terisi', () => {
    for (let d = 1; d <= 30; d++) {
      const tasks = getScheduleForDate(`2026-11-${String(d).padStart(2, '0')}`);
      expect(tasks.map((t) => t.shift)).toEqual(['PAGI', 'SORE', 'MALAM']);
      expect(tasks.every((t) => t.text.length > 0)).toBe(true);
    }
  });

  test('tanggal kosong atau rusak tidak menghasilkan jadwal', () => {
    expect(getScheduleForDate('')).toEqual([]);
    expect(getScheduleForDate('ngawur')).toEqual([]);
  });

  test('tanggal berikutnya untuk suatu hari rotasi', () => {
    setSystemTime(new Date('2026-12-30T10:00:00'));
    expect(getNextDateForCycleDay(15)).toBe('2026-12-30');
    expect(getNextDateForCycleDay(1)).toBe('2027-01-01'); // melewati tanggal 31
  });
});

describe('tanggal lokal', () => {
  test('dini hari WIB tidak mundur ke tanggal UTC', () => {
    setSystemTime(new Date('2026-11-15T01:00:00'));
    expect(getLocalTodayStr()).toBe('2026-11-15');
    expect(getOffsetDateStr(-1)).toBe('2026-11-14');
  });

  test('offset lintas bulan dan tahun', () => {
    expect(getOffsetDateStr(1, '2026-12-31')).toBe('2027-01-01');
    expect(getOffsetDateStr(-1, '2028-03-01')).toBe('2028-02-29');
  });

  test('format tampilan', () => {
    expect(formatDateIndo('2026-11-05')).toBe('05/11/2026');
    expect(formatDateIndoFull('2026-11-05')).toBe('5 November 2026');
  });
});

test('compareSemver: 1 = versi remote lebih baru', () => {
  expect(compareSemver('2.9.0', '2.10.0')).toBe(1);
  expect(compareSemver('2.10.0', '2.9.0')).toBe(-1);
  expect(compareSemver('v2.12.2', '2.12.2')).toBe(0);
});
