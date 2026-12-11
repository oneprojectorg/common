'use client';

import { useLocalStorage } from '@/utils/useLocalStorage';
import { BadgeNumber } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@op/sense/Dialog';
import { SegmentedProgress } from '@op/sense/SegmentedProgress';

import { useTranslations } from '@/lib/i18n';

interface SampleRow {
  place: number;
  title: string;
  detail: string;
  voters: number;
  pointsPerVoter: number;
}

/** Both sample bars share the winner's scale: 12 voters at 5 points each. */
const SAMPLE_MAX_POINTS = 60;

/**
 * Explains the points count to an admin the first time they open a ranked
 * selection screen for a decision.
 */
export const RankedCountIntroDialog = ({
  instanceId,
}: {
  instanceId: string;
}) => (
  // Keyed: the seen flag is read from storage once per mount, so a client
  // navigation to another decision must not reuse this one's.
  <RankedCountIntroDialogContent key={instanceId} instanceId={instanceId} />
);

const RankedCountIntroDialogContent = ({
  instanceId,
}: {
  instanceId: string;
}) => {
  const t = useTranslations('decisions');
  const [isSeen, setIsSeen] = useLocalStorage(
    `ranked-count-intro-seen:${instanceId}`,
    false,
  );
  const dismiss = () => setIsSeen(true);

  return (
    <Dialog
      open={!isSeen}
      onOpenChange={(open) => {
        if (!open) {
          dismiss();
        }
      }}
    >
      <DialogContent showCloseButton={false}>
        <DialogTitle className="px-6 pt-8 pb-4 text-center">
          {t('pointsOrderTitle')}
        </DialogTitle>
        <div className="flex flex-col gap-6 px-6 pt-2 pb-6">
          <RankedCountExample />
          <p className="text-center text-sm text-balance text-muted-foreground">
            {t('review.countIntroNote')}
          </p>
        </div>
        <div className="flex px-6 pb-6">
          <Button variant="outline" className="w-full" onClick={dismiss}>
            {t('review.countIntroAction')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

/** The worked example and the rule it shows; goes inside a `Dialog`. */
export const RankedCountExample = () => {
  const t = useTranslations('decisions');

  const sampleRows: SampleRow[] = [
    {
      place: 1,
      title: t('review.countIntroSampleTitle1'),
      detail: t('review.countIntroSampleDetail1'),
      voters: 12,
      pointsPerVoter: 5,
    },
    {
      place: 2,
      title: t('review.countIntroSampleTitle2'),
      detail: t('review.countIntroSampleDetail2'),
      voters: 20,
      pointsPerVoter: 2,
    },
  ];

  return (
    <>
      {/* The description below says what the picture shows. */}
      <div aria-hidden className="flex flex-col gap-4">
        <p className="text-center text-sm text-muted-foreground">
          {t('review.countIntroExampleLabel')}
        </p>
        {sampleRows.map((row) => (
          <SampleProposal key={row.place} row={row} />
        ))}
      </div>
      <DialogDescription className="text-center text-base text-balance text-foreground">
        {t('review.countIntroBody')}
      </DialogDescription>
    </>
  );
};

/** One segment per voter, as wide as the points that voter gave. */
const SampleProposal = ({ row }: { row: SampleRow }) => {
  const t = useTranslations('decisions.review');

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 text-sm text-muted-foreground">
        <BadgeNumber
          variant={row.place === 1 ? 'default' : 'secondary'}
          className="font-normal tabular-nums"
        >
          {row.place}
        </BadgeNumber>
        <span className="truncate font-strong text-foreground">
          {row.title}
        </span>
        <span>
          {t('pointsCount', { count: row.voters * row.pointsPerVoter })}
        </span>
        <span className="col-span-2 col-start-2">{row.detail}</span>
      </div>
      <SegmentedProgress
        max={SAMPLE_MAX_POINTS}
        segments={Array.from({ length: row.voters }, (_, voter) => ({
          id: String(voter),
          value: row.pointsPerVoter,
        }))}
      />
    </div>
  );
};
