export const SMS_MAX_BODY_LENGTH = 1600;

// GSM 03.38 basic character set plus its extension table. One character off
// these tables re-encodes the whole SMS as UCS-2, which shrinks a segment
// from 160 (153 concatenated) characters to 70 (67 concatenated) units.
const GSM7_BASIC = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà',
);
const GSM7_EXTENSION = new Set('^{}\\[~]|€\f');

const SINGLE_SEGMENT_SEPTETS = 160;
const CONCATENATED_SEGMENT_SEPTETS = 153;
const SINGLE_SEGMENT_UNITS = 70;
const CONCATENATED_SEGMENT_UNITS = 67;

const countGsm7Septets = (body: string): number | null => {
  let septets = 0;
  for (const char of body) {
    if (GSM7_BASIC.has(char)) {
      septets += 1;
    } else if (GSM7_EXTENSION.has(char)) {
      septets += 2;
    } else {
      return null;
    }
  }
  return septets;
};

export const countSmsSegments = (body: string): number => {
  const septets = countGsm7Septets(body);
  if (septets !== null) {
    return septets <= SINGLE_SEGMENT_SEPTETS
      ? 1
      : Math.ceil(septets / CONCATENATED_SEGMENT_SEPTETS);
  }
  return body.length <= SINGLE_SEGMENT_UNITS
    ? 1
    : Math.ceil(body.length / CONCATENATED_SEGMENT_UNITS);
};

export const trimTrailing = (
  value: string,
  terminators: ReadonlySet<string>,
): string => {
  let end = value.length;
  while (end > 0 && terminators.has(value.charAt(end - 1))) {
    end--;
  }
  return value.slice(0, end);
};

const SMS_ELLIPSIS = '...';

const SEPARATOR = '\n';

const MARKER_ROOM = 8;

const clipToUnits = (text: string, units: number): string => {
  let kept = '';
  for (const char of text) {
    if (kept.length + char.length > units) {
      break;
    }
    kept += char;
  }
  return kept;
};

export const clipSmsText = (text: string, max: number): string =>
  text.length <= max
    ? text
    : `${clipToUnits(text, Math.max(0, max - SMS_ELLIPSIS.length)).trimEnd()}${SMS_ELLIPSIS}`;

const chunkLine = (line: string, room: number): string[] => {
  if (line.length <= room) {
    return [line];
  }
  const pieces: string[] = [];
  let current = '';
  for (const word of line.split(' ')) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= room) {
      current = candidate;
      continue;
    }
    if (current) {
      pieces.push(current);
    }
    let rest = word;
    while (rest.length > room) {
      const head = clipToUnits(rest, room);
      const take =
        head.length > 0 ? head : String.fromCodePoint(rest.codePointAt(0)!);
      pieces.push(take);
      rest = rest.slice(take.length);
    }
    current = rest;
  }
  if (current) {
    pieces.push(current);
  }
  return pieces;
};

export const splitSmsBody = ({
  heading,
  lines,
  footer,
  max = SMS_MAX_BODY_LENGTH,
}: {
  heading?: string;
  lines: ReadonlyArray<string>;
  footer?: string;
  max?: number;
}): string[] => {
  const footerRoom = footer ? footer.length + SEPARATOR.length : 0;
  const room = Math.max(
    1,
    max - MARKER_ROOM - footerRoom - (heading?.length ?? 0) - SEPARATOR.length,
  );
  const groups: string[][] = [[]];
  let used = (heading?.length ?? 0) + MARKER_ROOM + footerRoom;

  for (const line of lines.flatMap((text) => chunkLine(text, room))) {
    const group = groups[groups.length - 1]!;
    const extra = line.length + SEPARATOR.length;
    if (group.length > 0 && used + extra > max) {
      groups.push([line]);
      used = MARKER_ROOM + footerRoom + extra;
      continue;
    }
    group.push(line);
    used += extra;
  }

  const total = groups.length;

  return groups.map((group, index) => {
    const marker = total > 1 ? `(${index + 1}/${total})` : null;
    const head =
      index === 0 && heading
        ? marker
          ? `${heading} ${marker}`
          : heading
        : marker;
    const foot = index === total - 1 ? footer : null;
    return [head, ...group, foot]
      .filter((part): part is string => typeof part === 'string')
      .join(SEPARATOR);
  });
};
