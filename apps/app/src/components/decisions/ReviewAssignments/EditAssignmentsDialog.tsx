'use client';

import { Dialog } from '@op/sense/Dialog';

import { useLastOpenId } from '../useLastOpenId';
import { ManageAssignmentsDialogContent } from './ManageAssignmentsDialog';

interface EditAssignmentsDialogProps {
  processInstanceId: string;
  phaseId: string;
  reviewerProfileId: string | null;
  onClose: () => void;
}

export function EditAssignmentsDialog({
  processInstanceId,
  phaseId,
  reviewerProfileId,
  onClose,
}: EditAssignmentsDialogProps) {
  const shownReviewerProfileId = useLastOpenId(reviewerProfileId);

  return (
    <Dialog
      open={reviewerProfileId !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      {shownReviewerProfileId ? (
        <ManageAssignmentsDialogContent
          processInstanceId={processInstanceId}
          phaseId={phaseId}
          reviewerProfileId={shownReviewerProfileId}
          onSaved={onClose}
        />
      ) : null}
    </Dialog>
  );
}
