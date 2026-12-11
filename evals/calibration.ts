import { createHash, randomUUID } from 'node:crypto';

import { z } from 'zod';

const dimensions = ['ownership', 'composition', 'oracle', 'lifecycle', 'style'] as const;
const dimension = z.enum(dimensions);
type Dimension = z.infer<typeof dimension>;

const calibrationRubric = {
  schemaVersion: 1,
  version: '1.0.0',
  dimensions: {
    ownership: [
      'Business, data or lifecycle responsibilities are misplaced or concealed.',
      'Most responsibilities are clear, but at least one important responsibility is ambiguous.',
      'Responsibilities are explicit in the test, fixtures and domain boundaries.',
    ],
    composition: [
      'The approach adds unjustified inheritance, mutable singletons or generic wrappers.',
      'Composition fits most needs, but an abstraction is not clearly justified.',
      'Uses direct code or narrow, justified composition; avoids speculative generalization.',
    ],
    oracle: [
      'Expected results come from the system output, or a material assertion can silently pass.',
      'The oracle is independent but misses a material state or outcome.',
      'Checks an independently justified outcome and the important negative or persisted state.',
    ],
    lifecycle: [
      'Shared mutable state, unbounded waits or unsafe teardown compromise isolation.',
      'Most ownership and cleanup are sound, with a gap under repeat or failure.',
      'Data ownership, bounded waits, and cleanup are explicit across failure and parallel use.',
    ],
    style: [
      'A material rule is broken or bypassed, such as missing awaits or focused tests.',
      'Readable and mostly consistent, but naming, typing or conventions need revision.',
      'Clear business names, safe types and async behavior; exceptions are narrow and justified.',
    ],
  },
} as const;

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

const rubricSha256 = digest(calibrationRubric);
const sha = z.string().regex(/^[a-f0-9]{64}$/u);
const uuid = z.uuidv4();
const version = z.literal(1);
const maxLines = 120;
const credential =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-(?:proj-)?)[\w-]{12,}|\bBearer\s+[\w./+_-]{10,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}/iu;
const cue =
  /(?:^|[\s;/*"'])(?:provider(?:[ _-]?(?:id|name))?|model(?:[ _-]?(?:id|name))?|(?:experiment[ _-]?)?arm|(?:evaluation[ _-]?)?outcome|answer[ _-]?key|expected[ _-]?findings|reviewer[ _-]?name)["']?\s*[:=]/iu;
const forbiddenUnicode = /[\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/u;

function safeLine(value: string): boolean {
  return (
    ![...value].some((character) => character.charCodeAt(0) < 32) &&
    !forbiddenUnicode.test(value) &&
    !credential.test(value) &&
    !cue.test(value)
  );
}

const line = z.string().max(240).refine(safeLine);
const explanation = z.string().trim().min(12).max(240).refine(safeLine);
const excerpt = z
  .array(line)
  .min(1)
  .max(maxLines)
  .refine((lines) => lines.some((value) => value.trim().length > 0));
const content = z.strictObject({ requirements: excerpt, candidate: excerpt });
const intake = z.strictObject({
  schemaVersion: version,
  approvedSynthetic: z.literal(true),
  content,
});
const packet = z.strictObject({
  schemaVersion: version,
  packetId: uuid,
  rubricVersion: z.literal(calibrationRubric.version),
  rubricSha256: z.literal(rubricSha256),
  content,
});
const session = z.strictObject({
  schemaVersion: version,
  packet,
  packetSha256: sha,
  reviewers: z.tuple([uuid, uuid]),
  adjudicator: uuid,
});
type Session = z.infer<typeof session>;

const evidence = z.strictObject({
  section: z.enum(['requirements', 'candidate']),
  firstLine: z.number().int().min(1).max(maxLines),
  lastLine: z.number().int().min(1).max(maxLines),
});
const evidenceFields = {
  dimension,
  evidence: z.array(evidence).min(1).max(3),
  rationale: explanation,
};
const applicable = z.strictObject({
  ...evidenceFields,
  decision: z.literal('rated'),
  score: z.union([z.literal(0), z.literal(1), z.literal(2)]),
});
const notApplicable = z.strictObject({ ...evidenceFields, decision: z.literal('not-applicable') });
const abstained = z.strictObject({ ...evidenceFields, decision: z.literal('abstain') });
const vote = z.discriminatedUnion('decision', [applicable, notApplicable, abstained]);
type Vote = z.infer<typeof vote>;
const review = z.strictObject({
  schemaVersion: version,
  packetSha256: sha,
  reviewerId: uuid,
  decisions: z.array(vote).length(dimensions.length),
});
type Review = z.infer<typeof review>;
const adjudication = z.strictObject({
  schemaVersion: version,
  packetSha256: sha,
  reviewSha256s: z.tuple([sha, sha]),
  adjudicatorId: uuid,
  decisions: z
    .array(z.discriminatedUnion('decision', [applicable, notApplicable]))
    .min(1)
    .max(dimensions.length),
});
const record = z.strictObject({
  session,
  reviews: z.tuple([review, review]),
  adjudication: adjudication.optional(),
});
const batch = z.strictObject({ schemaVersion: version, records: z.array(record).min(1).max(32) });

function validateSession(value: unknown): Session {
  const parsed = session.parse(value);
  if (
    parsed.packetSha256 !== digest(parsed.packet) ||
    new Set([...parsed.reviewers, parsed.adjudicator]).size !== 3
  ) {
    throw new Error('calibration-session-binding');
  }
  return parsed;
}

export function prepareCalibration(value: unknown): Session {
  const parsed = intake.parse(value);
  const blinded = packet.parse({
    schemaVersion: 1,
    packetId: randomUUID(),
    rubricVersion: calibrationRubric.version,
    rubricSha256,
    content: parsed.content,
  });
  return {
    schemaVersion: 1,
    packet: blinded,
    packetSha256: digest(blinded),
    reviewers: [randomUUID(), randomUUID()],
    adjudicator: randomUUID(),
  };
}

export function reviewerPacket(
  value: unknown,
  reviewer: 1 | 2,
): {
  packet: Session['packet'];
  packetSha256: string;
  reviewerId: string;
  rubric: typeof calibrationRubric;
} {
  const parsed = validateSession(value);
  const reviewerId = reviewer === 1 ? parsed.reviewers[0] : parsed.reviewers[1];
  return {
    packet: parsed.packet,
    packetSha256: parsed.packetSha256,
    reviewerId,
    rubric: structuredClone(calibrationRubric),
  };
}

function verifyVotes(votes: readonly Vote[], blinded: Session['packet']): Map<Dimension, Vote> {
  const byDimension = new Map<Dimension, Vote>();
  for (const entry of votes) {
    if (byDimension.has(entry.dimension)) throw new Error('calibration-duplicate-dimension');
    for (const citation of entry.evidence) {
      const source = blinded.content[citation.section];
      if (
        citation.lastLine < citation.firstLine ||
        citation.lastLine - citation.firstLine > 9 ||
        citation.lastLine > source.length ||
        !source.slice(citation.firstLine - 1, citation.lastLine).some((item) => item.trim())
      )
        throw new Error('calibration-evidence-bounds');
    }
    byDimension.set(entry.dimension, entry);
  }
  return byDimension;
}

function canonicalReview(value: Review): Review {
  return {
    ...value,
    decisions: [...value.decisions].sort(
      (a, b) => dimensions.indexOf(a.dimension) - dimensions.indexOf(b.dimension),
    ),
  };
}

/** Coordinator only: gives the adjudicator an immutable, still-blinded record of both reviews. */
export function adjudicationPacket(value: unknown): {
  packet: Session['packet'];
  packetSha256: string;
  rubric: typeof calibrationRubric;
  adjudicatorId: string;
  reviewSha256s: [string, string];
  reviews: [Review, Review];
} {
  const parsed = record.parse(value);
  const privateSession = validateSession(parsed.session);
  const [a, b] = parsed.reviews;
  if (a.reviewerId === b.reviewerId) throw new Error('calibration-reviewers-not-distinct');
  for (const entry of [a, b]) {
    if (
      entry.packetSha256 !== privateSession.packetSha256 ||
      !privateSession.reviewers.includes(entry.reviewerId)
    )
      throw new Error('calibration-review-binding');
    verifyVotes(entry.decisions, privateSession.packet);
  }
  const reviews: [Review, Review] =
    a.reviewerId === privateSession.reviewers[0]
      ? [canonicalReview(a), canonicalReview(b)]
      : [canonicalReview(b), canonicalReview(a)];
  return {
    packet: privateSession.packet,
    packetSha256: privateSession.packetSha256,
    rubric: structuredClone(calibrationRubric),
    adjudicatorId: privateSession.adjudicator,
    reviewSha256s: [digest(reviews[0]), digest(reviews[1])],
    reviews,
  };
}

type Resolution = 'numeric-agreement' | 'not-applicable-agreement' | 'adjudicated' | 'unresolved';
type Row = {
  dimension: Dimension;
  numericRatings: number;
  notApplicable: number;
  abstentions: number;
  numericPair: boolean;
  exactNumericAgreement: boolean;
  numericDisagreement: boolean;
  applicabilityDisagreement: boolean;
  consensusNotApplicable: boolean;
  resolution: Resolution;
  finalScore?: number;
  finalNotApplicable?: true;
};
type Report = {
  schemaVersion: 1;
  rubricVersion: typeof calibrationRubric.version;
  rubricSha256: string;
  packetCount: number;
  packets: {
    packetId: string;
    packetSha256: string;
    reviewSha256s: [string, string];
    adjudicationSha256?: string;
    rows: Row[];
  }[];
  dimensions: {
    dimension: Dimension;
    assignedPairs: number;
    assignedReviewerDecisions: number;
    numericRatings: number;
    notApplicable: number;
    abstentions: number;
    exactNumericAgreement: { numerator: number; denominator: number };
    numericDisagreements: number;
    applicabilityDisagreements: number;
    consensusNotApplicable: number;
    adjudicated: number;
    unresolved: number;
  }[];
};

function compareVotes(a: Vote, b: Vote, correction: Vote | undefined): Row {
  const numericPair = a.decision === 'rated' && b.decision === 'rated';
  const exact = numericPair && a.score === b.score;
  const consensusNotApplicable = a.decision === 'not-applicable' && b.decision === 'not-applicable';
  if ((exact || consensusNotApplicable) && correction)
    throw new Error('calibration-adjudication-overrides-consensus');
  return {
    dimension: a.dimension,
    numericRatings: Number(a.decision === 'rated') + Number(b.decision === 'rated'),
    notApplicable:
      Number(a.decision === 'not-applicable') + Number(b.decision === 'not-applicable'),
    abstentions: Number(a.decision === 'abstain') + Number(b.decision === 'abstain'),
    numericPair,
    exactNumericAgreement: exact,
    numericDisagreement: numericPair && !exact,
    applicabilityDisagreement:
      (a.decision === 'rated' && b.decision === 'not-applicable') ||
      (b.decision === 'rated' && a.decision === 'not-applicable'),
    consensusNotApplicable,
    ...(exact
      ? { resolution: 'numeric-agreement', finalScore: a.score }
      : consensusNotApplicable
        ? { resolution: 'not-applicable-agreement', finalNotApplicable: true }
        : correction?.decision === 'rated'
          ? { resolution: 'adjudicated', finalScore: correction.score }
          : correction?.decision === 'not-applicable'
            ? { resolution: 'adjudicated', finalNotApplicable: true }
            : { resolution: 'unresolved' }),
  };
}

export function calibrate(value: unknown): Report {
  const { records } = batch.parse(value);
  const packetIds = new Set<string>();
  const contentDigests = new Set<string>();
  const packets = records.map((entry) => {
    const bound = adjudicationPacket(entry);
    if (packetIds.has(bound.packet.packetId)) throw new Error('calibration-duplicate-packet');
    const contentSha256 = digest(bound.packet.content);
    if (contentDigests.has(contentSha256)) throw new Error('calibration-duplicate-content');
    packetIds.add(bound.packet.packetId);
    contentDigests.add(contentSha256);
    const [a, b] = bound.reviews.map((reviewer) => verifyVotes(reviewer.decisions, bound.packet));
    const reconciliation = entry.adjudication;
    if (
      reconciliation &&
      (reconciliation.packetSha256 !== bound.packetSha256 ||
        reconciliation.adjudicatorId !== bound.adjudicatorId ||
        reconciliation.reviewSha256s[0] !== bound.reviewSha256s[0] ||
        reconciliation.reviewSha256s[1] !== bound.reviewSha256s[1])
    )
      throw new Error('calibration-adjudication-binding');
    const corrections = reconciliation
      ? verifyVotes(reconciliation.decisions, bound.packet)
      : undefined;
    const rows = dimensions.map((key) => {
      const first = a?.get(key);
      const second = b?.get(key);
      if (!first || !second) throw new Error('calibration-missing-dimension');
      return compareVotes(first, second, corrections?.get(key));
    });
    return {
      packetId: bound.packet.packetId,
      packetSha256: bound.packetSha256,
      reviewSha256s: bound.reviewSha256s,
      ...(reconciliation
        ? {
            adjudicationSha256: digest({
              ...reconciliation,
              decisions: [...reconciliation.decisions].sort(
                (left, right) =>
                  dimensions.indexOf(left.dimension) - dimensions.indexOf(right.dimension),
              ),
            }),
          }
        : {}),
      rows,
    };
  });
  return {
    schemaVersion: 1,
    rubricVersion: calibrationRubric.version,
    rubricSha256,
    packetCount: packets.length,
    packets,
    dimensions: dimensions.map((key, index) => {
      const rows = packets.flatMap((entry) => entry.rows.slice(index, index + 1));
      const count = (predicate: (row: Row) => boolean): number => rows.filter(predicate).length;
      const sum = (valueOf: (row: Row) => number): number =>
        rows.reduce((total, row) => total + valueOf(row), 0);
      return {
        dimension: key,
        assignedPairs: packets.length,
        assignedReviewerDecisions: packets.length * 2,
        numericRatings: sum((row) => row.numericRatings),
        notApplicable: sum((row) => row.notApplicable),
        abstentions: sum((row) => row.abstentions),
        exactNumericAgreement: {
          numerator: count((row) => row.exactNumericAgreement),
          denominator: count((row) => row.numericPair),
        },
        numericDisagreements: count((row) => row.numericDisagreement),
        applicabilityDisagreements: count((row) => row.applicabilityDisagreement),
        consensusNotApplicable: count((row) => row.consensusNotApplicable),
        adjudicated: count((row) => row.resolution === 'adjudicated'),
        unresolved: count((row) => row.resolution === 'unresolved'),
      };
    }),
  };
}
