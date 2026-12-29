import dotenv from 'dotenv';

try {
  if (process.env.NODE_ENV === 'development') {
    process.stdout.write(`\x1B]2;${'API'}\x1B\x5C`);
    process.stdout.write(`\x1B];${'API'}\x07`);
  }
} catch (error) {
  console.error(error);
  // Ignore error
}

dotenv.config({
  override: true,
});

// For local development, we need to load the .env.local file from the root of the monorepo
dotenv.config({
  path: '../../.env.local',
});

// For local development with git worktrees, we need to load the .env.local file from the root *bare* repository
dotenv.config({
  path: '../../../.env.local',
});

/** @type {import('next').NextConfig} */
const config = {
  serverExternalPackages: [
    'sharp',
    'onnxruntime-node',
    // The ballot reader's WASM: MuPDF reads its .wasm from beside its own
    // module, and OpenCV is a 10 MB script; neither belongs in the bundle.
    'mupdf',
    '@techstark/opencv-js',
  ],
  turbopack: {
    resolveAlias: {
      // In e2e mode, swap external services for in-process mocks so the API
      // server never makes network calls to TipTap Cloud or PostHog.
      ...(process.env.E2E === 'true'
        ? {
            '@op/collab': '../../services/collab/__mocks__/index.ts',
            // The JWT signer needs a real key pair; e2e hands out a fixed token.
            '@op/collab/server': '../../services/collab/__mocks__/server.ts',
            '@op/analytics/client':
              '../../packages/analytics/src/client.testing.ts',
          }
        : {}),
    },
  },
};

export default config;
