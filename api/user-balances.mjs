import {day} from './metrics.mjs';
import {formatUsdt, normalizeAddress} from './usdt-balances.mjs';

const columns = [
  {key: 'userEmail', label: '用户邮箱'},
  {key: 'predictAccountAddress', label: 'Predict 充值地址'},
  {key: 'balance', label: '地址余额 USDT', type: 'usdt-balance'},
  {key: 'netAllocated', label: 'Agent 净分配 USDT', type: 'usdt-balance'},
  {key: 'balanceAsOf', label: '余额读取时间', type: 'date', sortable: false}
];

function toUsdtUnits(amount) {
  const [whole, fraction = ''] = amount.split('.');
  return BigInt(whole + fraction.padEnd(18, '0'));
}

export function userBalances(bindingSnapshot, identity, balanceSnapshot, params) {
  const {bindings, asOf, snapshotAsOf, sourceLabel} = bindingSnapshot;
  const {balances, balanceAsOf} = balanceSnapshot;
  const emails = new Map(identity.users.map(user => [user.id, user.email]));
  const query = (params.get('q') || '').trim().toLowerCase().slice(0, 200);
  const sortInput = params.get('sort');
  const sort = columns.some(column => column.key === sortInput && column.sortable !== false) ? sortInput : 'balance';
  const direction = params.get('direction') === 'asc' ? 'asc' : 'desc';
  const directionFactor = direction === 'asc' ? 1 : -1;
  const days = params.get('range') === '30d' ? 30 : 7;
  const daily = new Map(Array.from({length: days}, (_, index) => [
    day(Date.parse(snapshotAsOf ?? asOf) - (days - 1 - index) * 86_400_000), 0n
  ]));

  const rows = bindings.map(binding => {
    const {clerkUserId, predictAccountAddress} = binding;
    const userEmail = emails.get(clerkUserId) || null;
    const balance = balances.get(normalizeAddress(predictAccountAddress)) ?? null;
    return {clerkUserId, userEmail, predictAccountAddress, balance, balanceAsOf: balance === null ? null : balanceAsOf, transfers: binding.transfers};
  }).filter(row => !query || [row.userEmail, row.predictAccountAddress, row.clerkUserId].some(value => value?.toLowerCase().includes(query)));

  let totalNetAllocated = 0n;
  for (const row of rows) {
    let netAllocated = 0n;
    for (const entry of row.transfers) {
      const amount = toUsdtUnits(entry.netAllocated);
      netAllocated += amount;
      if (daily.has(entry.date)) daily.set(entry.date, daily.get(entry.date) + amount);
    }
    row.netAllocated = netAllocated;
    totalNetAllocated += netAllocated;
  }

  const uniqueAddresses = new Set(rows.map(row => normalizeAddress(row.predictAccountAddress)));
  let covered = 0;
  let totalBalance = 0n;
  for (const address of uniqueAddresses) {
    if (!balances.has(address)) continue;
    covered++;
    totalBalance += balances.get(address);
  }
  const coverage = '已查到 ' + covered + ' / ' + uniqueAddresses.size + ' 个地址';
  const metrics = [
    {key: 'boundUsers', label: '已绑定用户', value: rows.length, unit: '人', note: '当前筛选范围', showComparison: false},
    {key: 'addressBalance', label: covered < uniqueAddresses.size ? '已查到的地址余额合计' : '地址余额合计',
      value: covered || !uniqueAddresses.size ? formatUsdt(totalBalance) : null, unit: 'USDT', note: coverage, showComparison: false},
    {key: 'netAllocated', label: 'Agent 净分配总额', value: formatUsdt(totalNetAllocated), unit: 'USDT',
      definition: '累计分配减累计回收，按当前筛选的用户汇总。', note: '累计流水 · 当前筛选用户', showComparison: false}
  ];

  rows.sort((left, right) => {
    const a = left[sort], b = right[sort];
    if (a === null || b === null) return a === b ? left.clerkUserId.localeCompare(right.clerkUserId) : a === null ? 1 : -1;
    const order = typeof a === 'bigint' ? (a < b ? -1 : a > b ? 1 : 0) : a.localeCompare(b);
    return order * directionFactor || left.clerkUserId.localeCompare(right.clerkUserId);
  });

  const pageSize = 20;
  const requestedPage = Number(params.get('page'));
  const page = Number.isSafeInteger(requestedPage)
    ? Math.max(1, Math.min(requestedPage, Math.ceil(rows.length / pageSize)))
    : 1;
  const items = params.get('export') === '1' ? rows : rows.slice((page - 1) * pageSize, page * pageSize);
  return {
    asOf, snapshotAsOf, sourceLabel, clerkStatus: identity.status, clerkAsOf: identity.asOf, balanceAsOf, columns, metrics,
    items: items.map(({transfers, balance, netAllocated, ...row}) => ({
      ...row, balance: balance === null ? null : formatUsdt(balance), netAllocated: formatUsdt(netAllocated)
    })),
    total: rows.length, pageSize, page, sort, direction, options: {},
    charts: [{
      type: 'timeBars', title: '每日净分配', key: 'netAllocated', label: 'date', unit: 'USDT', signed: true,
      rows: [...daily].map(([date, amount]) => ({date, netAllocated: formatUsdt(amount)}))
    }],
    notes: [
      '余额取 BNB Chain 上 Predict 充值地址的 USDT。合计按地址去重，查询失败的地址显示 —。',
      '净分配按当前绑定用户在 Arena 的分配和回收流水计算，负数表示回收额高于分配额。日期范围只影响趋势图。'
    ]
  };
}
