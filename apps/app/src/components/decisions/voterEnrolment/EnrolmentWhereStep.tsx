'use client';

import { type RouterOutput, getMutationKey, trpc } from '@op/api/client';
import { Alert, AlertTitle } from '@op/sense/Alert';
import { Button } from '@op/sense/Button';
import { Checkbox } from '@op/sense/Checkbox';
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import { Field, FieldDescription, FieldLabel } from '@op/sense/Field';
import { Input } from '@op/sense/Input';
import { OptionBox } from '@op/sense/OptionBox';
import { RequiredAsterisk } from '@op/sense/RequiredAsterisk';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@op/sense/Select';
import { useIsMutating } from '@tanstack/react-query';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { LuCheck, LuCircleAlert } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import type { EnrolmentScreen } from './voterEnrolmentAnalytics';

interface EnrolmentWhereStepProps {
  instanceId: string;
  onStepViewed: (step: EnrolmentScreen) => void;
  onRegistered: () => void;
}

type AddressResolution = RouterOutput['decision']['resolveVoterAddress'];

/**
 * The last step for a signed-in voter: place the ballot (from a home address,
 * by choosing directly, or both, as the phase rule allows) and affirm the
 * rule's attestation. The address is sent once to be matched and never kept.
 *
 * The copy never names the kind of term the ballot is placed in: a process
 * may use its categories for any kind of area or group, and only the
 * term's own label is shown.
 */
export const EnrolmentWhereStep = ({
  instanceId,
  onStepViewed,
  onRegistered,
}: EnrolmentWhereStepProps) => {
  const t = useTranslations('decisions.voterEnrolment');
  const utils = trpc.useUtils();
  const attestationId = useId();
  const [{ rule, enrolment }] =
    trpc.decision.getVoterEnrolment.useSuspenseQuery({
      processInstanceId: instanceId,
    });
  const [isAttested, setIsAttested] = useState(false);

  const refreshEnrolment = () =>
    utils.decision.getVoterEnrolment.invalidate({
      processInstanceId: instanceId,
    });

  // Deliberately not invalidated on success: the enrolment turning "enrolled"
  // would unmount the bar and this dialog before the confirmation shows. The
  // gate refreshes it when the voter closes the confirmation.
  const affirm = trpc.decision.affirmVoterAttestation.useMutation({
    onSuccess: onRegistered,
  });

  useEffect(() => {
    onStepViewed('where');
  }, [onStepViewed]);

  // The gate mounts this only for a phase with a rule.
  const activeRule = rule ?? {
    attestation: '',
    boundary: false,
    chooseCategory: false,
  };
  const needsCategory = enrolment?.step === 'awaiting_category';
  // Finishing freezes the row, and a category or address write still on
  // its way would then be refused and the voter's choice lost. Finish waits
  // for them, even an optional choice the step doesn't ask for: each write
  // stays pending until the enrolment has been read back.
  const isPlacing =
    useIsMutating({
      mutationKey: getMutationKey(trpc.decision.chooseVoterCategory),
    }) +
      useIsMutating({
        mutationKey: getMutationKey(trpc.decision.resolveVoterAddress),
      }) >
    0;
  const canFinish =
    !needsCategory && isAttested && !isPlacing && !affirm.isPending;

  let description = t('whereAttestDescription');
  if (activeRule.boundary) {
    description = t('whereAddressDescription');
  } else if (activeRule.chooseCategory) {
    description = t('whereChooseDescription');
  }

  const isPlaced = activeRule.boundary || activeRule.chooseCategory;

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-center">
          {isPlaced ? t('whereTitle') : t('attestTitle')}
        </DialogTitle>
        <DialogDescription className="text-center">
          {description}
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-4 px-6 py-4">
        {activeRule.boundary ? (
          <AddressField
            instanceId={instanceId}
            isRequired={!activeRule.chooseCategory}
            canChooseInstead={activeRule.chooseCategory}
            onResolved={refreshEnrolment}
          />
        ) : null}

        {activeRule.chooseCategory ? (
          <CategoryField
            instanceId={instanceId}
            selectedId={enrolment?.taxonomyTermId ?? null}
            isAlternative={activeRule.boundary}
            isRequired={needsCategory}
            onChosen={refreshEnrolment}
          />
        ) : null}

        <OptionBox
          htmlFor={attestationId}
          control={
            <Checkbox
              id={attestationId}
              checked={isAttested}
              onCheckedChange={(checked) => setIsAttested(checked)}
            />
          }
          label={
            // Written by the process admin, shown as they wrote it.
            <bdi>{activeRule.attestation || t('attestationFallback')}</bdi>
          }
        />

        <div aria-live="polite">
          {affirm.isError ? (
            <Alert variant="destructive">
              <LuCircleAlert />
              <AlertTitle>{t('finishError')}</AlertTitle>
            </Alert>
          ) : null}
        </div>
      </div>

      <DialogFooter className="flex-col sm:flex-col">
        <Button
          className="w-full"
          loading={affirm.isPending}
          disabled={!canFinish}
          onClick={() => affirm.mutate({ processInstanceId: instanceId })}
        >
          {t('finishAction')}
        </Button>
      </DialogFooter>
    </>
  );
};

/**
 * The home address, matched to a boundary when it loses focus or on "Find".
 * The result is announced under the field.
 */
const AddressField = ({
  instanceId,
  isRequired,
  canChooseInstead,
  onResolved,
}: {
  instanceId: string;
  isRequired: boolean;
  /** The voter may pick from the list below when the address doesn't place them. */
  canChooseInstead: boolean;
  /** Awaited, so the lookup stays pending until the enrolment is read back. */
  onResolved: () => Promise<unknown>;
}) => {
  const t = useTranslations('decisions.voterEnrolment');
  const inputId = useId();
  const hintId = useId();
  const resultId = useId();
  const [address, setAddress] = useState('');
  const [lookedUp, setLookedUp] = useState<string | null>(null);

  const resolve = trpc.decision.resolveVoterAddress.useMutation({
    onSuccess: (result) =>
      result.status === 'resolved' ? onResolved() : undefined,
  });

  // Leaving the field looks the address up once; "Find" also tries again
  // after a failed lookup, which is what its message asks for.
  const find = ({ retry }: { retry: boolean }) => {
    const trimmed = address.trim();
    if (!trimmed || resolve.isPending) {
      return;
    }
    if (
      trimmed === lookedUp &&
      (!retry || resolve.data?.status === 'resolved')
    ) {
      return;
    }
    setLookedUp(trimmed);
    resolve.mutate({ processInstanceId: instanceId, address: trimmed });
  };

  // A result describes the address it was found for; once the voter edits it,
  // it no longer applies.
  const isCurrent = lookedUp !== null && lookedUp === address.trim();
  const result = isCurrent ? resolve.data : undefined;
  const failure = isCurrent
    ? getFailure(result?.status, resolve.isError)
    : null;

  let outcome: ReactNode = null;
  if (isCurrent && resolve.isPending) {
    outcome = (
      <span className="text-muted-foreground">{t('findingProgress')}</span>
    );
  } else if (result?.status === 'resolved') {
    outcome = (
      <span className="flex items-center gap-1.5 text-success">
        <LuCheck aria-hidden className="size-4 shrink-0" />
        <span>
          {result.boundary
            ? t.rich('addressResolved', {
                name: result.boundary.name,
                bdi: (chunks: ReactNode) => <bdi>{chunks}</bdi>,
              })
            : t('addressAccepted')}
        </span>
      </span>
    );
  } else if (failure) {
    outcome = (
      <span className="flex flex-col gap-1 text-destructive">
        <span>{t(failure)}</span>
        {canChooseInstead ? (
          <span className="text-muted-foreground">
            {t('chooseInsteadHint')}
          </span>
        ) : null}
      </span>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        find({ retry: true });
      }}
    >
      <Field data-invalid={failure ? true : undefined}>
        <FieldLabel htmlFor={inputId}>
          {t('addressLabel')}
          {isRequired ? <RequiredAsterisk /> : null}
        </FieldLabel>
        <div className="flex gap-2">
          <Input
            id={inputId}
            autoComplete="street-address"
            placeholder={t('addressPlaceholder')}
            aria-required={isRequired || undefined}
            aria-invalid={failure ? true : undefined}
            aria-describedby={`${hintId} ${resultId}`}
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            onBlur={() => find({ retry: false })}
          />
          <Button
            type="submit"
            variant="outline"
            disabled={!address.trim() || resolve.isPending}
          >
            {t('findAction')}
          </Button>
        </div>
        <FieldDescription id={hintId}>{t('addressHint')}</FieldDescription>
        <div id={resultId} aria-live="polite" className="text-sm">
          {outcome}
        </div>
      </Field>
    </form>
  );
};

/** Choose the term directly from the process's categories. */
const CategoryField = ({
  instanceId,
  selectedId,
  isAlternative,
  isRequired,
  onChosen,
}: {
  instanceId: string;
  selectedId: string | null;
  /** Sits under the address as the other way in, rather than on its own. */
  isAlternative: boolean;
  /** The voter cannot finish without one; otherwise the choice is offered. */
  isRequired: boolean;
  /** Awaited, so the choice stays pending until the enrolment is read back. */
  onChosen: () => Promise<unknown>;
}) => {
  const t = useTranslations('decisions.voterEnrolment');
  const triggerId = useId();
  const [{ items: categories }] = trpc.decision.getCategories.useSuspenseQuery({
    processInstanceId: instanceId,
  });
  const choose = trpc.decision.chooseVoterCategory.useMutation({
    onSuccess: onChosen,
  });

  // SelectValue shows the raw value unless the root has the labels.
  const items = categories.map((category) => ({
    value: category.id,
    label: category.name,
  }));
  const value =
    (choose.isPending ? choose.variables?.taxonomyTermId : selectedId) ?? null;

  return (
    <Field>
      <FieldLabel htmlFor={triggerId}>
        {isAlternative ? t('chooseInsteadLabel') : t('chooseLabel')}
        {isRequired && !isAlternative ? <RequiredAsterisk /> : null}
      </FieldLabel>
      <Select
        items={items}
        value={value}
        disabled={choose.isPending}
        onValueChange={(next) => {
          if (next) {
            choose.mutate({
              processInstanceId: instanceId,
              taxonomyTermId: next,
            });
          }
        }}
      >
        <SelectTrigger id={triggerId} className="w-full">
          {/* The chosen label is admin-authored and clamps: isolate it as EnumSelectField does. */}
          <SelectValue
            placeholder={t('choosePlaceholder')}
            dir="auto"
            className="ltr:text-left rtl:text-right"
          />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                <bdi>{item.label}</bdi>
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <div aria-live="polite" className="text-sm text-destructive">
        {choose.isError ? t('chooseError') : null}
      </div>
    </Field>
  );
};

type AddressFailure =
  | 'addressNotFound'
  | 'addressLookupFailed'
  | 'addressOutside';

const getFailure = (
  status: AddressResolution['status'] | undefined,
  isError: boolean,
): AddressFailure | null => {
  if (isError || status === 'lookup_failed') {
    return 'addressLookupFailed';
  }
  if (status === 'not_found') {
    return 'addressNotFound';
  }
  if (status === 'outside') {
    return 'addressOutside';
  }
  return null;
};
