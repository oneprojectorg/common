'use client';

import { trpc } from '@op/api/client';
import type { VoterEnrolmentStatus } from '@op/common/client';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import { Field, FieldError, FieldLabel } from '@op/sense/Field';
import { Input } from '@op/sense/Input';
import { toast } from '@op/sense/Toast';
import { useState } from 'react';

import { useTranslations } from '@/lib/i18n';

interface VoterAttestationDialogProps {
  instanceId: string;
  /** The phase's enrolment rule plus the caller's step, from getVotingStatus. */
  enrolment: VoterEnrolmentStatus;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after the attestation is affirmed. */
  onEnrolled: () => void;
}

type AddressResolutionMiss = 'not_found' | 'lookup_failed' | 'outside';

const ADDRESS_MISS_KEYS = {
  not_found: 'voterAttestationAddressNotFoundError',
  lookup_failed: 'voterAttestationAddressLookupFailedError',
  outside: 'voterAttestationAddressOutsideError',
} as const satisfies Record<AddressResolutionMiss, string>;

/**
 * The self-attestation step before a vote: the voter affirms the phase's
 * eligibility statement, after giving their address when the rule asks for one.
 */
export const VoterAttestationDialog = ({
  instanceId,
  enrolment,
  open,
  onOpenChange,
  onEnrolled,
}: VoterAttestationDialogProps) => {
  const t = useTranslations('decisions.proposals');
  const tShared = useTranslations();
  const [address, setAddress] = useState('');
  const [addressMiss, setAddressMiss] = useState<AddressResolutionMiss | null>(
    null,
  );
  const [addressResolved, setAddressResolved] = useState(false);

  const utils = trpc.useUtils();
  const resolveAddressMutation =
    trpc.decision.resolveVoterEnrolmentAddress.useMutation({
      onSuccess: (result) => {
        if (result.status === 'resolved') {
          setAddressMiss(null);
          setAddressResolved(true);
          utils.decision.getVotingStatus.invalidate({
            processInstanceId: instanceId,
          });
        } else {
          setAddressMiss(result.status);
        }
      },
      onError: (error) => {
        logger.error('Failed to resolve the voter address', { error });
        setAddressMiss('lookup_failed');
      },
    });

  const affirmMutation = trpc.decision.affirmVoterEnrolment.useMutation({
    onSuccess: () => {
      utils.decision.getVotingStatus.invalidate({
        processInstanceId: instanceId,
      });
      onEnrolled();
    },
    onError: (error) => {
      logger.error('Failed to affirm the voter attestation', { error });
      toast.error(t('voterAttestationError'));
    },
  });

  const step =
    enrolment.status === 'awaiting_address' && !addressResolved
      ? 'address'
      : 'agree';

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setAddress('');
      setAddressMiss(null);
      setAddressResolved(false);
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {step === 'address'
              ? t('voterAttestationAddressTitle')
              : t('voterAttestationTitle')}
          </DialogTitle>
        </DialogHeader>

        <div aria-live="polite" className="flex flex-col gap-6 px-6 py-8">
          {step === 'address' ? (
            <>
              <DialogDescription className="text-foreground">
                {t('voterAttestationAddressDescription')}
              </DialogDescription>
              <Field data-invalid={!!addressMiss || undefined}>
                <FieldLabel htmlFor="voter-enrolment-address">
                  {t('voterAttestationAddressLabel')}
                </FieldLabel>
                <Input
                  id="voter-enrolment-address"
                  value={address}
                  autoComplete="street-address"
                  aria-invalid={!!addressMiss || undefined}
                  onChange={(event) => {
                    setAddress(event.target.value);
                    setAddressMiss(null);
                  }}
                />
                {addressMiss && (
                  <FieldError>{t(ADDRESS_MISS_KEYS[addressMiss])}</FieldError>
                )}
              </Field>
            </>
          ) : (
            <DialogDescription
              className="whitespace-pre-line text-foreground"
              dir="auto"
            >
              <bdi>{enrolment.attestation}</bdi>
            </DialogDescription>
          )}
        </div>

        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            {tShared('Cancel')}
          </DialogClose>
          {step === 'address' ? (
            <Button
              disabled={!address.trim()}
              loading={resolveAddressMutation.isPending}
              onClick={() =>
                resolveAddressMutation.mutate({
                  processInstanceId: instanceId,
                  address,
                })
              }
            >
              {tShared('Next')}
            </Button>
          ) : (
            <Button
              loading={affirmMutation.isPending}
              onClick={() =>
                affirmMutation.mutate({ processInstanceId: instanceId })
              }
            >
              {t('voterAttestationAgreeAction')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
