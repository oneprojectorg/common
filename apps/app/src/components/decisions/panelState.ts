import { parseAsBoolean, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useCallback } from 'react';

export const PANEL_TABS = ['updates', 'resources'] as const;
export type PanelTab = (typeof PANEL_TABS)[number];

const panelParsers = {
  panel: parseAsStringLiteral(PANEL_TABS),
  addResource: parseAsBoolean.withDefault(false),
};

/** The side panel's tab (`?panel=`) and whether its Resources tab shows the add form (`?addResource=`). Reads search params, so render inside a Suspense boundary. */
export const useDecisionPanelState = () => {
  const [{ panel, addResource }, setPanelState] = useQueryStates(panelParsers);

  const openPanel = useCallback(
    (tab: PanelTab | null, { addResource = false } = {}) =>
      setPanelState({
        panel: tab,
        addResource: tab === 'resources' && addResource,
      }),
    [setPanelState],
  );

  return {
    panel,
    isAddingResource: panel === 'resources' && addResource,
    openPanel,
  };
};
