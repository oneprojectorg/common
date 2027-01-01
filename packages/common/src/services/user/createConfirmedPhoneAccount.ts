import { db, eq } from '@op/db/client';
import { authUsers } from '@op/db/schema';
import { logger } from '@op/logging';
import { createSBServiceClient } from '@op/supabase/server';
import {
  type AuthError,
  isAuthRetryableFetchError,
} from '@supabase/supabase-js';
import { z } from 'zod';

import { CommonError } from '../../utils/error';
import { type PhoneNumber, toGoTruePhoneFormat } from '../notification/schemas';

export type PhoneAccountCreation =
  | { status: 'created'; authUserId: string }
  | { status: 'already_confirmed'; authUserId: string }
  | { status: 'rejected'; reason: 'unknown' };

const signupStampSchema = z.object({ sms_signup_message_sid: z.string() });

export const createConfirmedPhoneAccount = async ({
  phone,
  signupMessageSid,
}: {
  phone: PhoneNumber;
  signupMessageSid: string;
}): Promise<PhoneAccountCreation> => {
  const supabase = createSBServiceClient();
  const appMetadata = { sms_signup_message_sid: signupMessageSid };

  const [existing] = await db
    .select({
      id: authUsers.id,
      phoneConfirmedAt: authUsers.phoneConfirmedAt,
      rawAppMetaData: authUsers.rawAppMetaData,
    })
    .from(authUsers)
    .where(eq(authUsers.phone, toGoTruePhoneFormat(phone)))
    .limit(1);

  if (existing?.phoneConfirmedAt) {
    const stamp = signupStampSchema.safeParse(existing.rawAppMetaData).data;
    // A retry of the text that created the account finds its own stamp and
    // reports `created` again, so the caller still runs the follow-ups.
    return stamp?.sms_signup_message_sid === signupMessageSid
      ? { status: 'created', authUserId: existing.id }
      : { status: 'already_confirmed', authUserId: existing.id };
  }

  if (existing) {
    const { data, error } = await supabase.auth.admin.updateUserById(
      existing.id,
      { phone_confirm: true, app_metadata: appMetadata },
    );
    if (error || !data.user) {
      assertGoTrueRefusal(error);
      logger.warn('GoTrue refused to confirm an existing phone account', {
        code: error?.code,
        status: error?.status,
      });
      return { status: 'rejected', reason: 'unknown' };
    }
    return { status: 'created', authUserId: data.user.id };
  }

  const { data, error } = await supabase.auth.admin.createUser({
    phone,
    phone_confirm: true,
    app_metadata: appMetadata,
  });

  if (error || !data.user) {
    assertGoTrueRefusal(error);
    logger.warn('GoTrue refused to create a confirmed phone account', {
      code: error?.code,
      status: error?.status,
    });
    return { status: 'rejected', reason: 'unknown' };
  }

  return { status: 'created', authUserId: data.user.id };
};

// GoTrue can commit the user and still fail the response; throwing lets the
// caller's retry find the stamped account instead of reporting a refusal.
const assertGoTrueRefusal = (error: AuthError | null) => {
  if (
    error &&
    (isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500)
  ) {
    throw new CommonError(
      `GoTrue failed while creating a phone account (status ${error.status})`,
    );
  }
};
