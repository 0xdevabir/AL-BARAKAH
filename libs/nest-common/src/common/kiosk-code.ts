import { createHash, randomInt, randomUUID } from 'node:crypto';

/**
 * A kiosk is a shared tablet, not a person: it has no phone number and no password. A centre's admin makes a
 * one-time code, and the device that enters it within ten minutes is signed in as that kiosk. Core makes the
 * codes and auth uses them up, through Redis; only a hash of the code is ever stored.
 */
export const KIOSK_CODE_TTL_S = 600;
/** No 0/O, 1/I/L: the code is read off one screen and typed on another. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export const newKioskCode = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
/** The code's own entry, holding the kiosk's user id. */
export const kioskCodeKey = (code: string) => `kiosk:code:${createHash('sha256').update(code).digest('hex')}`;
/** Which code a kiosk has open, so a newer one replaces it. */
export const kioskOpenCodeKey = (userId: string) => `kiosk:open-code:${userId}`;

/** Every account needs a unique phone; a kiosk's stands in for one and can never be texted, called or signed in with. */
export const kioskPhone = () => `kiosk:${randomUUID()}`;
export const isKioskPhone = (phone: string) => phone.startsWith('kiosk:');
