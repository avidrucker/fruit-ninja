/**
 * Payload checks for everything a client sends. Socket payloads are untyped at runtime, so each
 * parser takes `unknown` and returns either a clean value or a user-facing error.
 */

export const USERNAME_MAX = 20;
export const ROOM_CODE_LENGTH = 6;

import type { RefusalCode } from '../shared/protocol';

export type Parsed<T> = { ok: true; value: T } | { ok: false; code: RefusalCode; error: string };

const NO_NAME = { ok: false, code: 'invalid-name', error: 'Please enter a name' } as const;
const NO_ROOM = { ok: false, code: 'room-not-found', error: 'Room not found' } as const;

// Matching control characters is the point here: they are stripped from names.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;

export function parseUsername(raw: unknown): Parsed<string> {
  if (typeof raw !== 'string') return NO_NAME;
  const name = raw.replace(CONTROL_CHARS, '').trim().replace(/\s+/g, ' ');
  if (name.length === 0) return NO_NAME;
  if ([...name].length > USERNAME_MAX)
    return { ok: false, code: 'invalid-name', error: `Names can be at most ${USERNAME_MAX} characters` };
  return { ok: true, value: name };
}

export function parseRoomCode(raw: unknown): Parsed<string> {
  if (typeof raw !== 'string') return NO_ROOM;
  const code = raw.trim().toUpperCase();
  if (!new RegExp(`^[A-Z0-9]{${ROOM_CODE_LENGTH}}$`).test(code))
    return NO_ROOM;
  return { ok: true, value: code };
}

export function parseOptionalToken(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.length > 0 && raw.length <= 100 ? raw : undefined;
}

const MAX_IDS_PER_SLICE = 10;

const isPoint = (v: unknown): v is { x: number; y: number } =>
  v !== null &&
  typeof v === 'object' &&
  Number.isFinite((v as { x: unknown }).x) &&
  Number.isFinite((v as { y: unknown }).y);

/** A slice message: which fruit, along which stretch of the swipe, in which swipe. */
export function parseSlice(
  payload: unknown,
): { fruitIds: string[]; from: { x: number; y: number }; to: { x: number; y: number }; swipe: number } | null {
  const ids = field(payload, 'fruitIds');
  const from = field(payload, 'from');
  const to = field(payload, 'to');
  const swipe = field(payload, 'swipe');
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_IDS_PER_SLICE) return null;
  if (!ids.every((id) => typeof id === 'string' && id.length <= 100)) return null;
  if (!isPoint(from) || !isPoint(to) || !Number.isSafeInteger(swipe)) return null;
  return {
    fruitIds: ids as string[],
    from: { x: from.x, y: from.y },
    to: { x: to.x, y: to.y },
    swipe: swipe as number,
  };
}

/** Reads a field off an untrusted payload without assuming it is an object. */
export function field(payload: unknown, key: string): unknown {
  return payload !== null && typeof payload === 'object'
    ? (payload as Record<string, unknown>)[key]
    : undefined;
}
