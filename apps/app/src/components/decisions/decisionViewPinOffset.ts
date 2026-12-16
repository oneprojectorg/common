'use client';

import { createContext, use } from 'react';

/**
 * Px below the decision view's scroll container top where the proposals filter
 * bar pins. The old header's Overview/Current toggle floats over the top of the
 * scroll container on mobile, so the bar pins 56px down, just under it; the
 * process top bar has no floating toggle and provides 0.
 */
export const DecisionViewPinOffsetContext = createContext(56);

export const useDecisionViewPinOffset = () => use(DecisionViewPinOffsetContext);
