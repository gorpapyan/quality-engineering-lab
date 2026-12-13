import { readFileSync, writeFileSync } from 'node:fs';
import ts from 'typescript';

const directory = new URL('../docs/archify/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, directory), 'utf8'));
const xml = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const text = (x, y, value, size = 15, color = '#24364b', anchor = 'start', weight = 400) =>
  `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${xml(value)}</text>`;
const rect = (x, y, width, height, fill, stroke = 'none', radius = 12) =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}" stroke="${stroke}"/>`;
const arrow = (points, color = '#65788f', dashed = false) =>
  `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="2" ${dashed ? 'stroke-dasharray="6 5"' : ''} marker-end="url(#${color === '#087c71' ? 'green' : 'arrow'})"/>`;
function frame(data, width, height, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="title description" font-family="system-ui,Arial,sans-serif">
<title id="title">${xml(data.meta.title)}</title>
<desc id="description">${xml(data.meta.subtitle)}. Independently rendered static preview of the authored diagram data.</desc>
<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="#65788f"/></marker><marker id="green" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="#087c71"/></marker></defs>
${rect(0, 0, width, height, '#f6f8fc', 'none', 0)}
${text(36, 34, 'QUALITY ENGINEERING LAB  /  v0.2.0', 13, '#087c71', 'start', 700)}
${text(36, 66, data.meta.title.replace('Quality Engineering Lab | ', ''), 27, '#12263b', 'start', 700)}
${text(36, 89, data.meta.subtitle, 14, '#52647b')}
${body.join('\n')}
${text(36, height - 20, 'Static preview · Authored diagram data · Archify renderer not used · Illustrative, not measured performance', 12, '#52647b')}
</svg>\n`;
}
function card(node, x, y, width = 250, height = 64) {
  const accent =
    node.type === 'security' ? '#087c71' : node.type === 'database' ? '#8d63bd' : '#3866aa';
  return [
    rect(x, y, width, height, '#fff', '#ccd7e5'),
    rect(x, y + 8, 4, height - 16, accent, 'none', 2),
    text(x + 14, y + 26, node.label, 16, '#12263b', 'start', 650),
    text(x + 14, y + 47, node.sublabel, 12, '#52647b'),
  ].join('\n');
}
function architecture(data) {
  const pos = {
    specs: [36, 267],
    fixtures: [330, 267],
    browser: [650, 125],
    transport: [650, 225],
    wire: [650, 325],
    sql: [650, 425],
    agent: [1020, 125],
    sut: [1020, 275],
    db: [1020, 425],
    risk: [36, 575],
    ci: [330, 575],
  };
  // Explicit orthogonal routes keep independent paths distinct at portfolio-reading size.
  const routes = {
    'spec-fixture': ['286,299 330,299', 308, 290],
    'fixture-browser': ['580,280 604,280 604,157 650,157', 612, 148],
    'fixture-transport': ['580,292 618,292 618,257 650,257', 612, 248],
    'fixture-wire': ['580,306 618,306 618,357 650,357', 609, 348],
    'fixture-sql': ['580,318 604,318 604,457 650,457', 612, 448],
    'browser-sut': ['900,157 935,157 935,287 1020,287', 962, 278],
    'transport-sut': ['900,257 970,257 970,307 1020,307', 987, 298],
    'wire-sut': ['900,357 972,357 972,327 1020,327', 992, 353],
    'sut-db': ['1145,339 1145,425', 1196, 385],
    'sql-db': ['900,457 1020,457', 960, 448],
    'spec-risk': ['161,331 161,575', 205, 451],
    'risk-ci': ['286,607 330,607', 308, 598],
    'agent-sut': ['1145,189 1145,275', 1184, 235],
  };
  if (
    Object.keys(pos).length !== data.components.length ||
    Object.keys(routes).length !== data.connections.length
  ) {
    throw new Error('Architecture layout must be reviewed for changed diagram topology');
  }
  const body = [];
  body.push(text(36, 111, 'TEST DESIGN & COMPOSITION', 12, '#52647b', 'start', 700));
  body.push(text(650, 111, 'EXECUTION & INDEPENDENT OBSERVATION', 12, '#52647b', 'start', 700));
  body.push(text(180, 552, 'EVIDENCE RECONCILIATION', 12, '#52647b', 'start', 700));
  for (const edge of data.connections) {
    const [points, x, y] = routes[edge.id];
    const vertices = points.split(' ').map((point) => point.split(',').map(Number));
    const touches = ([px, py], [nx, ny]) =>
      px >= nx &&
      px <= nx + 250 &&
      py >= ny &&
      py <= ny + 64 &&
      (px === nx || px === nx + 250 || py === ny || py === ny + 64);
    if (!touches(vertices[0], pos[edge.from]) || !touches(vertices.at(-1), pos[edge.to])) {
      throw new Error('Architecture route does not match its declared endpoints: ' + edge.id);
    }
    body.push(
      arrow(points, edge.variant === 'emphasis' ? '#087c71' : '#65788f', edge.variant === 'dashed'),
    );
    body.push(text(x, y, edge.label, 11, '#52647b', 'middle'));
  }
  for (const node of data.components) body.push(card(node, ...pos[node.id]));
  body.push(rect(650, 558, 620, 93, '#e5f4f0'));
  body.push(text(666, 583, 'Why the architecture matters', 16, '#087c71', 'start', 700));
  body.push(
    text(666, 606, 'SQL verifies persisted state independently from the application response.', 14),
  );
  body.push(
    text(
      666,
      629,
      '20 risks · 8 controlled defects · Offline evaluation is not live model accuracy.',
      13,
    ),
  );
  return frame(data, 1310, 700, body);
}
function sequence(data) {
  const body = [];
  if (data.participants.length !== 4 || data.messages.length !== 12)
    throw new Error('Sequence layout must be reviewed for changed topology');
  const centers = new Map(data.participants.map((node, index) => [node.id, 165 + index * 315]));
  const top = 175;
  const row = 47;
  for (const node of data.participants) {
    const x = centers.get(node.id);
    body.push(card(node, x - 125, 110));
    body.push(
      `<line x1="${x}" y1="${top}" x2="${x}" y2="765" stroke="#bcc9da" stroke-width="1.5" stroke-dasharray="5 5"/>`,
    );
  }
  for (const [index, message] of data.messages.entries()) {
    const from = centers.get(message.from);
    const to = centers.get(message.to);
    const y = 212 + index * row;
    const color = message.variant === 'emphasis' ? '#087c71' : '#65788f';
    const direction = Math.sign(to - from);
    body.push(
      arrow(
        `${from + direction * 5},${y} ${to - direction * 5},${y}`,
        color,
        message.variant === 'return',
      ),
    );
    body.push(text((from + to) / 2, y - 10, message.label, 13, color, 'middle', 600));
  }
  body.push(rect(36, 795, 590, 80, '#e5f4f0'));
  body.push(text(54, 822, 'PASS · One persisted order', 17, '#087c71', 'start', 700));
  body.push(text(54, 849, 'Same response IDs + independent SQL count = 1.', 14));
  body.push(rect(654, 795, 590, 80, '#fcebed'));
  body.push(text(672, 822, 'DETECTED · False-green defect', 17, '#a43345', 'start', 700));
  body.push(text(672, 849, 'Same response IDs but SQL count = 3. The test fails.', 14));
  return frame(data, 1280, 925, body);
}

function layers() {
  const body = [];
  const panel = (x, y, width, height, title, path, details, accent = '#3866aa') => {
    body.push(rect(x, y, width, height, '#fff', '#ccd7e5'));
    body.push(rect(x, y + 10, 4, height - 20, accent, 'none', 2));
    body.push(text(x + 18, y + 29, title, 18, '#12263b', 'start', 700));
    body.push(text(x + 18, y + 50, path, 12, '#52647b', 'start', 600));
    for (const [i, line] of details.entries()) body.push(text(x + 18, y + 78 + i * 19, line, 13));
  };
  const heading = (y, label) => body.push(text(36, y, label, 12, '#52647b', 'start', 700));
  heading(123, '01  ·  SCENARIOS & INDEPENDENT EXPECTATIONS');
  panel(36, 136, 395, 120, 'UI & journeys', 'tests/ui · tests/journeys', [
    'Business behavior, web-first assertions',
    'Role isolation and recovery',
  ]);
  panel(447, 136, 395, 120, 'API & wire contracts', 'tests/api · tests/contracts', [
    'Status, schema, business outcomes',
    'Reviewed contract oracle',
  ]);
  panel(858, 136, 395, 120, 'Framework & agent checks', 'tests/framework · tests/agents', [
    'Governance, reliability and offline protocol',
    'Self-tests and controlled negatives',
  ]);
  body.push(arrow('644,256 644,277'));
  heading(288, '02  ·  PLAYWRIGHT COMPOSITION ROOT');
  panel(
    36,
    301,
    1217,
    112,
    'Test-scoped dependency injection',
    'src/fixtures/test.fixture.ts',
    [
      'Own or inject role pages, typed clients, workflows, tenant data, raw HTTP and DB verifier.',
      'Resource setup and teardown are scoped; business assertions remain in the specs.',
    ],
    '#087c71',
  );
  body.push(arrow('644,413 644,434'));
  heading(445, '03  ·  REUSABLE BUSINESS CAPABILITIES');
  panel(36, 458, 395, 120, 'Workflows', 'src/workflows', [
    'Checkout and payment delivery',
    'Compose actions; no business assertions',
  ]);
  panel(447, 458, 395, 120, 'Data factories', 'src/data', [
    'Owned tenant/product setup and cleanup',
    'Parallel-safe data lifecycle',
  ]);
  panel(
    858,
    458,
    395,
    120,
    'Independent adapters',
    'src/adapters',
    ['Read-only SQL verification', 'Separate opt-in staging health adapter'],
    '#087c71',
  );
  body.push(arrow('644,578 644,599'));
  heading(610, '04  ·  DOMAIN OWNERSHIP');
  panel(36, 623, 602, 123, 'Page & component objects', 'src/domains/catalog · src/domains/orders', [
    'Semantic locators from named selector contracts',
    'Catalog price editor and buyer interaction',
  ]);
  panel(
    650,
    623,
    603,
    123,
    'Typed domain clients & contracts',
    'src/domains/{catalog,orders,payments,tenants}',
    [
      'Endpoint declarations, bounded requests, Zod schemas',
      'No cross-domain imports; workflows compose domains',
    ],
  );
  body.push(arrow('644,746 644,767'));
  heading(778, '05  ·  FOUNDATIONAL UTILITIES');
  panel(36, 791, 602, 118, 'Core', 'src/core', [
    'Transport, endpoint, config, context, polling',
    'Resource lifecycle and run identity',
  ]);
  panel(
    650,
    791,
    603,
    118,
    'Shared UI selectors',
    'src/ui',
    ['Reusable selector constants; no browser state', 'UI-only ownership'],
    '#087c71',
  );
  body.push(rect(36, 935, 1217, 95, '#e5f4f0'));
  body.push(text(54, 961, 'Separate boundaries', 16, '#087c71', 'start', 700));
  body.push(
    text(
      54,
      985,
      'infra/ starts the disposable Fastify + PostgreSQL lab; apps/ does not import the framework.',
      14,
    ),
  );
  body.push(
    text(
      54,
      1008,
      'contracts/ and scripts/ verify evidence; agents/ and evals/ are optional, not required for normal tests.',
      14,
    ),
  );
  return frame(
    {
      meta: {
        title: 'Framework implementation layers',
        subtitle:
          'Responsibility view · Arrows show typical composition, not every permitted import',
      },
    },
    1290,
    1068,
    body,
  );
}
function dependencyPolicy() {
  // Read the actual executable area allowlist without running or duplicating its policy.
  const source = ts.createSourceFile(
    'check-architecture.ts',
    readFileSync(new URL('./check-architecture.ts', import.meta.url), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const declarations = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations]);
  const declaration = declarations.find(
    (entry) => ts.isIdentifier(entry.name) && entry.name.text === 'allowed',
  );
  if (!declaration?.initializer || !ts.isObjectLiteralExpression(declaration.initializer)) {
    throw new Error('Architecture policy layout changed; review dependency visual');
  }
  const policy = new Map();
  for (const property of declaration.initializer.properties) {
    if (
      !ts.isPropertyAssignment(property) ||
      (!ts.isIdentifier(property.name) && !ts.isStringLiteral(property.name)) ||
      !ts.isArrayLiteralExpression(property.initializer) ||
      !property.initializer.elements.every(ts.isStringLiteral)
    ) {
      throw new Error('Unsupported architecture policy declaration');
    }
    policy.set(
      property.name.text,
      new Set(property.initializer.elements.map((element) => element.text)),
    );
  }
  const areas = [
    'tests',
    'src/fixtures',
    'src/workflows',
    'src/data',
    'src/adapters',
    'src/domains',
    'src/core',
    'src/ui',
    'contracts',
    'scripts',
    'infra',
    'apps',
    'agents',
    'evals',
  ];
  const targets = new Set([
    ...policy.keys(),
    ...[...policy.values()].flatMap((values) => [...values]),
  ]);
  if (targets.size !== areas.length || areas.some((area) => !targets.has(area))) {
    throw new Error('Architecture areas changed; review matrix layout');
  }
  const body = [];
  const col = 67;
  const row = 31;
  const origin = 245;
  const top = 229;
  const names = new Map(areas.map((area) => [area, area.replace('src/', '')]));
  body.push(text(36, 124, 'FROM ↓', 12, '#52647b', 'start', 700));
  body.push(text(origin, 124, 'TO →', 12, '#52647b', 'start', 700));
  body.push(text(36, 210, 'Importer area', 13, '#52647b', 'start', 700));
  for (const [index, area] of areas.entries()) {
    const x = origin + index * col + col / 2;
    body.push(
      `<g transform="translate(${x} 216) rotate(-58)">${text(0, 0, names.get(area), 12, '#52647b', 'start', 600)}</g>`,
    );
  }
  for (const [i, area] of areas.filter((name) => policy.has(name)).entries()) {
    const y = top + i * row;
    body.push(text(36, y + 21, area, 14, '#24364b', 'start', 550));
    for (const [j, target] of areas.entries()) {
      const x = origin + j * col;
      const allowed = policy.get(area).has(target);
      body.push(rect(x + 2, y + 2, col - 4, row - 4, allowed ? '#d7eee7' : '#e8edf4', 'none', 4));
      body.push(
        text(
          x + col / 2,
          y + 21,
          allowed ? '✓' : '·',
          16,
          allowed ? '#087c71' : '#8795a8',
          'middle',
          700,
        ),
      );
    }
  }
  const bottom = top + policy.size * row;
  body.push(rect(36, bottom + 22, 1217, 70, '#e5f4f0'));
  body.push(
    text(
      54,
      bottom + 46,
      '✓ Area-level permission  ·  · Forbidden at area level',
      15,
      '#087c71',
      'start',
      700,
    ),
  );
  body.push(
    text(
      54,
      bottom + 69,
      'Allowed does not mean an edge exists or every file may import it. Additional rules narrow these permissions.',
      13,
    ),
  );
  body.push(text(36, bottom + 121, 'ADDITIONAL ENFORCED BOUNDARIES', 12, '#52647b', 'start', 700));
  const rules = [
    'Specs receive adapters/workflows through fixtures (framework self-tests and staging adapter exceptions).',
    'Domain clients use only core transport/endpoint; cross-domain imports and dependency cycles are rejected.',
    'Selector modules depend on selector modules only; consumers are restricted to UI-owned code and UI/journey specs.',
    'Actual module resolution checks aliases and type-only imports; nonliteral dynamic imports and CommonJS are rejected.',
  ];
  for (const [index, rule] of rules.entries())
    body.push(text(36, bottom + 146 + index * 24, '• ' + rule, 14));
  return frame(
    {
      meta: {
        title: 'Framework dependency boundaries',
        subtitle:
          'Generated from scripts/check-architecture.ts · Area-level import policy, not measured dependencies',
      },
    },
    1290,
    bottom + 285,
    body,
  );
}

function evaluationPanel(body, x, y, width, height, title, path, details, accent = '#3866aa') {
  body.push(rect(x, y, width, height, '#fff', '#ccd7e5'));
  body.push(rect(x, y + 10, 4, height - 20, accent, 'none', 2));
  body.push(text(x + 18, y + 29, title, 17, '#12263b', 'start', 700));
  body.push(text(x + 18, y + 49, path, 12, '#52647b', 'start', 600));
  for (const [i, line] of details.entries()) body.push(text(x + 18, y + 75 + i * 19, line, 13));
}
function evaluationEvidence() {
  const body = [];
  const panel = (...args) => evaluationPanel(body, ...args);
  body.push(
    text(36, 123, 'OFFLINE EVIDENCE  ·  SEPARATE DENOMINATORS', 12, '#52647b', 'start', 700),
  );
  panel(
    36,
    136,
    600,
    164,
    '01  ·  Coordinator protocol',
    'evals/benchmark.ts · agents/coordinator.ts',
    [
      '15 scripted protocol cases: approvals, paths, grounded IDs,',
      'one repair and refusal of unconfirmed/product failures.',
      'Measures: decision and guardrail behavior, not model intelligence.',
      'Trusted approval and validator hooks; no candidate code is run.',
    ],
  );
  panel(
    650,
    136,
    603,
    164,
    '02  ·  Grounded proposal comparison',
    'evals/compare.ts · evals/held-out.ts',
    [
      '3 synthetic tasks per arm: single pass vs role separation.',
      'Critical requirement links, invented IDs, ambiguity questions,',
      'untrusted inputs, call counts, output bytes and elapsed time.',
      'Links and question presence are not executed behavior.',
    ],
  );
  panel(
    36,
    315,
    600,
    164,
    '03  ·  Static review controls',
    'evals/review-cases.ts · evals/review-score.ts',
    [
      '21 labeled snippets (8 clean, 13 expected-signal controls).',
      '4 separate human-review controls; 4 trusted hook scenarios.',
      'AST-only signals, false positives and missed findings.',
      'No import, compile or execution of the proposal source.',
    ],
  );
  panel(
    650,
    315,
    603,
    164,
    '04  ·  Executable test-plan evidence',
    'evals/executable-comparison.ts · execution-study.ts',
    [
      '3 tasks × 2 arms × 2 samples × 4 runs = 48 invocations.',
      '36 known-good passes + 12 intended assertion detections.',
      'Correctness, precise defect detection, repeatability and cleanup.',
      'Real isolated synthetic Fastify/PostgreSQL lab; scripted plans.',
    ],
    '#087c71',
  );
  body.push(rect(36, 500, 1217, 72, '#e5f4f0'));
  body.push(text(54, 527, 'What is verified today', 17, '#087c71', 'start', 700));
  body.push(
    text(
      54,
      549,
      'The v0.2.0 evidence verifies deterministic controls and the fixture-driven harness, not general AI effectiveness.',
      14,
    ),
  );
  body.push(text(36, 605, 'FOLLOW-UP EVIDENCE  ·  NOT COLLECTED', 12, '#52647b', 'start', 700));
  panel(
    36,
    618,
    600,
    124,
    'Independent human calibration',
    'evals/calibration.ts · docs/calibration.md',
    [
      'Two independent blinded ratings; adjudication and agreement.',
      'Tooling tested; no actual human ratings collected.',
    ],
    '#b27623',
  );
  panel(
    650,
    618,
    603,
    124,
    'Live model comparison',
    'evals/live-executable-provider.ts · docs/live-evaluation.md',
    [
      'Approved unseen tasks, exact model and matched limits.',
      'Adapter tested with fake transport; no live execution or spend.',
    ],
    '#b27623',
  );
  return frame(
    {
      meta: {
        title: 'Evaluation evidence map',
        subtitle:
          'Different evaluation questions require different evidence; never pool unrelated denominators',
      },
    },
    1290,
    788,
    body,
  );
}
function executableEvaluation() {
  const body = [];
  const panel = (...args) => evaluationPanel(body, ...args);
  body.push(text(36, 123, '1  ·  SAME TASK AND LIMITS FOR BOTH ARMS', 12, '#52647b', 'start', 700));
  panel(36, 136, 775, 118, 'Provider-visible requirement', 'ORD-1 · PAY-1 · PAY-2', [
    'Original order ID on replay, one payment effect, terminal failed status.',
    'Only requirement text/ID and stage context enter the provider request.',
  ]);
  panel(
    827,
    136,
    426,
    118,
    'Host-only rubric',
    'evals/executable-comparison.ts',
    [
      'Expected steps, selected defect, failure ID.',
      'Public fixtures, not a genuinely blind holdout.',
    ],
    '#087c71',
  );
  body.push(arrow('233,254 233,273'));
  body.push(arrow('618,254 618,273'));
  body.push(arrow('1253,195 1275,195 1275,450 1253,450', '#087c71', true));
  panel(36, 274, 395, 104, 'A  ·  Single pass', 'baseline', ['One call → bounded JSON plan']);
  panel(447, 274, 806, 104, 'B  ·  Role-separated', 'analyst → planner → reviewer', [
    'Grounded analysis → plan → host validation → reviewer acceptance',
  ]);
  body.push(arrow('233,378 233,393 644,393 644,407'));
  body.push(arrow('850,378 850,393 660,393 660,407'));
  panel(
    36,
    408,
    1217,
    114,
    '2  ·  Trusted candidate admission',
    'evals/executable-plan.ts · evals/executable-comparison.ts',
    [
      'Strict 2–16 typed steps; legal action order, current snapshot, meaningful assertion and required rubric subsequence.',
      'Role-separated plan is validated before its review. Invalid or rejected candidates remain failed rows.',
    ],
    '#087c71',
  );
  body.push(arrow('644,522 644,541'));
  panel(
    36,
    542,
    1217,
    114,
    '3  ·  Fixed Playwright interpreter, four fresh labs per accepted task/arm',
    'scripts/run-executable-plan.ts · tests/evaluation',
    [
      'Credential-free child process; loopback only, bounded time/report/plan; no arbitrary code, shell or target selection.',
      'Exactly one trusted test result and a zero-residual-row cleanup audit per run; evaluator selects fault variant.',
    ],
    '#087c71',
  );
  body.push(arrow('644,656 644,675'));
  panel(36, 676, 292, 104, 'Known-good #1', 'Correctness', ['Must pass']);
  panel(344, 676, 292, 104, 'Known-good #2', 'Repeatability', ['Must pass']);
  panel(652, 676, 292, 104, 'Known-good #3', 'Repeatability', ['Must pass']);
  panel(
    960,
    676,
    293,
    104,
    'Seeded defect',
    'Sensitivity',
    ['Must fail at exact marker'],
    '#b27623',
  );
  body.push(arrow('644,780 644,797'));
  panel(
    36,
    798,
    1217,
    114,
    '4  ·  Independent scorer and complete results',
    'evals/quality-score.ts · evals/execution-study.ts',
    [
      'Accepted = correct baseline AND precise defect failure AND both repetitions pass. Crashes, skips, timeouts and wrong failures never earn credit.',
      'Keep all attempted tasks, rejected plans and infrastructure errors in the denominator. Record observed runs and sample variance.',
    ],
    '#087c71',
  );
  body.push(rect(36, 934, 1217, 83, '#e5f4f0'));
  body.push(
    text(54, 961, '48 actual runs in the v0.2.0 offline study', 17, '#087c71', 'start', 700),
  );
  body.push(
    text(
      54,
      985,
      '3 tasks × 2 arms × 2 samples × 4 labs  =  36 successful known-good runs + 12 precise fault detections.',
      14,
    ),
  );
  body.push(
    text(
      54,
      1005,
      '0 external model calls · $0 model API spend · does not establish superiority of either arm.',
      13,
    ),
  );
  return frame(
    {
      meta: {
        title: 'Executable evaluation: from plan to evidence',
        subtitle:
          'Scripted providers propose; the evaluator independently validates, chooses defects, executes and scores',
      },
    },
    1290,
    1055,
    body,
  );
}
function reviewerCalibration() {
  const body = [];
  const panel = (...args) => evaluationPanel(body, ...args);
  body.push(rect(36, 112, 1217, 62, '#fff2df'));
  body.push(
    text(
      54,
      137,
      'IMPLEMENTED TOOLING  ·  NO HUMAN RATINGS OR LIVE MODEL RESULTS YET',
      15,
      '#945a17',
      'start',
      700,
    ),
  );
  body.push(
    text(
      54,
      158,
      'These are separate future evidence paths, not stages automatically invoked by offline CI.',
      13,
    ),
  );
  body.push(text(36, 204, 'HUMAN CALIBRATION', 12, '#52647b', 'start', 700));
  body.push(text(658, 204, 'OPTIONAL LIVE MODEL EXPERIMENT', 12, '#52647b', 'start', 700));
  panel(
    36,
    218,
    595,
    128,
    '1  ·  Freeze and blind',
    'scripts/calibration.ts · evals/calibration.ts',
    [
      'Synthetic unpublished excerpts; human privacy review.',
      'Separate answer/arm mapping; versioned rubric and packet digest.',
      'Opaque reviewer assignments, no identity or outcome labels.',
    ],
    '#087c71',
  );
  panel(
    658,
    218,
    595,
    128,
    '1  ·  Approve exact experiment',
    'docs/live-evaluation.md · external dataset schema',
    [
      'Human-approved dataset hash, model/project and limits.',
      'Unseen reviewed cases; rubric outside provider input.',
      'All 3 supported defect families; dedicated scoped transport.',
    ],
    '#b27623',
  );
  body.push(arrow('334,346 334,354 180,354 180,362'));
  body.push(arrow('334,346 334,354 487,354 487,362'));
  body.push(arrow('955,346 955,362'));
  panel(36, 363, 288, 123, '2A  ·  Reviewer A', 'Digest-bound packet', [
    'Independent decisions',
    '0/1/2, N/A or abstain',
    'Evidence and rationale',
  ]);
  panel(343, 363, 288, 123, '2B  ·  Reviewer B', 'Same content, own packet', [
    'No access to A’s ratings',
    'Same rubric & citations',
    'No fabricated responses',
  ]);
  panel(
    658,
    363,
    595,
    123,
    '2  ·  Admission and monetary reservation',
    'evals/live-money-budget.ts · live-executable-provider.ts',
    [
      'Reserve count-request allowance, verify input token preflight.',
      'Reserve full input and requested output cap before generation.',
      'No refunds for dispatched requests; stop on budget mismatch.',
    ],
    '#b27623',
  );
  body.push(arrow('180,486 180,501 334,501 334,517'));
  body.push(arrow('487,486 487,501 334,501 334,517'));
  body.push(arrow('955,486 955,517'));
  panel(
    36,
    518,
    595,
    123,
    '3  ·  Compare and adjudicate',
    'Five independent rubric dimensions',
    [
      'Ownership · composition · oracle · lifecycle · style.',
      'Third independent reviewer resolves disagreements if needed.',
      'Cannot override agreement; missing ratings remain missing.',
    ],
    '#087c71',
  );
  panel(
    658,
    518,
    595,
    123,
    '3  ·  Validate and execute',
    'Same bounded executable evaluator',
    [
      'Strict role output and plan; no credentials in lab child.',
      'Matched budgets and task denominators for both arms.',
      'No credit for refusal, deadline, missing runs or wrong failures.',
    ],
    '#b27623',
  );
  body.push(arrow('334,641 334,659'));
  body.push(arrow('955,641 955,659'));
  panel(
    36,
    660,
    595,
    143,
    '4  ·  Agreement and coverage report',
    'Canonical packet/rubric/review digests',
    [
      'Numeric agreement only among pairs with two numeric ratings.',
      'Keep N/A, abstention, missing/unresolved and adjudication distinct.',
      'Zero denominator = unmeasured. Raw ratings stay private.',
      'Rubric changes require new calibration before unseen holdout.',
    ],
    '#087c71',
  );
  panel(
    658,
    660,
    595,
    143,
    '4  ·  Fair comparison report',
    'Observed outcomes + provider usage',
    [
      'Correctness, precise defects, repeatability and complete attempts.',
      'Report exact revisions and limits; distinguish spend reservations',
      'from verified usage or invoice. No invoice guarantee.',
      'No actual live result or claim of model quality exists yet.',
    ],
    '#b27623',
  );
  return frame(
    {
      meta: {
        title: 'Human calibration and live evaluation safeguards',
        subtitle:
          'Real human evidence and paid-model evidence require separate authorization and measurement',
      },
    },
    1290,
    845,
    body,
  );
}

const previews = [
  ['runtime-architecture.svg', architecture(read('runtime.architecture.json'))],
  ['order-replay.svg', sequence(read('order-replay.sequence.json'))],
  ['framework-layers.svg', layers()],
  ['dependency-policy.svg', dependencyPolicy()],
  ['evaluation-evidence.svg', evaluationEvidence()],
  ['executable-evaluation.svg', executableEvaluation()],
  ['reviewer-calibration.svg', reviewerCalibration()],
];
for (const [name, contents] of previews) {
  const target = new URL(name, directory);
  if (process.argv.includes('--check')) {
    if (readFileSync(target, 'utf8') !== contents) throw new Error('Stale preview: ' + name);
  } else {
    writeFileSync(target, contents);
  }
}
console.log(
  previews.length +
    ' independent static SVG previews ' +
    (process.argv.includes('--check') ? 'verified.' : 'generated.'),
);
