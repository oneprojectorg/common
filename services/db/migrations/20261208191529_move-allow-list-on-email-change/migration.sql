CREATE OR REPLACE FUNCTION public.sync_user_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF new.email IS NOT DISTINCT FROM old.email THEN
    RETURN new;
  END IF;

  -- GoTrue keeps auth emails unique, so another users row with this email is
  -- stale: the earlier trigger never synced users.email.
  UPDATE public.users
  SET email = NULL
  WHERE email = new.email
    AND auth_user_id <> new.id;

  UPDATE public.users
  SET email = new.email,
      updated_at = new.updated_at
  WHERE auth_user_id = new.id;

  IF old.email IS NOT NULL AND new.email IS NOT NULL THEN
    UPDATE public."allowList" AS old_entry
    SET email = lower(new.email),
        updated_at = now()
    WHERE lower(old_entry.email) = lower(old.email)
      AND NOT EXISTS (
        SELECT 1
        FROM public."allowList" AS new_entry
        WHERE lower(new_entry.email) = lower(new.email)
          AND new_entry.organization_id IS NOT DISTINCT FROM old_entry.organization_id
      );

    DELETE FROM public."allowList"
    WHERE lower(email) = lower(old.email);
  END IF;

  RETURN new;
END;
$function$;
