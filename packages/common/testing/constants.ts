export const TEST_USER_DEFAULT_PASSWORD = 'Test_Password_123!';

// A bcrypt hash of `TEST_USER_DEFAULT_PASSWORD` at cost 5, so that GoTrue does not
// hash at cost 10 for each fixture user. Keep the cost at 5: at sign-in, GoTrue
// hashes again a cost-4 hash and a hash with a cost above 10.
export const TEST_USER_DEFAULT_PASSWORD_HASH =
  '$2a$05$iqTZUn/zv2apdHQfNje4g.VgA983vvv89RO2LPnCNlhEizHJxfs/G';

// Fixture users default to this domain; see networkMember.ts.
export const NETWORK_TEST_EMAIL_DOMAIN = 'oneproject.org';
