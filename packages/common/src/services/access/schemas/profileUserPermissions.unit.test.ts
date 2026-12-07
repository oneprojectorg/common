import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { profileUserPermissionsSchema } from './profileUserPermissions';

// A Postgres `integer` holds the bitfield, so bit 31 cannot be stored.
const MAX_BITFIELD = 2 ** 31 - 1;

// Zod drops a `__proto__` key from a record, so the schema never sees its value.
const zoneName = fc
  .string({ minLength: 1 })
  .filter((name) => name !== '__proto__');
// The values next to each limit are named: a draw from the whole range almost
// never lands on them, and an off-by-one limit fails only there.
const bitfield = fc.oneof(
  fc.constantFrom(0, MAX_BITFIELD),
  fc.integer({ min: 0, max: MAX_BITFIELD }),
);
const notABitfield = fc.oneof(
  fc.constantFrom(-1, MAX_BITFIELD + 1),
  fc.integer({ max: -1 }),
  fc.integer({ min: MAX_BITFIELD + 1, max: Number.MAX_SAFE_INTEGER }),
  fc.double({ noNaN: true }).filter((value) => !Number.isInteger(value)),
  fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY),
);

describe('profileUserPermissionsSchema', () => {
  it('accepts every map of zone name to a bitfield a Postgres integer can hold', () => {
    fc.assert(
      fc.property(fc.dictionary(zoneName, bitfield), (permissions) => {
        expect(profileUserPermissionsSchema.parse(permissions)).toEqual(
          permissions,
        );
      }),
    );
  });

  it('rejects a map in which any zone holds a value that is not such a bitfield', () => {
    fc.assert(
      fc.property(
        fc.dictionary(zoneName, bitfield),
        zoneName,
        notABitfield,
        (permissions, zone, value) => {
          expect(
            profileUserPermissionsSchema.safeParse({
              ...permissions,
              [zone]: value,
            }).success,
          ).toBe(false);
        },
      ),
    );
  });
});
