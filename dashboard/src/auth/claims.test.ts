import { describe, expect, it } from 'vitest';
import { accessFrom } from './claims';

const GROUPS = 'cognito:groups';
const CUSTOMER = 'custom:customer_id';
const LIMIT = 'custom:access_limit';
const claims = (changes: Record<string, unknown> = {}): Record<string, unknown> => ({
  [GROUPS]: ['operator'],
  [CUSTOMER]: '7',
  [LIMIT]: 'all',
  ...changes,
});

// The same cases as backend/tests/test_auth.py: change both together.
describe('accessFrom', () => {
  it.each(['operator', 'maintenance', 'admin'])('reads %s with its customer', (role) => {
    expect(accessFrom(claims({ [GROUPS]: [role] }))).toEqual({ role, customerId: '7' });
  });

  it.each([undefined, 'abc', '0', '7'])('never ties service to a customer (%s)', (customer) => {
    const access = accessFrom(
      claims({ [GROUPS]: ['service'], [CUSTOMER]: customer, [LIMIT]: undefined }),
    );
    expect(access).toEqual({ role: 'service', customerId: null });
  });

  it('ignores other groups, and keeps all 18 digits of a customer', () => {
    const groups = ['plant-north', 'operator', 'us-east-1_pool_Google', 5];
    expect(accessFrom(claims({ [GROUPS]: groups, [CUSTOMER]: '123456789012345678' }))).toEqual({
      role: 'operator',
      customerId: '123456789012345678',
    });
  });

  it.each(['plants:3', 'tanks:12', 'plants:3,7 tanks:12,123456789012345678'])(
    'accepts the limit %s, but not for an admin',
    (limit) => {
      for (const role of ['operator', 'maintenance']) {
        const access = accessFrom(claims({ [GROUPS]: [role], [LIMIT]: limit }));
        expect(access).toEqual({ role, customerId: '7' });
      }
      expect(accessFrom(claims({ [GROUPS]: ['admin'], [LIMIT]: limit }))).toBeNull();
    },
  );

  it.each([
    ['no groups', { [GROUPS]: undefined }],
    ['empty groups', { [GROUPS]: [] }],
    ['groups that are not a list', { [GROUPS]: 'operator' }],
    ['two roles', { [GROUPS]: ['operator', 'admin'] }],
    ['service and another role', { [GROUPS]: ['operator', 'service'] }],
    ['an unknown group only', { [GROUPS]: ['supervisor'] }],
    ['no customer', { [CUSTOMER]: undefined }],
    ['an empty customer', { [CUSTOMER]: '' }],
    ['letters', { [CUSTOMER]: 'abc' }],
    ['zero', { [CUSTOMER]: '0' }],
    ['a negative number', { [CUSTOMER]: '-1' }],
    ['a leading zero', { [CUSTOMER]: '07' }],
    ['a leading space', { [CUSTOMER]: ' 7' }],
    ['a line break', { [CUSTOMER]: '7\n' }],
    ['a fraction', { [CUSTOMER]: '7.0' }],
    ['a number instead of text', { [CUSTOMER]: 7 }],
    ['19 digits', { [CUSTOMER]: '1'.repeat(19) }],
    ['digits of another script', { [CUSTOMER]: '٧' }],
    ['no limit', { [LIMIT]: undefined }],
    ['an empty limit', { [LIMIT]: '' }],
    ['all in capitals', { [LIMIT]: 'ALL' }],
    ['all and a limit', { [LIMIT]: 'all tanks:12' }],
    ['a limit without numbers', { [LIMIT]: 'plants:' }],
    ['a limit that is only numbers', { [LIMIT]: '3,7' }],
    ['tanks before plants', { [LIMIT]: 'tanks:12 plants:3' }],
    ['plants twice', { [LIMIT]: 'plants:3 plants:7' }],
    ['a space in the numbers', { [LIMIT]: 'plants:3, 7' }],
    ['a comma at the end', { [LIMIT]: 'plants:3,' }],
    ['a zero', { [LIMIT]: 'tanks:0' }],
    ['a misspelt word', { [LIMIT]: 'plant:3' }],
    ['a line break after the limit', { [LIMIT]: 'plants:3\n' }],
    ['a number instead of a limit', { [LIMIT]: 3 }],
    ['a list instead of a limit', { [LIMIT]: ['all'] }],
  ])('refuses %s', (_case, changes) => {
    expect(accessFrom(claims(changes))).toBeNull();
  });
});
