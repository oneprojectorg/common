import { Suspense } from 'react';

import { ProcessAdminRouteSkeleton } from '@/components/decisions/ProcessAdmin/ProcessAdminRouteSkeleton';

// Not a loading.tsx: that would cut the prefetch short.
const ManageLayout = ({ children }: { children: React.ReactNode }) => (
  <Suspense fallback={<ProcessAdminRouteSkeleton />}>{children}</Suspense>
);

export default ManageLayout;
