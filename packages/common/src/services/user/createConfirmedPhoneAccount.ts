import { db, eq } from '@op/db/client';
import { authUsers } from '@op/db/schema';
import { logger } from '@op/logging';
import { createSBServiceClient } from '@op/supabase/server';
import { z } from 'zod';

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

  // A retry of the text that created the account finds its own stamp and
  // reports `created` again, so the caller still runs the follow-ups.
  if (
    existing?.phoneConfirmedAt &&
    signupStampSchema.safeParse(existing.rawAppMetaData).data
      ?.sms_signup_message_sid !== signupMessageSid
  ) {
    return { status: 'already_confirmed', authUserId: existing.id };
  }

  if (existing) {
    const { data, error } = await supabase.auth.admin.updateUserById(
      existing.id,
      { phone_confirm: true, app_metadata: appMetadata },
    );
    if (error || !data.user) {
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
    logger.warn('GoTrue refused to create a confirmed phone account', {
      code: error?.code,
      status: error?.status,
    });
    return { status: 'rejected', reason: 'unknown' };
  }

  return { status: 'created', authUserId: data.user.id };
};
