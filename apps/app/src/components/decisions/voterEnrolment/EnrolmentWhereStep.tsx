'use client';

import { type RouterOutput, getMutationKey, trpc } from '@op/api/client';
import { useDebounce } from '@op/hooks';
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
import { useIsMutating, useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { LuCheck, LuCircleAlert } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import {
  type AddressOption,
  AddressCombobox,
  addressOptionLabel,
} from '../location/AddressCombobox';
import type { EnrolmentScreen } from './voterEnrolmentAnalytics';

const MIN_ADDRESS_QUERY_LENGTH = 3;

interface EnrolmentWhereStepProps {
  instanceId: string;
  onStepViewed: (step: EnrolmentScreen) => void;
  onRegistered: () => void;
}

type AddressResolution = RouterOutput['decision']['resolveVoterAddress'];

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

  const refreshEnrolment = () =>
    utils.decision.getVoterEnrolment.invalidate({
      processInstanceId: instanceId,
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
  const activeRule = rule ?? {
    attestation: '',
    boundary: false,
    chooseCategory: false,
  };
  const needsCategory = enrolment?.step === 'awaiting_category';
  // Finishing freezes the row, so it waits for any category or address write
  // in flight, or the voter's choice is lost.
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

const AddressField = ({
  instanceId,
  isRequired,
  canChooseInstead,
  onResolved,
}: {
  instanceId: string;
  isRequired: boolean;
  canChooseInstead: boolean;
  /** Awaited, so the lookup stays pending until the enrolment is read back. */
  onResolved: () => Promise<unknown>;
}) => {
  const t = useTranslations('decisions.voterEnrolment');
  const utils = trpc.useUtils();
  const inputId = useId();
  const hintId = useId();
  const resultId = useId();
  const errorId = useId();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<AddressOption | null>(null);
  // Each search is a billable, uncached Places call.
  const [debouncedQuery] = useDebounce(query.trim(), 300);

  // Through the mutation, so the text never sits in a request URL.
  const suggestions = useQuery({
    queryKey: ['voterAddressSuggestions', instanceId, debouncedQuery],
    queryFn: () =>
      utils.client.decision.suggestVoterAddresses.mutate({
        processInstanceId: instanceId,
        query: debouncedQuery,
      }),
    enabled: debouncedQuery.length >= MIN_ADDRESS_QUERY_LENGTH,
    placeholderData: (previous) => previous,
    gcTime: 0,
  });

  const resolve = trpc.decision.resolveVoterAddress.useMutation({
    onSuccess: (result) =>
      result.status === 'resolved' ? onResolved() : undefined,
  });

  const hasQuery = query.trim().length >= MIN_ADDRESS_QUERY_LENGTH;
  const isSearching =
    hasQuery && (suggestions.isFetching || query.trim() !== debouncedQuery);

  const isCurrent =
    selected !== null && resolve.variables?.address === selected.address;
  const result = isCurrent ? resolve.data : undefined;
  const failure = suggestions.isError
    ? 'addressLookupFailed'
    : isCurrent
      ? getFailure(result?.status, resolve.isError)
      : null;

  let outcome: ReactNode = null;
  if (isCurrent && resolve.isPending) {
    outcome = <FieldDescription>{t('findingProgress')}</FieldDescription>;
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
        isSearching={isSearching}
        hasQuery={hasQuery}
        onQueryChange={(next) => {
          setQuery(next);
          if (selected && next !== addressOptionLabel(selected)) {
            setSelected(null);
          }
        }}
        onSelect={(item) => {
          setSelected(item);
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
  onChosen,
}: {
  instanceId: string;
  selectedId: string | null;
  isAlternative: boolean;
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
