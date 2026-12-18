import { RateLimitError, UnauthorizedError, ValidationError } from '@op/common';

import rateLimited from '../lib/rateLimited';
import type { MiddlewareBuilderBase } from '../types';

const withRateLimited = (opts = { windowSize: 10, maxRequests: 10 }) => {
  const withRateLimitedInner: MiddlewareBuilderBase = async ({ ctx, next }) => {
    // Trusted server-side calls and E2E (bursty test traffic) bypass rate limits.
    if (
      ctx.isServerSideCall ||
      process.env.E2E ||
      process.env.TEMP_DISABLE_RATE_LIMITING
    ) {
      return next({ ctx });
    }

    if (!ctx.ip) {
      throw new UnauthorizedError(
        `Unable to detect IP address. If you're using a VPN, disable it and try again.`,
      );
    }

    if (!ctx.reqUrl) {
      throw new ValidationError('Bad request. Please try again.');
    }

    const isRateLimited = rateLimited(
      ctx.ip,
      ctx.reqUrl,
      opts.windowSize,
      opts.maxRequests,
    );

    if (isRateLimited.status) {
      throw new RateLimitError(undefined, {
        retryAfterSeconds: Math.max(
          1,
          Math.ceil(isRateLimited.timeToRefresh / 1000),
        ),
      });
    }

    return next({
      ctx,
    });
  };

  return withRateLimitedInner;
};

export default withRateLimited;
