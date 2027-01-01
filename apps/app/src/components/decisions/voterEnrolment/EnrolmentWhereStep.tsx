'use client';

import { type RouterOutput, trpc } from '@op/api/client';
import { Alert, AlertTitle } from '@op/sense/Alert';
import { Button } from '@op/sense/Button';
import { Checkbox } from '@op/sense/Checkbox';
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@op/sense/Field';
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
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { LuCheck, LuCircleAlert } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { AddressCombobox } from '../location/AddressCombobox';
import { useAddressQuery } from '../location/useAddressQuery';
import type { EnrolmentScreen } from './voterEnrolmentAnalytics';

const MIN_ADDRESS_QUERY_LENGTH = 3;

interface EnrolmentWhereStepProps {
  instanceId: string;
  onStepViewed: (step: EnrolmentScreen) => void;
  onRegistered: () => void;
}

type AddressResolution = RouterOutput['decision']['resolveVoterAddress'];
type ResolveMutation = ReturnType<
  typeof trpc.decision.resolveVoterAddress.useMutation
>;
type ChooseMutation = ReturnType<
  typeof trpc.decision.chooseVoterCategory.useMutation
>;

// The address is matched once and never kept. The copy never names the kind of
// term: only the term's own label shows.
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
  // The field no longer shows the address the row was placed with.
  const [isAddressEdited, setIsAddressEdited] = useState(false);

  // Returned from onSuccess, so each write stays pending until the
  // enrolment is read back.
  const refreshEnrolment = () =>
    utils.decision.getVoterEnrolment.invalidate({
      processInstanceId: instanceId,
    });
  const resolve = trpc.decision.resolveVoterAddress.useMutation({
    onSuccess: (result) =>
      result.status === 'resolved' ? refreshEnrolment() : undefined,
  });
  const choose = trpc.decision.chooseVoterCategory.useMutation({
    onSuccess: () => {
      setIsAddressEdited(false);
      return refreshEnrolment();
    },
  });

  // Not invalidated: an enrolled status would unmount this dialog before the
  // confirmation shows. The gate refreshes it on close.
  const affirm = trpc.decision.affirmVoterAttestation.useMutation({
    onSuccess: onRegistered,
  });

  useEffect(() => {
    onStepViewed('where');
  }, [onStepViewed]);

  // The gate mounts this only for a phase with a rule.
  if (!rule) {
    return null;
  }

  const needsCategory = enrolment?.step === 'awaiting_category';
  // Finishing freezes the row, so it waits for any category or address write
  // in flight, or the voter's choice is lost.
  const isPlacing = resolve.isPending || choose.isPending;
  const canFinish =
    !needsCategory &&
    !isAddressEdited &&
    isAttested &&
    !isPlacing &&
    !affirm.isPending;

  let description = t('whereAttestDescription');
  if (rule.boundary) {
    description = t('whereAddressDescription');
  } else if (rule.chooseCategory) {
    description = t('whereChooseDescription');
  }

  const isPlaced = rule.boundary || rule.chooseCategory;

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
        {rule.boundary ? (
          <AddressField
            instanceId={instanceId}
            isRequired={!rule.chooseCategory}
            canChooseInstead={rule.chooseCategory}
            resolve={resolve}
            isPlacing={isPlacing}
            isEdited={isAddressEdited}
            onEditedChange={setIsAddressEdited}
          />
        ) : null}

        {rule.chooseCategory ? (
          <CategoryField
            instanceId={instanceId}
            selectedId={enrolment?.taxonomyTermId ?? null}
            isAlternative={rule.boundary}
            isRequired={needsCategory}
            choose={choose}
            isPlacing={isPlacing}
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
          label={<bdi>{rule.attestation || t('attestationFallback')}</bdi>}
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

const AddressField = ({
  instanceId,
  isRequired,
  canChooseInstead,
  resolve,
  isPlacing,
  isEdited,
  onEditedChange,
}: {
  instanceId: string;
  isRequired: boolean;
  canChooseInstead: boolean;
  resolve: ResolveMutation;
  /** An address or category write is in flight; a second would race it. */
  isPlacing: boolean;
  isEdited: boolean;
  onEditedChange: (isEdited: boolean) => void;
}) => {
  const t = useTranslations('decisions.voterEnrolment');
  const utils = trpc.useUtils();
  const inputId = useId();
  const hintId = useId();
  const resultId = useId();
  const errorId = useId();
  const search = useAddressQuery(MIN_ADDRESS_QUERY_LENGTH);

  // Through the mutation, so the text never sits in a request URL, and kept
  // out of the persisted cache.
  const suggestions = useQuery({
    queryKey: ['voterAddressSuggestions', instanceId, search.debouncedQuery],
    queryFn: ({ signal }) =>
      utils.client.decision.suggestVoterAddresses.mutate(
        { processInstanceId: instanceId, query: search.debouncedQuery },
        { signal },
      ),
    enabled: search.enabled,
    placeholderData: (previous) => previous,
    retry: false,
    meta: { persist: false },
  });

  const result = resolve.data;
  const failure = getFailure(result?.status, resolve.isError);

  let outcome: ReactNode = null;
  if (resolve.isPending) {
    outcome = <FieldDescription>{t('findingProgress')}</FieldDescription>;
  } else if (isEdited) {
    outcome = <FieldDescription>{t('addressPickAgain')}</FieldDescription>;
  } else if (result?.status === 'resolved') {
    outcome = (
      <FieldDescription className="flex items-center gap-1.5 text-success">
        <LuCheck aria-hidden className="size-4 shrink-0" />
        <span>
          {result.boundary
            ? t.rich('addressResolved', {
                name: result.boundary.name,
                bdi: (chunks: ReactNode) => <bdi>{chunks}</bdi>,
              })
            : t('addressAccepted')}
        </span>
      </FieldDescription>
    );
  }

  return (
    <Field data-invalid={failure ? true : undefined}>
      <FieldLabel htmlFor={inputId}>
        {t('addressLabel')}
        {isRequired ? <RequiredAsterisk /> : null}
      </FieldLabel>
      <AddressCombobox
        items={suggestions.data?.items ?? []}
        isSearching={search.isSearching(suggestions.isFetching)}
        hasQuery={search.hasQuery}
        onQueryChange={(next) => {
          search.setQuery(next);
          if (resolve.isPending || result?.status === 'resolved') {
            onEditedChange(true);
          }
          // Reset drops the pending flag, not the write, so it waits.
          if (!resolve.isPending) {
            resolve.reset();
          }
        }}
        onSelect={(item) => {
          if (isPlacing) {
            return;
          }
          onEditedChange(false);
          resolve.mutate({
            processInstanceId: instanceId,
            address: item.address,
          });
        }}
        inputProps={{
          id: inputId,
          autoComplete: 'off',
          placeholder: t('addressPlaceholder'),
          'aria-required': isRequired || undefined,
          'aria-invalid': failure ? true : undefined,
          'aria-describedby': failure
            ? `${hintId} ${resultId} ${errorId}`
            : `${hintId} ${resultId}`,
        }}
      />
      <FieldDescription id={hintId}>{t('addressHint')}</FieldDescription>
      <div id={resultId} aria-live="polite">
        {outcome}
      </div>
      {failure ? (
        <FieldError id={errorId}>
          {t(failure)}
          {canChooseInstead ? (
            <FieldDescription>{t('chooseInsteadHint')}</FieldDescription>
          ) : null}
        </FieldError>
      ) : null}
    </Field>
  );
};

const CategoryField = ({
  instanceId,
  selectedId,
  isAlternative,
  isRequired,
  choose,
  isPlacing,
}: {
  instanceId: string;
  selectedId: string | null;
  isAlternative: boolean;
  isRequired: boolean;
  choose: ChooseMutation;
  isPlacing: boolean;
}) => {
  const t = useTranslations('decisions.voterEnrolment');
  const triggerId = useId();
  const errorId = useId();
  const [{ items: categories }] = trpc.decision.getCategories.useSuspenseQuery({
    processInstanceId: instanceId,
  });

  // SelectValue shows the raw value unless the root has the labels.
  const items = categories.map((category) => ({
    value: category.id,
    label: category.name,
  }));
  const value =
    (choose.isPending ? choose.variables?.taxonomyTermId : selectedId) ?? null;

  return (
    <Field data-invalid={choose.isError || undefined}>
      <FieldLabel htmlFor={triggerId}>
        {isAlternative ? t('chooseInsteadLabel') : t('chooseLabel')}
        {isRequired && !isAlternative ? <RequiredAsterisk /> : null}
      </FieldLabel>
      <Select
        items={items}
        value={value}
        disabled={isPlacing}
        onValueChange={(next) => {
          if (next) {
            choose.mutate({
              processInstanceId: instanceId,
              taxonomyTermId: next,
            });
          }
        }}
      >
        <SelectTrigger
          id={triggerId}
          className="w-full"
          aria-invalid={choose.isError || undefined}
          aria-describedby={choose.isError ? errorId : undefined}
        >
          {/* Admin-authored and clamped: `dir="auto"`, not `<bdi>`. */}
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
      {choose.isError ? (
        <FieldError id={errorId}>{t('chooseError')}</FieldError>
      ) : null}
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
