'use client';

import { useIsMobile } from '@/hooks/useIsMobile';
import type { Organization, Profile } from '@op/api/encoders';
import { TabsContent } from '@op/sense/Tabs';

import {
  OrganizationProfileGrid,
  ProfileAbout,
  ProfileColumn,
  ProfileTabList,
  ProfileTabs,
  ProfileTabsMobile,
} from '@/components/Profile/ProfileContent';
import {
  DecisionsTab,
  DecisionsTabPanel,
  MembersTab,
  MembersTabPanel,
} from '@/components/Profile/ProfileContent/DecisionsTabs';
import {
  DesktopIndividualTabs,
  DesktopOrganizationTabs,
} from '@/components/Profile/ProfileContent/DesktopTabs';
import {
  FollowersTab,
  FollowersTabPanel,
} from '@/components/Profile/ProfileContent/IndividualTabs';
import { ProfileDecisionsSuspense } from '@/components/Profile/ProfileDecisions';
import {
  OrganizationProjectsTabPanel,
  OrganizationProjectsTabTrigger,
} from '@/components/projects/OrganizationProjects/OrganizationProjectsTab';

import { ProfileFollowers } from '../ProfileFollowers';
import { ProfileFollowing } from '../ProfileFollowing';
import {
  ProfileOrganizations,
  ProfileOrganizationsSuspense,
} from '../ProfileOrganizations';
import { ProfileRelationshipsSuspense } from '../ProfileRelationships';

export const ProfileTabsRenderer = ({
  organization,
  profile,
  initialTab,
}: {
  organization: Organization;
  profile: Profile;
  initialTab?: string;
}) => {
  const isMobile = useIsMobile();

  if (isMobile) {
    return (
      <ProfileTabsMobile
        profile={organization}
        initialTab={initialTab}
        decisionsContent={<ProfileDecisionsSuspense profileId={profile.id} />}
        followersContent={<ProfileFollowers profileId={profile.id} />}
      >
        <ProfileRelationshipsSuspense
          slug={profile.slug}
          showBreadcrumb={false}
        />
      </ProfileTabsMobile>
    );
  }

  return (
    <ProfileTabs initialTab={initialTab} profileType="org">
      <ProfileColumn className="flex grow flex-col gap-8">
        <ProfileTabList>
          <DesktopOrganizationTabs />
          <FollowersTab />
          <MembersTab profileId={profile.id} />
          <DecisionsTab profileId={profile.id} />
          <OrganizationProjectsTabTrigger />
        </ProfileTabList>
        <TabsContent value="home" className="flex grow flex-col sm:p-0">
          <OrganizationProfileGrid profile={organization} />
        </TabsContent>
        <TabsContent value="relationships" className="grow">
          <ProfileOrganizations>
            <ProfileRelationshipsSuspense
              slug={profile.slug}
              showBreadcrumb={false}
            />
          </ProfileOrganizations>
        </TabsContent>
        <FollowersTabPanel className="px-0 sm:px-0">
          <ProfileFollowers profileId={profile.id} />
        </FollowersTabPanel>
        <DecisionsTabPanel>
          <ProfileDecisionsSuspense profileId={profile.id} />
        </DecisionsTabPanel>
        <MembersTabPanel profileId={profile.id} className="px-0 sm:px-0" />
        <OrganizationProjectsTabPanel
          profileId={profile.id}
          organizationName={profile.name}
        />
      </ProfileColumn>
    </ProfileTabs>
  );
};

export const IndividualProfileTabsRenderer = ({
  userProfile,
  profile,
  initialTab,
}: {
  userProfile: Organization;
  profile: Profile;
  initialTab?: string;
}) => {
  const isMobile = useIsMobile();

  if (isMobile) {
    return (
      <ProfileTabsMobile
        profile={userProfile}
        initialTab={initialTab}
        followingContent={<ProfileFollowing profileId={profile.id} />}
      >
        <ProfileOrganizationsSuspense
          slug={profile.slug}
          showBreadcrumb={false}
        />
      </ProfileTabsMobile>
    );
  }

  return (
    <ProfileTabs initialTab={initialTab} profileType="individual">
      <ProfileColumn className="flex grow flex-col gap-8">
        <ProfileTabList>
          <DesktopIndividualTabs />
        </ProfileTabList>
        <TabsContent value="about" className="flex grow flex-col sm:p-0">
          <ProfileAbout profile={userProfile} className="max-w-104 pb-6" />
        </TabsContent>
        <TabsContent value="organizations" className="grow">
          <ProfileOrganizations>
            <ProfileOrganizationsSuspense
              slug={profile.slug}
              showBreadcrumb={false}
            />
          </ProfileOrganizations>
        </TabsContent>
        <TabsContent value="following" className="grow">
          <ProfileFollowing profileId={profile.id} />
        </TabsContent>
      </ProfileColumn>
    </ProfileTabs>
  );
};
