import { field, parseOptionalToken, parseRoomCode, parseUsername, USERNAME_MAX } from './validation';

describe('parseUsername', () => {
  it('trims and collapses whitespace', () => {
    expect(parseUsername('  Ada   Lovelace ')).toEqual({ ok: true, value: 'Ada Lovelace' });
  });

  it.each([undefined, null, 42, {}, '', '   ', '\u200b\u202e'])('rejects %p', (raw) => {
    expect(parseUsername(raw)).toEqual({ ok: false, code: 'invalid-name', error: 'Please enter a name' });
  });

  it('strips control and bidi characters that could disguise a name', () => {
    expect(parseUsername('ad\u202emin\u0007')).toEqual({ ok: true, value: 'admin' });
  });

  it('accepts exactly the maximum length, counting emoji as one character', () => {
    const name = '🍉'.repeat(USERNAME_MAX);
    expect(parseUsername(name)).toEqual({ ok: true, value: name });
    expect(parseUsername(name + 'x')).toEqual({ ok: false, code: 'invalid-name', error: 'Names can be at most 20 characters' });
  });

  it('keeps HTML as plain text (escaping is the renderer’s job, not a rejection)', () => {
    expect(parseUsername('<b onclick=x>hi</b>')).toEqual({ ok: true, value: '<b onclick=x>hi</b>' });
  });
});

describe('parseRoomCode', () => {
  it('upper-cases and trims', () => {
    expect(parseRoomCode(' ab12cd ')).toEqual({ ok: true, value: 'AB12CD' });
  });

  it.each([undefined, 7, '', 'ABC', 'ABCDEFG', 'AB-12C', 'ÄB12CD'])('rejects %p', (raw) => {
    expect(parseRoomCode(raw)).toEqual({ ok: false, code: 'room-not-found', error: 'Room not found' });
  });
});

describe('parseOptionalToken', () => {
  it.each([[undefined], [''], [5], ['x'.repeat(101)]])('ignores %p', (raw) => {
    expect(parseOptionalToken(raw)).toBeUndefined();
  });
  it('accepts a token of exactly 100 characters', () => {
    expect(parseOptionalToken('x'.repeat(100))).toBe('x'.repeat(100));
  });
  it('passes a plausible token through', () => {
    expect(parseOptionalToken('abc')).toBe('abc');
  });
});

describe('field', () => {
  it.each([null, undefined, 'str', 3])('is undefined on a non-object payload %p', (p) => {
    expect(field(p, 'username')).toBeUndefined();
  });
  it('reads an own property', () => {
    expect(field({ username: 'a' }, 'username')).toBe('a');
  });
});
