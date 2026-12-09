'use client';

import { Badge } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@op/sense/Dialog';
import { useDirection } from '@op/sense/Direction';
import { cn } from '@op/sense/lib/utils';
import {
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  createContext,
  useContext,
  useRef,
  useState,
  useTransition,
} from 'react';
import { LuArrowRight, LuExternalLink } from 'react-icons/lu';

import { usePathname, useRouter, useTranslations } from '@/lib/i18n';

import { DialogCloseButton } from '@/components/DialogCloseButton';

import { WIZARD_PAST_INTRO_PATH } from '../CreateProcessWizard/entry';
import { IntroBackdrop } from '../CreateProcessWizard/steps/IntroStep';
import { saveWizardOrigin } from '../CreateProcessWizard/wizardProgress';
import { STAGES } from './illustrations';
import { PROCESS_DEMO_URL, PROCESS_SUPPORT_URL } from './links';

interface ProcessAnnouncementDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface OutroProps {
  onTryItOut: () => void;
  /** Whether Try it out is on its way to the wizard. */
  isOpeningWizard: boolean;
}

/** The intro, one slide per stage, then the outro. */
const SLIDE_COUNT = STAGES.length + 2;

/** The intro isn't a step: the dots and the step count start after it. */
const STEP_COUNT = SLIDE_COUNT - 1;

/**
 * Whether the content around it is on screen. Every slide stays mounted so
 * they can cross-fade, so only the visible slide's title and description may
 * name and describe the dialog.
 */
const IsShown = createContext(true);

/**
 * The announcement that members can now set up their own process: an intro,
 * a slide for each stage of a process, and an outro that opens the setup
 * wizard past its intro. Arrow keys and swipes move between slides.
 */
export function ProcessAnnouncementDialog({
  open,
  onOpenChange,
}: ProcessAnnouncementDialogProps) {
  const router = useRouter();
  const pathname = usePathname();

  const [isOpeningWizard, startOpeningWizard] = useTransition();

  // The dialog stays up until the wizard has rendered: the wizard lives
  // outside this layout, so arriving there takes the dialog away. Closing it
  // first would flash the page underneath while the wizard loads.
  const tryItOut = () => {
    saveWizardOrigin(pathname);
    startOpeningWizard(() => router.push(WIZARD_PAST_INTRO_PATH));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <AnnouncementSlides
        onTryItOut={tryItOut}
        isOpeningWizard={isOpeningWizard}
      />
    </Dialog>
  );
}

function AnnouncementSlides({ onTryItOut, isOpeningWizard }: OutroProps) {
  const t = useTranslations('decisions.processAnnouncement');
  const isRtl = useDirection() === 'rtl';
  const [index, setIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const isLast = index === SLIDE_COUNT - 1;
  const view = index === 0 ? 'intro' : isLast ? 'outro' : 'stage';
  // The stage view keeps its last picture while the intro or outro shows.
  const stage = Math.min(Math.max(index - 1, 0), STAGES.length - 1);

  // Callers stay in range: the intro ignores keys and swipes, the outro has
  // no Next, and the footer is inert on the intro.
  const goTo = (target: number) => {
    setIndex(target);

    // The pressed button may be about to go inert, dropping focus to the body:
    // anything in a view, Back on the way to the intro, Next on the way to the
    // outro. Hold focus on the dialog instead.
    const pressed = document.activeElement;
    const isLeavingFooter =
      pressed?.closest('[data-footer]') &&
      (target === 0 || target === SLIDE_COUNT - 1);

    if (pressed?.closest('[data-view]') || isLeavingFooter) {
      dialogRef.current?.focus({ preventScroll: true });
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // The intro moves on only by its own button.
    if (index === 0) {
      return;
    }

    const back = isRtl ? 'ArrowRight' : 'ArrowLeft';
    const forward = isRtl ? 'ArrowLeft' : 'ArrowRight';

    if (event.key === back) {
      goTo(index - 1);
    } else if (event.key === forward && !isLast) {
      goTo(index + 1);
    } else {
      return;
    }

    event.preventDefault();
  };

  return (
    <DialogContent
      ref={dialogRef}
      showCloseButton={false}
      onKeyDown={onKeyDown}
      // A screen wide enough for the card but too short for it (a phone on its
      // side) gets the whole screen instead, as a phone held upright does.
      className="gap-0 overflow-hidden p-0 sm:h-146 sm:max-w-155 sm:rounded-3xl [@media(width>=40rem)_and_(height<36rem)]:inset-0 [@media(width>=40rem)_and_(height<36rem)]:h-auto [@media(width>=40rem)_and_(height<36rem)]:max-h-none [@media(width>=40rem)_and_(height<36rem)]:max-w-none [@media(width>=40rem)_and_(height<36rem)]:translate-none [@media(width>=40rem)_and_(height<36rem)]:rounded-none [@media(width>=40rem)_and_(height<36rem)]:border-0"
    >
      {/* The three views share one cell and cross-fade. Inside the stage view
          only the picture's contents move; its frame and the footer stay put.
          The footer has a row of its own, so a slide that scrolls never runs
          under it; the intro, which hides the footer, takes that row too. On a
          phone on its side there are two columns: a stage's picture runs down
          the first, and its text and the footer share the second. */}
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] [@media(width>=40rem)_and_(height<36rem)]:grid-cols-2">
        <View
          when={view === 'intro'}
          name="intro"
          className="row-span-2 [@media(width>=40rem)_and_(height<36rem)]:col-end-3"
        >
          <IntroSlide onContinue={() => goTo(1)} />
        </View>
        <View
          when={view === 'stage'}
          name="stage"
          className="[@media(width>=40rem)_and_(height<36rem)]:col-end-3 [@media(width>=40rem)_and_(height<36rem)]:row-end-3 [@media(width>=40rem)_and_(height<36rem)]:grid [@media(width>=40rem)_and_(height<36rem)]:grid-cols-subgrid [@media(width>=40rem)_and_(height<36rem)]:grid-rows-subgrid"
        >
          <StageView
            stage={stage}
            onSwipe={(direction) => goTo(index + direction)}
          />
        </View>
        <View
          when={view === 'outro'}
          name="outro"
          className="[@media(width>=40rem)_and_(height<36rem)]:col-end-3"
        >
          <OutroSlide
            onTryItOut={onTryItOut}
            isOpeningWizard={isOpeningWizard}
          />
        </View>

        <SlideFooter
          step={index}
          isBesidePicture={view === 'stage'}
          onBack={() => goTo(index - 1)}
          onNext={isLast ? undefined : () => goTo(index + 1)}
        />
      </div>

      <p className="sr-only" aria-live="polite">
        {index > 0 ? t('stepStatus', { step: index, total: STEP_COUNT }) : ''}
      </p>

      <DialogCloseButton />
    </DialogContent>
  );
}

/**
 * Content that fades in when `when` holds and its parent is on screen, and is
 * hidden from assistive tech otherwise.
 */
function Shown({
  when,
  className,
  hiddenClassName,
  children,
  ...props
}: Omit<ComponentProps<'div'>, 'children'> & {
  when: boolean;
  hiddenClassName: string;
  children: ReactNode;
}) {
  const isShown = useContext(IsShown) && when;

  return (
    <IsShown.Provider value={isShown}>
      <div
        aria-hidden={!when}
        className={cn(className, !when && hiddenClassName)}
        {...props}
      >
        {children}
      </div>
    </IsShown.Provider>
  );
}

function View({
  when,
  name,
  className,
  children,
}: {
  when: boolean;
  name: string;
  /** Where it sits in the grid, when it spans more than the first cell. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <Shown
      when={when}
      data-view={name}
      inert={!when}
      // Scrolls when the screen is too short for the slide: a landscape phone.
      className={cn(
        'col-start-1 row-start-1 flex min-h-0 flex-col overflow-y-auto transition-opacity duration-300 ease-out motion-reduce:transition-none',
        className,
      )}
      hiddenClassName="pointer-events-none opacity-0"
    >
      {children}
    </Shown>
  );
}

/** Names or describes the dialog only while it is on screen. */
function SlideText({
  as,
  className,
  children,
}: {
  as: 'title' | 'description';
  className?: string;
  children: ReactNode;
}) {
  const isShown = useContext(IsShown);

  if (as === 'title') {
    // The primitive's styles, so a hidden slide's heading looks the same.
    return isShown ? (
      <DialogTitle className={className}>{children}</DialogTitle>
    ) : (
      <h2 className={cn('font-serif text-title font-normal', className)}>
        {children}
      </h2>
    );
  }

  return isShown ? (
    <DialogDescription className={className}>{children}</DialogDescription>
  ) : (
    <p className={cn('text-muted-foreground', className)}>{children}</p>
  );
}

function IntroSlide({ onContinue }: { onContinue: () => void }) {
  const t = useTranslations('decisions.processAnnouncement');

  return (
    <div className="relative flex min-h-fit flex-1 flex-col items-center justify-center overflow-hidden px-6 pt-4 pb-10 text-center sm:px-12">
      <IntroBackdrop className="h-1/2 opacity-45" />
      {/* Left out on a phone on its side, which has no room for it. */}
      <FannedStageIcons />
      <Badge
        variant="secondary"
        className="relative mt-14 [@media(width>=40rem)_and_(height<36rem)]:mt-0"
      >
        {t('badge')}
      </Badge>
      <SlideText as="title" className="relative mt-3 text-display text-balance">
        {t('introHeading')}
      </SlideText>
      <SlideText
        as="description"
        className="relative mt-2 max-w-md text-base text-balance"
      >
        {t('introDescription')}
      </SlideText>
      <Button className="relative mt-6" onClick={onContinue}>
        {t('introAction')}
        <LuArrowRight data-icon="inline-end" className="rtl:-scale-x-100" />
      </Button>
    </div>
  );
}

/** Fanned out from the centre, outer tiles tilted further and lower. */
const FAN_TILT = [
  '-rotate-18 translate-y-5',
  '-rotate-6',
  'rotate-6',
  'rotate-18 translate-y-5',
];

function FannedStageIcons() {
  return (
    <div
      aria-hidden
      className="relative flex [@media(width>=40rem)_and_(height<36rem)]:hidden"
    >
      {STAGES.map(({ id, Icon }, i) => (
        <span
          key={id}
          className={cn(
            '-mx-0.5 flex size-16 items-center justify-center rounded-2xl bg-background shadow-lg ring-6 ring-background/60',
            FAN_TILT[i],
          )}
        >
          <Icon className="size-6 text-primary" />
        </span>
      ))}
    </div>
  );
}

/**
 * The picture's frame stays put: its colour cross-fades and the card inside
 * slides sideways, while the heading and description below fade.
 */
function StageView({
  stage,
  onSwipe,
}: {
  stage: number;
  onSwipe: (direction: -1 | 1) => void;
}) {
  const t = useTranslations('decisions.processAnnouncement');
  const isRtl = useDirection() === 'rtl';
  const swipeStart = useRef<number | null>(null);

  return (
    // The picture above the text, or beside it on a screen that is wide but
    // short (a phone on its side), where above would squeeze it. There the
    // picture runs the full height and the text sits above the footer.
    <div className="flex flex-1 flex-col [@media(width>=40rem)_and_(height<36rem)]:col-start-1 [@media(width>=40rem)_and_(height<36rem)]:col-end-3 [@media(width>=40rem)_and_(height<36rem)]:row-start-1 [@media(width>=40rem)_and_(height<36rem)]:row-end-3 [@media(width>=40rem)_and_(height<36rem)]:grid [@media(width>=40rem)_and_(height<36rem)]:grid-cols-subgrid [@media(width>=40rem)_and_(height<36rem)]:grid-rows-subgrid">
      {/* The picture takes the room the text leaves, up to its height on a
          desktop. */}
      <div className="flex min-h-32 flex-1 flex-col px-3 pt-3 sm:max-h-85 [@media(width>=40rem)_and_(height<36rem)]:col-start-1 [@media(width>=40rem)_and_(height<36rem)]:row-start-1 [@media(width>=40rem)_and_(height<36rem)]:row-end-3 [@media(width>=40rem)_and_(height<36rem)]:max-h-none [@media(width>=40rem)_and_(height<36rem)]:pb-3">
        {/* A swipe is a shortcut for Back and Next, which stay the way to move. */}
        <div
          aria-hidden
          className="relative flex-1 touch-pan-y overflow-hidden rounded-xl"
          onPointerDown={(event) => {
            swipeStart.current = event.clientX;
          }}
          // A scroll cancels the pointer without a pointerup: forget its start.
          onPointerCancel={() => {
            swipeStart.current = null;
          }}
          onPointerUp={(event) => {
            if (swipeStart.current === null) {
              return;
            }

            const distance =
              (event.clientX - swipeStart.current) * (isRtl ? -1 : 1);
            swipeStart.current = null;

            if (Math.abs(distance) > 40) {
              onSwipe(distance < 0 ? 1 : -1);
            }
          }}
        >
          {STAGES.map(({ id, background }, i) => (
            <div
              key={id}
              className={cn(
                'absolute inset-0 bg-linear-135 transition-opacity duration-500 ease-out motion-reduce:transition-none',
                background,
                i === stage ? 'opacity-100' : 'opacity-0',
              )}
            />
          ))}
          <div
            inert
            className="absolute inset-0 flex transition-transform duration-500 ease-in-out motion-reduce:transition-none"
            style={{
              transform: `translateX(${(isRtl ? 1 : -1) * stage * 100}%)`,
            }}
          >
            {STAGES.map(({ id, Illustration }) => (
              <div
                key={id}
                className="flex w-full shrink-0 items-center justify-center px-4"
              >
                <div className="scale-76">
                  <Illustration />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Centred in whatever room is left once the picture reaches its full
          height; with none left, it sits right under the picture. */}
      <div className="my-auto grid shrink-0 px-6 pt-4 pb-6 text-center sm:px-10 sm:pt-2 [@media(width>=40rem)_and_(height<36rem)]:col-start-2 [@media(width>=40rem)_and_(height<36rem)]:row-start-1 [@media(width>=40rem)_and_(height<36rem)]:px-8 [@media(width>=40rem)_and_(height<36rem)]:text-start">
        {STAGES.map(({ id }, i) => (
          <Shown
            key={id}
            when={i === stage}
            className="col-start-1 row-start-1 flex flex-col items-center justify-center gap-1.5 opacity-100 transition-opacity delay-150 duration-300 motion-reduce:transition-none [@media(width>=40rem)_and_(height<36rem)]:items-start"
            hiddenClassName="opacity-0 delay-0 duration-150"
          >
            <SlideText as="title" className="text-headline text-balance">
              {t(`${id}Heading`)}
            </SlideText>
            <SlideText
              as="description"
              className="w-full max-w-md text-base text-pretty"
            >
              {t(`${id}Description`)}
            </SlideText>
          </Shown>
        ))}
      </div>
    </div>
  );
}

function OutroSlide({ onTryItOut, isOpeningWizard }: OutroProps) {
  const t = useTranslations('decisions.processAnnouncement');

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center sm:px-10 [@media(width>=40rem)_and_(height<36rem)]:pt-12 [@media(width>=40rem)_and_(height<36rem)]:pb-2">
      <SlideText as="title" className="text-display text-balance">
        {t('outroHeading')}
      </SlideText>
      <SlideText as="description" className="max-w-md text-base text-balance">
        {t('outroDescription')}
      </SlideText>
      {/* Side by side on a phone on its side, to fit its height, with Try it
          out at the end as the step forward. It stays first in focus order. */}
      <div className="mt-4 flex w-full max-w-xs flex-col gap-2.5 [@media(width>=40rem)_and_(height<36rem)]:max-w-md [@media(width>=40rem)_and_(height<36rem)]:flex-row-reverse">
        <Button
          className="[@media(width>=40rem)_and_(height<36rem)]:flex-1"
          onClick={onTryItOut}
          loading={isOpeningWizard}
        >
          {t('tryItOutAction')}
        </Button>
        <ExternalLinkButton
          href={PROCESS_DEMO_URL}
          variant="outline"
          className="[@media(width>=40rem)_and_(height<36rem)]:flex-1"
        >
          {t('watchDemoAction')}
          <LuExternalLink data-icon="inline-end" aria-hidden />
        </ExternalLinkButton>
      </div>
      <ExternalLinkButton
        href={PROCESS_SUPPORT_URL}
        variant="link"
        size="inline"
        className="text-sm font-normal"
      >
        {t('supportAction')}
      </ExternalLinkButton>
    </div>
  );
}

/** A button-styled link that opens in a new tab and says so. */
function ExternalLinkButton({
  href,
  children,
  ...props
}: Pick<ComponentProps<typeof Button>, 'variant' | 'size' | 'className'> & {
  href: string;
  children: ReactNode;
}) {
  const t = useTranslations();

  return (
    <Button
      {...props}
      render={<a href={href} target="_blank" rel="noreferrer" />}
      nativeButton={false}
    >
      {children}
      <span className="sr-only"> {t('shell.newTabHint')}</span>
    </Button>
  );
}

/** Stays put between slides; hidden on the intro, which has its own button. */
function SlideFooter({
  step,
  isBesidePicture,
  onBack,
  onNext,
}: {
  step: number;
  /** Under the text in the second column, where a stage's picture has the first. */
  isBesidePicture: boolean;
  onBack: () => void;
  onNext?: () => void;
}) {
  const t = useTranslations();
  const isVisible = step > 0;

  return (
    <div
      data-footer
      inert={!isVisible}
      className={cn(
        'col-start-1 row-start-2 grid grid-cols-3 items-center px-5 pt-3 pb-5 transition-opacity duration-300 motion-reduce:transition-none',
        isBesidePicture
          ? '[@media(width>=40rem)_and_(height<36rem)]:col-start-2'
          : '[@media(width>=40rem)_and_(height<36rem)]:col-end-3',
        isVisible ? 'opacity-100' : 'pointer-events-none opacity-0',
      )}
    >
      <Button variant="ghost" className="justify-self-start" onClick={onBack}>
        {t('Back')}
      </Button>
      <StepDots step={step} />
      {/* Kept in the layout on the outro, so the dots don't shift. */}
      <Button
        inert={!onNext}
        className={cn(
          'justify-self-end transition-opacity duration-300 motion-reduce:transition-none',
          !onNext && 'pointer-events-none opacity-0',
        )}
        onClick={onNext}
      >
        {t('Next')}
      </Button>
    </div>
  );
}

function StepDots({ step }: { step: number }) {
  return (
    <div aria-hidden className="flex items-center justify-center gap-1.5">
      {Array.from({ length: STEP_COUNT }, (_, i) => (
        <span
          key={i}
          className={cn(
            'h-2 rounded-full transition-all motion-reduce:transition-none',
            i + 1 === step ? 'w-5 bg-primary' : 'w-2 bg-input',
          )}
        />
      ))}
    </div>
  );
}
