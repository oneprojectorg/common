# 0008. Enrol a voter before the first vote

Date: 2026-10-23

## Status

Proposed

## Context

The SMS voting memo registers a voter in two steps before the first
vote: an address, which the system turns into a council district, and
an attestation the voter affirms with AGREE. The web ballot has no
registration step today, and `submitVote` admits any member of the
decision.

A district ballot needs the voter's district. The address itself is
personal data that no later step reads: once it resolves to a boundary
the system has what it needs.

The registration is a conversation of several texts. Each text is one
run of a stateless dispatcher, so the pending step must live in the
database, not in a workflow's memory.

## Decision

We will store one row per voter and decision in
`decision_voter_enrolments`, keyed by `(process_instance_id,
profile_id)`.

The row holds `taxonomy_term_id`, the district category the address
resolved to, and not the address. The boundary is the lookup step, not
the stored fact: the address falls inside a boundary, and the boundary
carries its term (`decision_boundaries.taxonomy_term_id`). The lookup,
and the suggestions the web shows while the voter types, go through the
shared geocoding cache. It keys entries by the query text alone, so a
cached address records that someone looked it up, not who. The
suggestions travel in a request body, not in a URL that a request log
keeps beside the user. Both lean toward the centre of the decision's
proposal map, and both keep only street-level matches: a city, ZIP or
street alone can span boundaries, so it reads as not found. A decision
with no boundaries enrols the voter with a null term, and a
non-geographic grouping is a term like any other (`taxonomy_terms`
carries a `facet` for that).

The row holds `enrolled_at`, stamped when the voter affirms the
attestation with AGREE. The affirmation is a bare timestamp, the shape
of `users.tosAcceptedOn`; the attestation words live in the phase rule.

Status is derived from nullability, not stored: no row is not started,
a null `taxonomy_term_id` awaits an address, a term with a null
`enrolled_at` awaits AGREE, and a set `enrolled_at` is enrolled. There
is no check constraint: an attestation-only decision enrols with a
null term.

Whether a decision requires enrolment is a phase rule,
`voting.enrolment: { attestation, boundary, chooseCategory }`, beside
the ballot caps (`voterBudget`, `maxVotesPerMember`). Absent means no
enrolment step. `boundary: true` requires the address to fall inside
one of the decision's boundaries. `chooseCategory: true` lets the voter
pick the term from the decision's categories instead of giving an
address; with both set the address comes first and the choice is the
fallback. A voter must hold a category before they affirm when
`boundary` is set and the decision can give them one: a boundary that
links a category, or a process category to choose. The rule is the same
on every channel. SMS offers no choice, so a decision that relies on the
choice alone must not take SMS votes; the service does not relax the
requirement for a channel that cannot meet it.
Otherwise they enrol with a null term; a choice without `boundary` is
offered, never demanded. Once enrolled, the category is fixed: a later address or
choice is refused, since the attestation covered the category held when
it was affirmed. A voter enrolled with a null term before the rule began
requiring a category is asked for one: the web fills the missing term on
the enrolled row, and a vote reopens the row so any channel enrols them
again.

The web ballot runs the same steps as SMS, through
`decision.getVoterEnrolment`, `resolveVoterAddress`,
`chooseVoterCategory` and `affirmVoterAttestation`. A voter picks a term
only from `getProcessCategories`, so the row never points outside the
decision. The web opens the row with the voter's first write rather than
a start step of its own. The step the dialog opens on derives from the
row, or from its absence, the same way status does; SMS reads the same
derivation, with the category step as its address step.

The code and the copy name the grouping a category, never a district: a
decision's own categories carry whatever noun the organisers chose, and
the voter-facing copy reads the term label ("Proposals in District 5")
rather than a word for the kind of term.

## Consequences

- `submitVote` refuses a ballot from a voter whose row has no
  `enrolled_at` when the rule is set, on the web and over SMS alike.
- `submitVote` and the enrolment writes sit on the confirmed-user tier,
  not the network allow-list: a public decision's voter claims an
  account by email or phone and is a confirmed identity, which is what
  one ballot per person needs. The service still asserts the vote
  permission, which the decision's Public role grants. The enrolment
  services assert only that the caller can read the decision, the bar
  the SMS channel already applies, so a reader without the vote
  permission can enrol and is refused at the ballot.
- Deleting a decision deletes its enrolments. Deleting the category
  term keeps the enrolment and clears its district.
- The address passes through the webhook and the Inngest event payload
  and is never written to a table. Inngest keeps event payloads for its
  retention period.
- The row does not say which attestation words were affirmed. A
  verifications table, or a shared acceptances table that also absorbs
  `users.tosAcceptedOn`, can add that later; both are deferred.
- Rejected: a `status` enum and an `attestation_hash` with its check.
  The enum repeats what nullability already says, and the hash is a
  verification record this table does not need yet.
- Rejected: an address column. Nothing reads it after the district is
  known, and a stored address is a record to protect.
- Rejected: enrolment on `decisions_vote_submissions`. A voter is
  enrolled before any submission exists, and the nine readers of that
  table would each need a filter.
- Rejected: enrolment on `profile_users`. The attestation and the
  district belong to one decision, not to the voter's membership of its
  profile.
