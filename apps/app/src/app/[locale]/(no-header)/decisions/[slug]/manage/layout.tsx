import { Suspense } from 'react';

import { ProcessAdminRouteSkeleton } from '@/components/decisions/ProcessAdmin/ProcessAdminRouteSkeleton';

// A Suspense boundary here, unlike a loading.tsx, does not stop the prefetch,
// so moving between the overview and a phase stays instant.
const ManageLayout = ({ children }: { children: React.ReactNode }) => (
  <Suspense fallback={<ProcessAdminRouteSkeleton />}>{children}</Suspense>
);

export default ManageLayout;
