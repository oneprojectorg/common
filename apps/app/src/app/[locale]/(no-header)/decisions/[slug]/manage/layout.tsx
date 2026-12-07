import { Suspense } from 'react';

import { ProcessAdminRouteSkeleton } from '@/components/decisions/ProcessAdmin/ProcessAdminRouteSkeleton';

const ManageLayout = ({ children }: { children: React.ReactNode }) => (
  <Suspense fallback={<ProcessAdminRouteSkeleton />}>{children}</Suspense>
);

export default ManageLayout;
