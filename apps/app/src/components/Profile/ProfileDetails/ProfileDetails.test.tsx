// @vitest-environment jsdom
import type { Organization } from '@op/api/encoders';
import { EntityType } from '@op/api/encoders';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProfileDetails } from './index';

const { viewer } = vi.hoisted(() => ({
  viewer: { profileId: 'org-profile', profileType: 'org' as string },
}));

vi.mock('@/utils/UserProvider', () => ({
  useRequiredUser: () => ({
    user: {
      currentProfile: { id: viewer.profileId, type: viewer.profileType },
      organizationUsers: [],
    },
  }),
}));

vi.mock('../ProfileSummary', () => ({ ProfileSummary: () => null }));
vi.mock('./InviteMembersButton', () => ({
  InviteMembersButton: () => <p>Invite members button</p>,
}));
vi.mock('./UpdateOrganizationModal', () => ({
  UpdateOrganizationModal: () => <p>Edit organization</p>,
}));
vi.mock('./UpdateProfile', () => ({ UpdateUserProfileModal: () => null }));
vi.mock('./FollowButton', () => ({ FollowButton: () => null }));
vi.mock('./RequestMembershipButton', () => ({
  RequestMembershipButton: () => null,
}));
vi.mock('./AddRelationshipModal', () => ({ AddRelationshipModal: () => null }));
vi.mock('./InviteToOrganizationButton', () => ({
  InviteToOrganizationButton: () => null,
}));

const organization = {
  id: 'org-1',
  links: [],
  isReceivingFunds: false,
  isOfferingFunds: false,
  profile: { id: 'org-profile', type: EntityType.ORG },
} as unknown as Organization;

const inviteButton = () => screen.queryByText('Invite members button');

describe('ProfileDetails', () => {
  beforeEach(() => {
    viewer.profileId = 'org-profile';
    viewer.profileType = EntityType.ORG;
  });

  afterEach(cleanup);

  it('offers Invite members on your own organization profile', () => {
    render(<ProfileDetails organization={organization} />);

    expect(inviteButton()).not.toBeNull();
    expect(screen.getByText('Edit organization')).toBeTruthy();
  });

  it("hides Invite members on another organization's profile", () => {
    viewer.profileId = 'other-org-profile';
    render(<ProfileDetails organization={organization} />);

    expect(inviteButton()).toBeNull();
    expect(screen.queryByText('Edit organization')).toBeNull();
  });

  it('hides Invite members from an individual viewing the organization', () => {
    viewer.profileId = 'person-profile';
    viewer.profileType = EntityType.INDIVIDUAL;
    render(<ProfileDetails organization={organization} />);

    expect(inviteButton()).toBeNull();
  });
});
