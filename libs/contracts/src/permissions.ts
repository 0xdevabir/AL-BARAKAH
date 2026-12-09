export type Role = 'CUSTOMER' | 'ADMIN' | 'RIDER' | 'DOCTOR' | 'PARTNER';

/** Single source of truth for who may do what; the API enforces it and the UIs read it. */
export const PERMISSIONS = {
  'self:read': ['CUSTOMER', 'ADMIN', 'RIDER', 'DOCTOR', 'PARTNER'],
  'address:manage': ['CUSTOMER'],
  'order:create': ['CUSTOMER'],
  'order:read-own': ['CUSTOMER'],
  'consultation:book': ['CUSTOMER'],
  'payment:create': ['CUSTOMER'],
  'prescription:upload': ['CUSTOMER'],
  'medicine-request:create': ['CUSTOMER'],
  'catalog:manage': ['ADMIN'],
  'order:manage': ['ADMIN'],
  'prescription:read': ['ADMIN'],
  'staff:manage': ['ADMIN'],
  'settings:manage': ['ADMIN'],
  'consultation:manage': ['ADMIN'],
  'ledger:manage': ['ADMIN'],
  'analytics:read': ['ADMIN'],
  'customer:read': ['ADMIN'],
  'audit:read': ['ADMIN'],
  'expense:manage': ['ADMIN'],
  /** Write and send emails to users from the admin panel. */
  'mail:send': ['ADMIN'],
  'delivery:work': ['RIDER'],
  'doctor:work': ['DOCTOR'],
  /** Staff of a partner medical centre: send patients to a doctor and follow their sessions. */
  'partner:desk': ['PARTNER'],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function roleHas(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}
