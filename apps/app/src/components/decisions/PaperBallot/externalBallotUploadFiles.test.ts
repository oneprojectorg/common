import { describe, expect, it } from 'vitest';

import {
  chunk,
  getExternalBallotUploadMode,
  selectUploadableFiles,
} from './externalBallotUploadFiles';

const fileOf = (name: string, type: string, size = 1024) =>
  new File([new Uint8Array(size)], name, { type });

const photo = fileOf('ballot.jpg', 'image/jpeg');
const pdf = fileOf('scan.pdf', 'application/pdf');

describe('selectUploadableFiles', () => {
  it('keeps photos and PDFs and counts the rest', () => {
    const { accepted, rejectedCount } = selectUploadableFiles([
      photo,
      fileOf('ballot.png', 'image/png'),
      fileOf('ballot.webp', 'image/webp'),
      pdf,
      fileOf('ballot.heic', 'image/heic'),
      fileOf('notes.txt', 'text/plain'),
    ]);

    expect(accepted.map(({ contentType }) => contentType)).toEqual([
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
    ]);
    expect(rejectedCount).toBe(2);
  });

  it('refuses an empty file and one over 25 MB', () => {
    const { accepted, rejectedCount } = selectUploadableFiles([
      fileOf('empty.jpg', 'image/jpeg', 0),
      fileOf('huge.jpg', 'image/jpeg', 25 * 1024 * 1024 + 1),
    ]);

    expect(accepted).toEqual([]);
    expect(rejectedCount).toBe(2);
  });
});

describe('getExternalBallotUploadMode', () => {
  const select = (files: File[]) => selectUploadableFiles(files).accepted;

  it('reviews one photo from the camera on its own', () => {
    expect(
      getExternalBallotUploadMode({ files: select([photo]), source: 'camera' }),
    ).toBe('single');
  });

  it('lists several photos from the camera', () => {
    expect(
      getExternalBallotUploadMode({
        files: select([photo, photo]),
        source: 'camera',
      }),
    ).toBe('bulk');
  });

  it('lists a PDF, which can hold many sheets', () => {
    expect(
      getExternalBallotUploadMode({ files: select([pdf]), source: 'camera' }),
    ).toBe('bulk');
  });

  it('lists whatever comes from the library, one photo included', () => {
    expect(
      getExternalBallotUploadMode({
        files: select([photo]),
        source: 'library',
      }),
    ).toBe('bulk');
  });
});

describe('chunk', () => {
  it('splits a list into runs of the given size', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 2)).toEqual([]);
  });
});
