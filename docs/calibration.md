# Offline human reviewer calibration

Use this workflow for subjective review of **synthetic** quality-engineering proposals. It is
separate from the deterministic static checks and scripted fault-detection benchmark.
The versioned rubric has five independent dimensions: ownership, justified composition,
independent oracles, lifecycle isolation, and coding style. This workflow has no network access,
providers, automatic ratings, or permission to run candidate code.

## Prepare and blind

1. The study coordinator chooses the sampling plan and freezes the rubric version before review.
   Store the mapping from sample to experiment arm, provider, expected findings, and outcomes
   separately. The artifact format below must not contain that mapping.
2. Manually inspect each excerpt before preparing it. Remove names, paths, tokens, private code,
   provider or model names, expected answer statements, outcome tags, and hints in comments,
   filenames or naming conventions. Use only synthetic code. Keep balanced samples across
   categories, including correct samples and ambiguous/inapplicable dimensions.
3. Create a private JSON input with this shape. The ordered requirements and candidate fields
   are arrays of display lines; number each section from one when reviewing. The bounded
   parser rejects extra fields and common credential, identity and evaluation-label markers.
   It cannot prove absence of PII, confidential code, or indirect clues; human review is required.

```json
{
  "schemaVersion": 1,
  "approvedSynthetic": true,
  "content": {
    "requirements": ["An invalid catalog price must leave the stored price unchanged."],
    "candidate": ["const prior = await client.getPrice(productId);"]
  }
}
```

Work in a private directory outside the repository. Use one coordinator session per excerpt.
The coordinator gives each independent reviewer only their assignment packet and does not
share the other assignment, coordinator session, reviews or answer keys. The command merely
writes JSON to standard output; it never shares a file.

```sh
umask 077
node --import tsx scripts/calibration.ts prepare /private/input.json > /private/session.json
node --import tsx scripts/calibration.ts packet /private/session.json 1 > /private/packet-a.json
node --import tsx scripts/calibration.ts packet /private/session.json 2 > /private/packet-b.json
```

## Collect independent reviews

Use two distinct people who do not see each other's answers or the study labels. Confirm
identity and independence out of band; random assignments and content hashes are integrity
bindings, not authentication or a guarantee of independently collected ratings.
Each submits a JSON object with `schemaVersion: 1`, the exact `packetSha256` and opaque
`reviewerId` from their packet, and `decisions` containing exactly one entry per dimension.
An entry has:

- `dimension`: `ownership`, `composition`, `oracle`, `lifecycle`, or `style`.
- `decision`: `rated`, `not-applicable`, or `abstain`.
- `score`: only for `rated`, an integer 0, 1, or 2 using that dimension's anchors.
  Not applicable means the dimension does not pertain to the sample; abstain means the
  reviewer cannot judge from the evidence or has a conflict. Neither is scored zero.
- `evidence`: one to three citations such as
  `{"section":"candidate","firstLine":1,"lastLine":1}`. Each cites one to ten valid lines,
  including a nonblank line; use `requirements` or `candidate`.
- `rationale`: 12–240 characters describing the evidence. For abstention or N/A, cite the
  part of the packet that shows the scope or gap. Do not include identities, raw excerpts
  from another source, scores from another reviewer, or experiment labels.

Do not create placeholder reviews for nonrespondents. Collect both before reporting the pair;
track missing submissions separately in the coordinator's private enrollment ledger.

## Resolve and report

Assemble a private record `{"session": {...}, "reviews": [{...}, {...}]}` from the saved
session and actual submissions. For a disagreement or abstention, a third independent
reviewer can arbitrate, without seeing arm/provider/expected-outcome labels.

```sh
node --import tsx scripts/calibration.ts adjudicate /private/record.json > /private/adjudication-packet.json
```

The adjudicator returns `schemaVersion: 1`, the exact `packetSha256`, `adjudicatorId`, and
ordered `reviewSha256s` from their packet, and a `decisions` array using the same citation and
rationale structure. Only `rated` or `not-applicable` can resolve a dimension. Adjudication
cannot override original numeric agreement or consensus N/A. Leave unresolved dimensions
without a ruling. Store the ruling in the record as the optional `adjudication` property.

Assemble a JSON batch `{"schemaVersion":1,"records":[...]}` of at most 32 completed pairs:

```sh
node --import tsx scripts/calibration.ts report /private/batch.json > /private/report.json
```

The output hashes canonical validated rubric, packet, each review in assignment order and
any adjudication; plain evidence and rationales stay out of the report. Exact numeric agreement
uses only pairs with **two numeric ratings** and is reported as numerator and denominator.
A zero denominator means unmeasured, not 0% or 100%. The report also retains all assigned
pair/reviewer-decision counts, applicability disagreements, N/A votes, abstentions, and
resolved/unresolved counts for each dimension. Adjudication changes the final decision only,
never the observed agreement statistics. Duplicate packet IDs or identical content in a batch
are rejected. An exact-byte file digest is a separate concept from these canonical bindings.

Assess reliability on an independently reviewed sample before interpreting scores.
Review recurring disagreement patterns; if rubric anchors change, increment the rubric version
and rerate a fresh blinded sample. Do not pool incompatible rubric versions or treat simple
percentage agreement on small numbers as strong reliability evidence. A sample selected from
the public fixture benchmark is neither blind to prior exposure nor an independent holdout.
The test suite uses synthetic votes solely to exercise the mechanism; **no actual human
rating or calibration result is asserted**. Keep review packets, raw ratings and mappings private.
