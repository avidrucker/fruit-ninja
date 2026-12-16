/**
 * Payload checks for everything a client sends. Socket payloads are untyped at runtime, so each
 * parser takes `unknown` and returns either a clean value or a user-facing error.
 */

export const USERNAME_MAX = 20;
export const ROOM_CODE_LENGTH = 6;

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

// Matching control characters is the point here: they are stripped from names.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;

export function parseUsername(raw: unknown): Parsed<string> {
  if (typeof raw !== 'string') return { ok: false, error: 'Please enter a name' };
  const name = raw.replace(CONTROL_CHARS, '').trim().replace(/\s+/g, ' ');
  if (name.length === 0) return { ok: false, error: 'Please enter a name' };
  if ([...name].length > USERNAME_MAX)
    return { ok: false, error: `Names can be at most ${USERNAME_MAX} characters` };
  return { ok: true, value: name };
}

export function parseRoomCode(raw: unknown): Parsed<string> {
  if (typeof raw !== 'string') return { ok: false, error: 'Room not found' };
  const code = raw.trim().toUpperCase();
  if (!new RegExp(`^[A-Z0-9]{${ROOM_CODE_LENGTH}}$`).test(code))
    return { ok: false, error: 'Room not found' };
  return { ok: true, value: code };
}

export function parseOptionalToken(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.length > 0 && raw.length <= 100 ? raw : undefined;
}

/** Reads a field off an untrusted payload without assuming it is an object. */
export function field(payload: unknown, key: string): unknown {
  return payload !== null && typeof payload === 'object'
    ? (payload as Record<string, unknown>)[key]
    : undefined;
}
