'use client';

import { trpc } from '@op/api/client';
import type {
  VoterAddressResolutionStatus,
  VoterEnrolmentStatus,
} from '@op/common/client';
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
  enrolment: VoterEnrolmentStatus;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEnrolled: () => void;
}

type AddressResolutionMiss = Exclude<VoterAddressResolutionStatus, 'resolved'>;

const ADDRESS_MISS_KEYS = {
  not_found: 'voterAttestationAddressNotFoundError',
  lookup_failed: 'voterAttestationAddressLookupFailedError',
  outside: 'voterAttestationAddressOutsideError',
} as const satisfies Record<AddressResolutionMiss, string>;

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

  const utils = trpc.useUtils();

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      if (affirmMutation.isPending) {
        return;
      }
      setAddress('');
      setAddressMiss(null);
      resolveAddressMutation.reset();
    }
    onOpenChange(nextOpen);
  };

  const resolveAddressMutation =
    trpc.decision.resolveVoterEnrolmentAddress.useMutation({
      onSuccess: (result) => {
        if (result.status === 'resolved') {
          setAddressMiss(null);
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
      handleOpenChange(false);
      onEnrolled();
    },
    onError: (error) => {
      logger.error('Failed to affirm the voter attestation', { error });
      toast.error(t('voterAttestationError'));
    },
  });

  const step =
    enrolment.status === 'awaiting_address' &&
    resolveAddressMutation.data?.status !== 'resolved'
      ? 'address'
      : 'agree';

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
            <form
              id="voter-enrolment-address-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (address.trim()) {
                  resolveAddressMutation.mutate({
                    processInstanceId: instanceId,
                    address,
                  });
                }
              }}
              className="flex flex-col gap-6"
            >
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
            </form>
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
          <DialogClose
            render={
              <Button variant="outline" disabled={affirmMutation.isPending} />
            }
          >
            {tShared('Cancel')}
          </DialogClose>
          {step === 'address' ? (
            <Button
              type="submit"
              form="voter-enrolment-address-form"
              disabled={!address.trim()}
              loading={resolveAddressMutation.isPending}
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
