import { Suspense } from 'react';

import { ProcessAdminOverviewSkeleton } from '@/components/decisions/ProcessAdmin/ProcessAdminOverviewSkeleton';

const ManageLayout = ({ children }: { children: React.ReactNode }) => (
  <Suspense fallback={<ProcessAdminOverviewSkeleton />}>{children}</Suspense>
);

export default ManageLayout;
