// The role and the customer in an access token, by the same rule as the backend's
// tankapi/auth.py (S-210). Only for drawing the screen: the page cannot check the
// token's signature, and the backend decides about every request.

import type { Claims } from './cognito';

export const ROLES = ['operator', 'maintenance', 'admin', 'service'] as const;
export type Role = (typeof ROLES)[number];

export interface Access {
  role: Role;
  /** Text, because 18 digits do not fit a JavaScript number. Null for service, our own staff. */
  customerId: string | null;
}

const GROUPS_CLAIM = 'cognito:groups';
const CUSTOMER_CLAIM = 'custom:customer_id';
const CUSTOMER_ID = /^[1-9][0-9]{0,17}$/;
// Which plants or tanks the user is held to (S-221), or "all". The page only needs to know
// whether the backend can read it: the backend alone applies it.
const LIMIT_CLAIM = 'custom:access_limit';
const NO_LIMIT = 'all';
const IDS = '[1-9][0-9]{0,17}(?:,[1-9][0-9]{0,17})*';
const LIMIT = new RegExp(`^(?:plants:${IDS}(?: tanks:${IDS})?|tanks:${IDS})$`);

/** What the token allows, or null where the backend would answer 403. */
export function accessFrom(claims: Claims): Access | null {
  const groups = claims[GROUPS_CLAIM];
  if (!Array.isArray(groups)) return null;
  const roles = ROLES.filter((role) => groups.includes(role));
  if (roles.length !== 1) return null;

  const [role] = roles;
  if (role === 'service') return { role, customerId: null };
  const customerId = claims[CUSTOMER_CLAIM];
  if (typeof customerId !== 'string' || !CUSTOMER_ID.test(customerId)) return null;
  const limit = claims[LIMIT_CLAIM];
  // An admin is never limited.
  const readable = typeof limit === 'string' && role !== 'admin' && LIMIT.test(limit);
  return limit === NO_LIMIT || readable ? { role, customerId } : null;
}
