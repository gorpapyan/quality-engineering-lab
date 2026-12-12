import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const revision = '0bc73eb4d7cb19ce42c609215a99432833666d3e';
const tree = 'e00e5187c3a407814424f766226d1f9441316b6d';
const rootUrl = 'https://github.com/gorpapyan/quality-engineering-lab';
const sourceRef = process.argv[2] ?? revision;
const inputs = ['runtime.architecture.json', 'order-replay.sequence.json'];
const outputNames = ['runtime-architecture.html', 'order-replay.html'];
const safeSourcePath = /^(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+$/u;
const identifier = /^[a-zA-Z][a-zA-Z0-9_-]*$/u;

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', timeout: 5_000, maxBuffer: 512_000 });
}

requireCondition(/^[a-f0-9]{40}$/u.test(sourceRef), 'Source ref must be a full commit SHA');
requireCondition(
  git('rev-parse', sourceRef + '^{tree}').trim() === tree,
  'Source tree differs from the pinned v0.2.0 release',
);
const documents = inputs.map((name) =>
  JSON.parse(readFileSync(new URL('../docs/archify/' + name, import.meta.url), 'utf8')),
);
let citations = 0;
for (const [index, diagram] of documents.entries()) {
  const kind = index === 0 ? 'architecture' : 'sequence';
  requireCondition(
    diagram.schema_version === 1 && diagram.diagram_type === kind,
    'Unexpected diagram type',
  );
  requireCondition(
    diagram.meta.repository.url === rootUrl &&
      diagram.meta.repository.revision === revision &&
      diagram.meta.repository.link_mode === 'local-only' &&
      diagram.meta.feedback_links === false &&
      diagram.meta.output === '.qe/archify/' + outputNames[index],
    'Unexpected repository scope or artifact destination',
  );
  const nodes = diagram.components ?? diagram.participants;
  const edges = diagram.connections ?? diagram.messages;
  const ids = new Set(nodes.map((node) => node.id));
  requireCondition(
    ids.size === nodes.length && [...ids].every((id) => identifier.test(id)),
    'Duplicate or invalid node ID',
  );
  requireCondition(
    new Set(edges.map((edge) => edge.id)).size === edges.length,
    'Duplicate edge ID',
  );
  for (const edge of edges) {
    requireCondition(ids.has(edge.from) && ids.has(edge.to), 'Invalid edge endpoint');
  }
  for (const node of nodes) {
    requireCondition(
      Array.isArray(node.sources) && node.sources.length >= 1 && node.sources.length <= 3,
      'Missing source citation',
    );
    for (const source of node.sources) {
      requireCondition(
        safeSourcePath.test(source.path) &&
          !source.path.split('/').some((segment) => segment === '.' || segment === '..'),
        'Invalid source path',
      );
      const lines = git('show', sourceRef + ':' + source.path)
        .trimEnd()
        .split('\n').length;
      requireCondition(
        Number.isSafeInteger(source.line) &&
          Number.isSafeInteger(source.end_line) &&
          source.line >= 1 &&
          source.end_line >= source.line &&
          source.end_line <= lines,
        'Invalid source range: ' + source.path,
      );
      citations += 1;
    }
    for (const link of node.drilldowns ?? []) {
      requireCondition(
        outputNames.includes(link.href),
        'Drilldown must name a local reviewed artifact',
      );
    }
  }
  if (kind === 'sequence') {
    requireCondition(
      edges.every((edge, i) => edge.y >= 160 && (i === 0 || edge.y > edges[i - 1].y)),
      'Nonmonotonic sequence',
    );
  }
  console.log(kind + ': ' + nodes.length + ' nodes, ' + edges.length + ' edges');
}
console.log(
  'Checked ' + citations + ' citations on the pinned source tree; Archify renderer has not run.',
);
