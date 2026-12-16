// Server-safe: the wizard page reads these too.
export const WIZARD_PATH = '/decisions/new';

/** `?start=` value that opens on the type question, past the intro. */
export const SKIP_INTRO_START = 'type';

export const WIZARD_PAST_INTRO_PATH = `${WIZARD_PATH}?start=${SKIP_INTRO_START}`;
