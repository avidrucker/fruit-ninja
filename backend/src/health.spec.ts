import { formatMegabytes, formatMemory, formatUptime } from './health';

describe('formatUptime', () => {
  it.each([
    [0, '0m 0s'],
    [59.9, '0m 59s'],
    [60, '1m 0s'],
    [3725, '62m 5s'],
    [-3, '0m 0s'],
  ])('%p s → %p', (seconds, text) => {
    expect(formatUptime(seconds)).toBe(text);
  });
});

describe('formatMegabytes', () => {
  it.each([
    [0, '0MB'],
    [1024 * 1024, '1MB'],
    [1.5 * 1024 * 1024, '2MB'],
    [1.49 * 1024 * 1024, '1MB'],
    [512 * 1024 * 1024, '512MB'],
  ])('%p bytes → %p', (bytes, text) => {
    expect(formatMegabytes(bytes)).toBe(text);
  });
});

describe('formatMemory', () => {
  it('formats each figure under its own name', () => {
    const mb = 1024 * 1024;
    expect(formatMemory({ rss: 10 * mb, heapTotal: 20 * mb, heapUsed: 30 * mb, external: 40 * mb, arrayBuffers: 0 })).toEqual({
      rss: '10MB',
      heapTotal: '20MB',
      heapUsed: '30MB',
      external: '40MB',
    });
  });
});
