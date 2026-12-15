import { permission } from 'access-zones';

/**
 * Decision permission capabilities.
 *
 * `admin` maps to the standard ACRUD admin bit (bit 4, value 16) and is
 * surfaced in the role editor as "Manage Process".
 *
 * Higher bits (5–9) extend the standard ACRUD bits (0–4) from access-zones:
 * Bit 5 (32)  — Invite Members
 * Bit 6 (64)  — Review
 * Bit 7 (128) — Submit Proposals
 * Bit 8 (256) — Vote
 * Bit 9 (512) — Develop Proposals
 */
export const decisionPermission = {
  INVITE_MEMBERS: 0b1_00000,
  REVIEW: 0b10_00000,
  SUBMIT_PROPOSALS: 0b100_00000,
  VOTE: 0b1000_00000,
  DEVELOP_PROPOSALS: 0b1_0000_00000,
} as const;

/**
 * The decisions bits a member's row on a phase may add to what they hold on
 * the decision. Every reader of a phase row masks with it.
 */
export const PHASE_INVITEE_PERMISSION_MASK =
  permission.READ |
  decisionPermission.REVIEW |
  decisionPermission.SUBMIT_PROPOSALS |
  decisionPermission.DEVELOP_PROPOSALS |
  decisionPermission.VOTE;

export type DecisionRolePermissions = {
  delete: boolean;
  update: boolean;
  read: boolean;
  create: boolean;
  admin: boolean;
  inviteMembers: boolean;
  review: boolean;
  submitProposals: boolean;
  vote: boolean;
  developProposals: boolean;
};

/** Mask covering only CRUD bits (0–3), excluding admin which is managed via capabilities */
export const CRUD_BITS_MASK = 0b1111;

/**
 * Convert a DecisionRolePermissions object into a bitfield.
 * Produces ACRUD bits (0–4) + decision bits (5–9).
 */
export function toDecisionBitField(caps: DecisionRolePermissions): number {
  let bits = 0;
  if (caps.delete) {
    bits |= permission.DELETE;
  }
  if (caps.update) {
    bits |= permission.UPDATE;
  }
  if (caps.read) {
    bits |= permission.READ;
  }
  if (caps.create) {
    bits |= permission.CREATE;
  }
  if (caps.admin) {
    bits |= permission.ADMIN;
  }
  if (caps.inviteMembers) {
    bits |= decisionPermission.INVITE_MEMBERS;
  }
  if (caps.review) {
    bits |= decisionPermission.REVIEW;
  }
  if (caps.submitProposals) {
    bits |= decisionPermission.SUBMIT_PROPOSALS;
  }
  if (caps.vote) {
    bits |= decisionPermission.VOTE;
  }
  if (caps.developProposals) {
    bits |= decisionPermission.DEVELOP_PROPOSALS;
  }
  return bits;
}

/**
 * Extract all capabilities from a raw permission bitfield.
 * Reads ACRUD bits (0–4) + decision bits (5–9).
 */
export function fromDecisionBitField(
  bitField: number,
): DecisionRolePermissions {
  return {
    delete: (bitField & permission.DELETE) !== 0,
    update: (bitField & permission.UPDATE) !== 0,
    read: (bitField & permission.READ) !== 0,
    create: (bitField & permission.CREATE) !== 0,
    admin: (bitField & permission.ADMIN) !== 0,
    inviteMembers: (bitField & decisionPermission.INVITE_MEMBERS) !== 0,
    review: (bitField & decisionPermission.REVIEW) !== 0,
    submitProposals: (bitField & decisionPermission.SUBMIT_PROPOSALS) !== 0,
    vote: (bitField & decisionPermission.VOTE) !== 0,
    developProposals: (bitField & decisionPermission.DEVELOP_PROPOSALS) !== 0,
  };
}
