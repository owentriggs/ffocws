/**
 * Docks (FfocwsB-1 boards): ids, setup codes and pairing. The contract is docs/ble-protocol.md.
 *
 * - A board's id (dockId) is its Bluetooth MAC as 12 lowercase hex characters. Admin reads it
 *   from the firmware's `info` line after flashing; the phone sees it as the BLE address.
 * - Each board has a random 6-digit setup code, printed for the box, set on the board over
 *   serial (`pair=NNNNNN`) and used by the board as its BLE passkey. We keep only a hash.
 * - The customer's app sends the dockId and the code to POST /v1/devices/pair. One owner at a
 *   time; the owner (or admin) unpairs before anyone else can pair it.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { devices, feedbackTypes, type FeedbackType } from '@ffocws/db';
import type { Db } from './db';
import { ApiError, badRequest } from './errors';
import { sha256Hex } from './tokens';

export type DeviceRow = typeof devices.$inferSelect;

export const DEFAULT_BOARD = 'FfocwsB-1';
/** Wrong codes in a row before pairing that board is locked, and for how long. */
export const MAX_FAILED_PAIR_ATTEMPTS = 5;
export const PAIR_LOCK_MS = 15 * 60_000;
/** Docks one account may have paired at once. */
export const MAX_DEVICES_PER_USER = 10;

/**
 * Accepts "a1b2c3d4e5f6", "A1:B2:C3:D4:E5:F6" or "a1-b2-…" and returns the 12-hex dockId.
 * Throws `invalid_device_id` otherwise.
 */
export function parseDeviceId(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('invalid_device_id');
  const id = value.trim().toLowerCase().replace(/[:\-]/g, '');
  if (!/^[0-9a-f]{12}$/.test(id) || id === '000000000000' || id === 'ffffffffffff') {
    throw badRequest('invalid_device_id');
  }
  return id;
}

/** "a1b2c3d4e5f6" -> "A1:B2:C3:D4:E5:F6", for people to read. */
export const formatMac = (id: string) => id.toUpperCase().match(/../g)!.join(':');

/** Six digits; spaces and dashes are allowed so "123 456" and "123-456" work too. */
export function parseSetupCode(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') throw badRequest('invalid_setup_code');
  const code = String(value).replace(/[\s-]/g, '');
  if (!/^\d{6}$/.test(code)) throw badRequest('invalid_setup_code');
  return code;
}

export function parseFeedback(value: unknown): FeedbackType {
  if (!(feedbackTypes as readonly unknown[]).includes(value)) throw badRequest('invalid_feedback');
  return value as FeedbackType;
}

export function parseFirmwareVersion(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9A-Za-z.+_-]{1,32}$/.test(value.trim())) {
    throw badRequest('invalid_firmware_version');
  }
  return value.trim();
}

export function parseBoard(value: unknown): string {
  if (value === undefined || value === null) return DEFAULT_BOARD;
  if (typeof value !== 'string' || !/^[A-Za-z0-9-]{1,32}$/.test(value)) throw badRequest('invalid_board');
  return value;
}

/** Uniform 000000–999999 (rejection sampling, so no digit is more likely than another). */
export function generateSetupCode(): string {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0]! < limit) return String(buf[0]! % 1_000_000).padStart(6, '0');
  }
}

/** Salted with the dockId, so equal codes on two boards hash differently. */
export const hashSetupCode = (deviceId: string, code: string) => sha256Hex(`${deviceId}:${code}`);

function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The dock as its owner's apps see it. */
export function customerDeviceView(d: DeviceRow) {
  return {
    id: d.id,
    mac: formatMac(d.id),
    name: d.name,
    board: d.board,
    feedback: d.feedback,
    firmwareVersion: d.firmwareVersion,
    pairedAt: d.pairedAt?.toISOString() ?? null,
    lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
  };
}

export type PairResult = { device: DeviceRow; created: boolean };

/**
 * Pair a dock to `userId` with its setup code.
 *
 * Answers, in order:
 *   429 too_many_attempts      pairing this dock is locked after 5 wrong codes (15 minutes)
 *   400 invalid_setup_code     unknown dock or wrong code (the same answer for both)
 *   200 (created: false)       already paired to this account; nothing changes
 *   409 device_already_paired  paired to another account; that owner (or admin) must unpair it first
 *   409 too_many_devices       this account already has 10 docks
 *   201 (created: true)        paired
 */
export async function pairDevice(db: Db, userId: string, deviceId: string, code: string, now = new Date()): Promise<PairResult> {
  const device = await db.query.devices.findFirst({ where: eq(devices.id, deviceId) });
  if (!device) throw badRequest('invalid_setup_code');
  if (device.pairLockedUntil && device.pairLockedUntil > now) {
    throw new ApiError(429, 'too_many_attempts');
  }

  if (!sameHash(await hashSetupCode(deviceId, code), device.setupCodeHash)) {
    const failed = device.failedPairAttempts + 1;
    const lock = failed >= MAX_FAILED_PAIR_ATTEMPTS;
    await db
      .update(devices)
      .set({
        failedPairAttempts: lock ? 0 : failed,
        pairLockedUntil: lock ? new Date(now.getTime() + PAIR_LOCK_MS) : device.pairLockedUntil,
      })
      .where(eq(devices.id, deviceId));
    throw badRequest('invalid_setup_code');
  }

  if (device.userId === userId) {
    if (device.failedPairAttempts > 0) {
      await db.update(devices).set({ failedPairAttempts: 0 }).where(eq(devices.id, deviceId));
    }
    return { device, created: false };
  }
  if (device.userId) throw new ApiError(409, 'device_already_paired');

  const owned = await db.$count(devices, eq(devices.userId, userId));
  if (owned >= MAX_DEVICES_PER_USER) throw new ApiError(409, 'too_many_devices');

  // Only claims a dock nobody owns, so two accounts pairing at the same moment can't both win.
  const paired = await db
    .update(devices)
    .set({ userId, pairedAt: now, name: null, failedPairAttempts: 0, pairLockedUntil: null })
    .where(and(eq(devices.id, deviceId), isNull(devices.userId)))
    .returning()
    .get();
  if (!paired) {
    const again = await db.query.devices.findFirst({ where: eq(devices.id, deviceId) });
    if (again?.userId === userId) return { device: again, created: false };
    throw new ApiError(409, 'device_already_paired');
  }
  return { device: paired, created: true };
}

/** Release a dock from its owner. Its focus sessions keep pointing at it as history. */
export async function unpairDevice(db: Db, deviceId: string) {
  return db
    .update(devices)
    .set({ userId: null, pairedAt: null, name: null })
    .where(eq(devices.id, deviceId))
    .returning()
    .get();
}
