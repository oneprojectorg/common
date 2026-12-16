import { ProcessAdminOverviewSkeleton } from '@/components/decisions/ProcessAdmin/ProcessAdminOverviewSkeleton';
import {
  DecisionContentSkeleton,
  DecisionHeaderBarSkeleton,
} from '@/components/skeletons/DecisionSkeleton';

import { getHasProcessPage } from './(decision-view)/getHasProcessPage';

// First-load skeleton for /decisions/[slug], shaped like the page the viewer
// gets: the process page, or the old header bar plus the overview. Direct
// loads of /current briefly show this shape too.
//
// The old shell mirrors the (decision-view) layout's grid — h-dvh with scroll
// confined to the content row — so the scrollbar lives in the same place
// during load and after resolve (no gutter shift, no scroll-position reset).
export default async function Loading() {
  if (await getHasProcessPage()) {
    return <ProcessAdminOverviewSkeleton />;
  }

  return (
    <div className="grid h-dvh grid-rows-[auto_1fr]">
      <DecisionHeaderBarSkeleton />
      <div className="overflow-x-clip overflow-y-auto">
        <DecisionContentSkeleton />
      </div>
    </div>
  );
}
