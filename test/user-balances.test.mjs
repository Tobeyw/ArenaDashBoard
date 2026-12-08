import assert from 'node:assert/strict';
import test from 'node:test';
import {createUsdtBalanceReader} from '../api/usdt-balances.mjs';
import {userBalances} from '../api/user-balances.mjs';
import {operationsCsv} from '../public/operations-csv.mjs';

const address = number => '0x' + number.toString(16).padStart(40, '0');
const word = number => number.toString(16).padStart(64, '0');
const response = result => Response.json({jsonrpc: '2.0', id: 1, result});

function aggregateReply(amounts) {
  let offset = 32 * amounts.length;
  const heads = [], tuples = [];
  for (const amount of amounts) {
    const tuple = amount === null
      ? word(0) + word(64) + word(0)
      : word(1) + word(64) + word(32) + word(amount);
    heads.push(word(offset));
    tuples.push(tuple);
    offset += tuple.length / 2;
  }
  return response('0x' + word(32) + word(amounts.length) + heads.join('') + tuples.join(''));
}

test('shares a cached fixed-block read across callers and preserves rows from successful batches', async () => {
  const addresses = Array.from({length: 300}, (_, index) => address(index + 1));
  const queries = [];
  let ongoing = 0, peak = 0, blockReads = 0, time = 0;
  const fetchRpc = async (_, request) => {
    const {method, params} = JSON.parse(request.body);
    if (method === 'eth_blockNumber') {
      blockReads++;
      return response('0x40');
    }
    const [{to, data}, block] = params;
    const count = Number('0x' + data.slice(74, 138));
    const first = address(Number('0x' + data.slice(138 + count * 64 + 4 * 64 + 8, 138 + count * 64 + 4 * 64 + 72)));
    queries.push({to, block, count, first});
    ongoing++;
    peak = Math.max(peak, ongoing);
    await Promise.resolve();
    ongoing--;
    if (first === address(101)) return Response.json({error: {message: 'upstream rate limit'}});
    return aggregateReply(Array.from({length: count}, (_, index) => index === 1 ? null : BigInt(index)));
  };
  const read = createUsdtBalanceReader(fetchRpc, () => time);
  const [snapshot, concurrent] = await Promise.all([
    read(addresses),
    read([...addresses].reverse().concat(address(10).toUpperCase(), 'invalid'))
  ]);
  assert.equal(concurrent, snapshot);
  assert.deepEqual(queries.map(query => [query.block, query.count, query.first]), [
    ['0x40', 100, address(1)], ['0x40', 100, address(101)], ['0x40', 100, address(201)]
  ]);
  assert.ok(queries.every(query => query.to.toLowerCase() === '0xca11bde05977b3631167028862be2a173976ca11'));
  assert.equal(peak, 2);
  assert.equal(snapshot.balances.size, 198);
  assert.equal(snapshot.balances.get(address(1)), 0n);
  assert.equal(snapshot.balances.has(address(2)), false);
  assert.equal(snapshot.balances.has(address(101)), false);
  assert.equal(snapshot.balances.get(address(300)), 99n);
  assert.equal(await read(addresses), snapshot);
  assert.equal(blockReads, 1);
  time = 60_000;
  assert.notEqual(await read(addresses), snapshot);
  assert.equal(blockReads, 2);
});

test('returns unavailable balances after an RPC error obtaining the block', async () => {
  let calls = 0;
  const read = createUsdtBalanceReader(async () => {
    calls++;
    throw new Error('RPC unavailable');
  });
  const snapshot = await read([address(1)]);
  assert.equal(calls, 1);
  assert.equal(snapshot.balances.size, 0);
  assert.equal(snapshot.balanceAsOf, null);
});

test('keeps all bound users and totals only distinct known balances in the selected scope', () => {
  const one = address(10), two = address(11), three = address(12);
  const asOf = '2026-12-07T08:00:00.000Z';
  const bindings = [
    {clerkUserId: 'user_a', predictAccountAddress: one, transfers: [
      {date: '2026-11-22', netAllocated: '100.000000000000000001'},
      {date: '2026-12-06', netAllocated: '-30'}
    ]},
    {clerkUserId: 'user_b', predictAccountAddress: one.toUpperCase(), transfers: [
      {date: '2026-12-06', netAllocated: '10'}
    ]},
    {clerkUserId: 'user_c', predictAccountAddress: two, transfers: []},
    {clerkUserId: 'user_d', predictAccountAddress: three, transfers: [
      {date: '2026-12-07', netAllocated: '-0.000000000000000001'}
    ]}
  ];
  const identity = {status: 'AVAILABLE', asOf, users: [{id: 'user_b', email: 'Trader@example.com'}]};
  const balanceSnapshot = {balanceAsOf: asOf, balances: new Map([[one, 123450000000000000001n], [two, 0n]])};
  const view = params => userBalances({bindings, asOf}, identity, balanceSnapshot, new URLSearchParams(params));
  const result = view('direction=asc');
  assert.deepEqual(result.items.map(({clerkUserId, balance, netAllocated, balanceAsOf}) =>
    [clerkUserId, balance, netAllocated, balanceAsOf]), [
    ['user_c', '0', '0', asOf], ['user_a', '123.450000000000000001', '70.000000000000000001', asOf],
    ['user_b', '123.450000000000000001', '10', asOf], ['user_d', null, '-0.000000000000000001', null]
  ]);
  assert.equal(result.metrics[0].value, 4);
  assert.equal(result.metrics[1].value, '123.450000000000000001');
  assert.equal(result.metrics.find(metric => metric.key === 'netAllocated').value, '80');
  assert.match(result.metrics[1].note, /2 \/ 3/);
  const filtered = view('q=trader@EXAMPLE.COM');
  assert.equal(filtered.items[0].clerkUserId, 'user_b');
  assert.equal(filtered.metrics.find(metric => metric.key === 'netAllocated').value, '10');
  assert.equal(filtered.charts[0].rows.at(-2).netAllocated, '10');
  assert.equal(view('q=' + three).metrics[1].value, null);
  assert.equal(view('q=' + two).metrics[1].value, '0');
  assert.equal(view('sort=netAllocated').items[0].clerkUserId, 'user_a');

  const recent = result.charts[0].rows;
  assert.equal(recent.length, 7);
  assert.deepEqual(recent.slice(-3), [
    {date: '2026-12-05', netAllocated: '0'},
    {date: '2026-12-06', netAllocated: '-20'},
    {date: '2026-12-07', netAllocated: '-0.000000000000000001'}
  ]);
  const month = view('range=30d');
  assert.equal(month.charts[0].rows.length, 30);
  assert.equal(month.charts[0].rows.find(row => row.date === '2026-11-22').netAllocated, '100.000000000000000001');
  assert.equal(month.metrics.find(metric => metric.key === 'netAllocated').value, '80');
});

test('sorts all balances before paginating or exporting', () => {
  const bindings = Array.from({length: 21}, (_, index) => ({
    clerkUserId: 'user_' + index, predictAccountAddress: address(index + 1),
    transfers: [{date: '2026-12-07', netAllocated: String(index)}]
  }));
  const snapshot = {balances: new Map(bindings.map((row, index) => [row.predictAccountAddress, BigInt(index)]))};
  const asOf = '2026-12-07T08:00:00.000Z';
  const read = params => userBalances({bindings, asOf}, {users: []}, snapshot, new URLSearchParams(params));
  assert.equal(read('page=2').items[0].clerkUserId, 'user_0');
  assert.equal(read('page=2&export=1').items.length, 21);
  assert.equal(read('page=2&export=1').items[0].balance, '0.00000000000000002');
  assert.equal(read('page=2&export=1').items[0].netAllocated, '20');
  assert.equal(Object.hasOwn(read('export=1').items[0], 'transfers'), false);
});


test('anchors the trend to the ledger snapshot instead of the dashboard read time', () => {
  const snapshotAsOf = '2026-12-07T10:18:59Z';
  const bindingSnapshot = {bindings: [], asOf: '2026-12-09T08:00:00Z', snapshotAsOf};
  const result = userBalances(bindingSnapshot, {users: []}, {balances: new Map()}, new URLSearchParams());
  assert.equal(result.snapshotAsOf, snapshotAsOf);
  assert.equal(result.charts[0].rows.at(-1).date, '2026-12-07');
});

test('exports signed USDT amounts as decimals and protects text fields', () => {
  const columns = [
    {key: 'netAllocated', label: '净分配', type: 'usdt-balance'},
    {key: 'userEmail', label: '用户邮箱'}
  ];
  const csv = operationsCsv(columns, [
    {netAllocated: '-0.000000000000000001', userEmail: '+user@example.com'},
    {netAllocated: null, userEmail: 'user@example.com'}
  ], value => value);
  assert.equal(csv, `\uFEFF"净分配","用户邮箱"\r\n"-0.000000000000000001","'+user@example.com"\r\n"—","user@example.com"`);
});
