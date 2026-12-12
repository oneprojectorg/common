/**
 * How links open the setup wizard. Server-safe: the wizard page reads it too.
 */
export const WIZARD_PATH = '/decisions/new';

/** `?start=` value that opens on the type question, past the intro. */
export const SKIP_INTRO_START = 'type';

/** For links that have already made the intro's case. */
export const WIZARD_PAST_INTRO_PATH = `${WIZARD_PATH}?start=${SKIP_INTRO_START}`;
