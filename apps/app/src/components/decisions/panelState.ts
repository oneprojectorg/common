import { parseAsBoolean, parseAsStringLiteral, useQueryStates } from 'nuqs';

export const PANEL_TABS = ['updates', 'resources'] as const;
export type PanelTab = (typeof PANEL_TABS)[number];

const panelStateParser = parseAsStringLiteral(PANEL_TABS);

const panelParsers = {
  panel: panelStateParser,
  addResource: parseAsBoolean,
};

/** The side panel's tab (`?panel=`) and whether its Resources tab shows the add form (`?addResource=`). Reads search params, so render inside a Suspense boundary. */
export const useDecisionPanelState = () => useQueryStates(panelParsers);
