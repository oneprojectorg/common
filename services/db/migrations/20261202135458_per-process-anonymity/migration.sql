ALTER TABLE "decision_process_instances" ADD COLUMN "next_participant_number" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "profile_users" ADD COLUMN "is_anonymous" boolean DEFAULT false NOT NULL;--> statement-breakpoint

-- Backfill: an account that is still anonymous at the auth level chose
-- anonymity under the old global model. Carry that choice into each process
-- it submitted a proposal to, as a role-free membership row on the process
-- instance's profile. The row's name holds the account's current
-- "Participant N" pseudonym; email stays NULL so member listings cannot
-- resolve the row to the account.
INSERT INTO public.profile_users
  (auth_user_id, profile_id, name, is_anonymous, created_at, updated_at)
SELECT DISTINCT u.auth_user_id, pi.profile_id, pr.name, true, now(), now()
FROM public.decision_proposals p
JOIN public.decision_process_instances pi ON pi.id = p.process_instance_id
JOIN public.profiles pr ON pr.id = p.submitted_by_profile_id
JOIN public.users u ON u.profile_id = pr.id
JOIN auth.users au ON au.id = u.auth_user_id
WHERE au.is_anonymous
  AND pi.profile_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.profile_users pu
    WHERE pu.auth_user_id = u.auth_user_id
      AND pu.profile_id = pi.profile_id
  );--> statement-breakpoint

-- The same choice for an author who already held a membership row on the
-- process profile: mark the row anonymous and hide its email snapshot.
UPDATE public.profile_users pu
SET is_anonymous = true, name = pr.name, email = NULL
FROM public.decision_proposals p
JOIN public.decision_process_instances pi ON pi.id = p.process_instance_id
JOIN public.profiles pr ON pr.id = p.submitted_by_profile_id
JOIN public.users u ON u.profile_id = pr.id
JOIN auth.users au ON au.id = u.auth_user_id
WHERE au.is_anonymous
  AND pi.profile_id IS NOT NULL
  AND pu.auth_user_id = u.auth_user_id
  AND pu.profile_id = pi.profile_id
  AND NOT pu.is_anonymous;--> statement-breakpoint

-- Seed each instance's counter above its backfilled pseudonym numbers, so a
-- newly minted "Participant N" never collides with a carried-over one.
UPDATE public.decision_process_instances pi
SET next_participant_number = sub.max_n + 1
FROM (
  SELECT pu.profile_id,
         MAX((regexp_match(pu.name, '^Participant (\d+)$'))[1]::int) AS max_n
  FROM public.profile_users pu
  WHERE pu.is_anonymous AND pu.name ~ '^Participant \d+$'
  GROUP BY pu.profile_id
) sub
WHERE pi.profile_id = sub.profile_id;
