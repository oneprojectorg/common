const CARD_PROJECT_COUNT = 3;

/**
 * Input of `projects.list` for the projects an organization stewards, last
 * updated first. The side card lists the page; the hero and the Projects tab
 * read its `total`, so the three share one request.
 */
export const getOrganizationProjectsSummaryInput = (profileId: string) => ({
  limit: CARD_PROJECT_COUNT,
  stewardProfileId: profileId,
  orderBy: 'lastUpdated' as const,
});
