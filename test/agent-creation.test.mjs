import test from 'node:test';
import assert from 'node:assert/strict';
import {agentCreation} from '../api/agent-creation.mjs';
import {range} from '../api/metrics.mjs';
import {chartDestination} from '../public/navigation.mjs';
import {operationsCsv} from '../public/operations-csv.mjs';

const identity = {status: 'AVAILABLE', users: [{id: 'user-1', email: 'ops@example.test'}]};
const snapshot = {
  asOf: '2026-12-08T12:00:00.000Z',
  snapshotAsOf: '2026-12-07T10:18:59.000Z',
  hasCreationMode: true,
  agents: [
    {id: 'a', name: 'Alpha', clerkUserId: 'user-1', createdAt: '2026-12-06T15:59:59Z', createdBuilderMode: 'QUICK', builderMode: 'PRO'},
    {id: 'b', name: 'Beta', clerkUserId: 'user-1', createdAt: '2026-12-06T16:00:00Z', createdBuilderMode: 'PRO', builderMode: 'QUICK'},
    {id: 'c', name: 'Gamma', clerkUserId: 'user-2', createdAt: '2026-12-07T00:00:00Z', createdBuilderMode: null, builderMode: 'PRO'},
    {id: 'future', name: 'Future', clerkUserId: 'user-2', createdAt: '2026-12-07T10:18:59.001Z', createdBuilderMode: 'PRO'}
  ]
};

function report(query, data = snapshot, clerk = identity) {
  const params = new URLSearchParams(query);
  return agentCreation(data, clerk, params, range(params, new Date(data.snapshotAsOf)));
}

test('creation date and first saved mode drive the totals, trend, and user detail', () => {
  const result = report('range=7d');
  assert.deepEqual(result.metrics.map(card => card.value), [3, 1, 1, 1]);
  assert.deepEqual(result.items.map(row => [row.id, row.creationMode, row.owner]), [
    ['c', 'UNKNOWN', 'user-2'], ['b', 'PRO', 'ops@example.test'], ['a', 'QUICK', 'ops@example.test']
  ]);
  assert.deepEqual(result.charts[0].rows.slice(-2), [
    {date: '2026-12-06', QUICK: 1, PRO: 0, UNKNOWN: 0},
    {date: '2026-12-07', QUICK: 0, PRO: 1, UNKNOWN: 1}
  ]);

  const filtered = report('range=7d&q=OPS%40EXAMPLE.TEST&creationMode=PRO&export=1');
  assert.deepEqual(filtered.items.map(row => row.id), ['b']);
  assert.deepEqual(filtered.metrics.map(card => card.value), [1, 0, 1, 0]);
  assert.deepEqual(filtered.charts[0].rows.at(-1), {date: '2026-12-07', QUICK: 0, PRO: 1, UNKNOWN: 0});
});

test('a legacy snapshot and unavailable Clerk preserve Agent rows without claiming mode coverage', () => {
  const legacy = {...snapshot, hasCreationMode: false};
  const result = report('range=all&creationMode=UNKNOWN', legacy, {status: 'UNAVAILABLE', users: []});
  assert.deepEqual(result.metrics.map(card => card.value), [3, null, null, 3]);
  assert.deepEqual(result.charts[0].seriesKeys, ['UNKNOWN']);
  assert.ok(result.items.every(row => row.creationMode === 'UNKNOWN' && row.owner === row.clerkUserId));
});

test('monthly drill-down uses the same clipped creation dates as its bucket', () => {
  const extended = {
    ...snapshot,
    agents: [...snapshot.agents, {...snapshot.agents[0], id: 'old', createdAt: '2026-08-15T02:30:00Z'}]
  };
  const result = report('range=custom&from=2026-08-12&to=2026-12-31', extended);
  const [chart] = result.charts;
  assert.deepEqual(chart.rows[0], {date: '2026-08-12', throughDate: '2026-08-31', QUICK: 1, PRO: 0, UNKNOWN: 0});
  const december = chart.rows.at(-1);
  const destination = chartDestination('agent-creation', chart, december);
  assert.deepEqual(destination.window, {from: '2026-12-01', to: '2026-12-07'});
  const drill = report(`range=custom&from=${destination.window.from}&to=${destination.window.to}`, extended);
  assert.equal(drill.total, december.QUICK + december.PRO + december.UNKNOWN);
});

test('CSV keeps user supplied Agent names as text', () => {
  const data = {...snapshot, agents: [{...snapshot.agents[0], name: '  =1+1'}]};
  const {columns, items} = report('range=7d&export=1', data);
  const csv = operationsCsv(columns, items, value => value);
  assert.ok(csv.includes("\"'  =1+1\",\"a\""));
});
