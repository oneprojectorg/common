import type { ComponentType } from 'react';
import {
  LuBell,
  LuCirclePlus,
  LuClipboardCheck,
  LuEyeOff,
  LuFilePlus,
  LuLink,
  LuListChecks,
  LuMegaphone,
  LuMessageSquarePlus,
  LuRepeat,
  LuShare2,
  LuUserCheck,
  LuUsers,
  LuVote,
  LuWallet,
} from 'react-icons/lu';

import type { CapabilityKey } from '../types';

type IconComponent = ComponentType<{ className?: string }>;

export const CAPABILITY_ICONS = {
  assignReviews: LuUserCheck,
  buildScoringRubric: LuListChecks,
  carryOverReviews: LuRepeat,
  chooseHowPeopleVote: LuVote,
  coWriteSubmissions: LuUsers,
  extendOriginalForm: LuFilePlus,
  keepVotesAnonymous: LuEyeOff,
  notifyParticipants: LuBell,
  publishOutcome: LuMegaphone,
  setBudgetLimits: LuWallet,
  setYourOwnQuestions: LuCirclePlus,
  shareSummaryPage: LuShare2,
  startLinkedProposals: LuLink,
  trackReviewProgress: LuClipboardCheck,
  turnOnComments: LuMessageSquarePlus,
} satisfies Record<CapabilityKey, IconComponent>;
