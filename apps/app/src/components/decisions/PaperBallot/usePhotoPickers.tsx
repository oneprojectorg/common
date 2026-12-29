'use client';

import { useRef } from 'react';

import {
  type ExternalBallotUploadSource,
  LIBRARY_ACCEPT,
} from './externalBallotUploadFiles';

/**
 * The hidden file inputs behind "Take a photo" and "Choose photos". Render
 * `inputs` inside the dialog whose buttons open them: a modal dialog makes the
 * page behind it inert.
 */
export const usePhotoPickers = (
  onPick: (files: File[], source: ExternalBallotUploadSource) => void,
) => {
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);

  const pickFrom =
    (source: ExternalBallotUploadSource) =>
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []);
      // Cleared, so picking the same file again still fires a change.
      event.target.value = '';

      if (files.length > 0) {
        onPick(files, source);
      }
    };

  return {
    openCamera: () => cameraRef.current?.click(),
    openLibrary: () => libraryRef.current?.click(),
    inputs: (
      <>
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          tabIndex={-1}
          onChange={pickFrom('camera')}
        />
        <input
          ref={libraryRef}
          type="file"
          accept={LIBRARY_ACCEPT}
          multiple
          hidden
          tabIndex={-1}
          onChange={pickFrom('library')}
        />
      </>
    ),
  };
};
