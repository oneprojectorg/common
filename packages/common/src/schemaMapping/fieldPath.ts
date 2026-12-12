import { isRecord } from '../utils/isRecord';

export const readOwnField = ({
  data,
  path,
}: {
  data: unknown;
  path: string;
}): unknown => {
  let current = data;
  for (const segment of path.split('.')) {
    if (
      (!isRecord(current) && !Array.isArray(current)) ||
      !Object.hasOwn(current, segment)
    ) {
      return undefined;
    }
    current = Reflect.get(current, segment);
  }
  return current;
};
