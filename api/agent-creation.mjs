import {day, within} from './metrics.mjs';

const modes = ['QUICK', 'PRO', 'UNKNOWN'];
const labels = {QUICK: 'Quick', PRO: 'Pro', UNKNOWN: '未记录'};
const columns = [
  {key: 'name', label: 'Agent 名称', type: 'literal-text'},
  {key: 'id', label: 'Agent ID', type: 'literal-text'},
  {key: 'owner', label: '所属用户', type: 'literal-text'},
  {key: 'creationMode', label: '首次创建模式', type: 'creation-mode'},
  {key: 'createdAt', label: '创建时间', type: 'date'}
];
const dayMs = 86_400_000;
const startOfDay = date => new Date(`${date}T00:00:00+08:00`);
const emptyCounts = () => ({QUICK: 0, PRO: 0, UNKNOWN: 0});

function creationTrend(items, period, seriesKeys) {
  if (!items.length) return {rows: [], monthly: false};
  const start = period.kind === 'all'
    ? items.reduce((oldest, item) => item.createdAt < oldest ? item.createdAt : oldest, period.to)
    : period.from;
  const firstDate = day(start);
  const lastDate = day(Date.parse(period.to) - 1);
  const monthly = startOfDay(lastDate) - startOfDay(firstDate) >= 90 * dayMs;
  const bucketKey = date => monthly ? date.slice(0, 7) : date;
  const counts = new Map();

  for (const item of items) {
    const key = bucketKey(day(item.createdAt));
    if (!counts.has(key)) counts.set(key, emptyCounts());
    counts.get(key)[item.creationMode]++;
  }

  const rows = [];
  for (let date = firstDate; date <= lastDate;) {
    const key = bucketKey(date);
    const next = monthly ? new Date(`${key}-01T00:00:00Z`) : startOfDay(date);
    if (monthly) next.setUTCMonth(next.getUTCMonth() + 1);
    else next.setTime(next.getTime() + dayMs);
    const nextDate = day(next);
    const values = counts.get(key) ?? emptyCounts();
    const throughDate = nextDate <= lastDate ? day(startOfDay(nextDate).getTime() - 1) : lastDate;
    rows.push({
      date,
      ...(monthly ? {throughDate} : {}),
      ...Object.fromEntries(seriesKeys.map(mode => [mode, values[mode]]))
    });
    date = nextDate;
  }
  return {rows, monthly};
}

export function agentCreation(snapshot, identity, params, requestedRange) {
  const {agents, hasCreationMode, asOf, snapshotAsOf, sourceLabel} = snapshot;
  const cutoff = snapshotAsOf ?? asOf;
  const end = requestedRange.to < cutoff ? requestedRange.to : cutoff;
  const period = {...requestedRange, to: end < requestedRange.from ? requestedRange.from : end};
  const emails = new Map(identity.users.map(user => [user.id, user.email]));
  const query = (params.get('q') ?? '').trim().toLowerCase().slice(0, 200);
  const selectedModes = params.getAll('creationMode').filter(Boolean);
  const owners = params.getAll('owner').filter(Boolean);
  const items = [];
  for (const {id, name, createdAt, clerkUserId, createdBuilderMode} of agents) {
    if (!within(createdAt, period) || (owners.length && !owners.includes(clerkUserId))) continue;
    const creationMode = hasCreationMode && (createdBuilderMode === 'QUICK' || createdBuilderMode === 'PRO')
      ? createdBuilderMode : 'UNKNOWN';
    if (selectedModes.length && !selectedModes.includes(creationMode)) continue;
    const userEmail = emails.get(clerkUserId) || null;
    if (query && ![id, name, clerkUserId, userEmail].some(value => value?.toLowerCase().includes(query))) continue;
    items.push({id, name, owner: userEmail || clerkUserId, clerkUserId, createdAt: new Date(createdAt).toISOString(), creationMode});
  }

  const counts = emptyCounts();
  for (const item of items) counts[item.creationMode]++;
  const seriesKeys = hasCreationMode ? modes : ['UNKNOWN'];
  const {rows, monthly} = creationTrend(items, period, seriesKeys);
  const metrics = [
    {key: 'createdTotal', label: '新建 Agent', value: items.length, unit: '个', note: `${new Set(items.map(item => item.clerkUserId)).size} 位用户`, showComparison: false},
    ...modes.map(mode => {
      const available = hasCreationMode || mode === 'UNKNOWN';
      return {
        key: mode, label: labels[mode], value: available ? counts[mode] : null, unit: '个',
        note: !available ? '当前数据源缺少创建模式字段' : items.length
          ? `占匹配 Agent 的 ${(counts[mode] / items.length * 100).toFixed(1)}%`
          : '暂无匹配 Agent',
        showComparison: false,
        destination: available && counts[mode] ? {view: 'agent-creation', filters: {creationMode: [mode]}} : null
      };
    })
  ];

  const sortKey = params.get('sort');
  const sort = columns.some(column => column.key === sortKey) ? sortKey : 'createdAt';
  const direction = params.get('direction') === 'asc' ? 'asc' : 'desc';
  const directionFactor = direction === 'asc' ? 1 : -1;
  items.sort((a, b) => (String(a[sort] ?? '').localeCompare(String(b[sort] ?? ''))) * directionFactor || a.id.localeCompare(b.id));
  const pageSize = 20;
  const requestedPage = Number(params.get('page'));
  const page = Number.isSafeInteger(requestedPage) ? Math.max(1, Math.min(requestedPage, Math.ceil(items.length / pageSize))) : 1;
  const notes = [
    '仅统计数据库里仍保留的普通用户 Agent，按北京时间的创建日期汇总。邮箱由 Clerk 提供，缺失时显示 Clerk 用户 ID。',
    '首次创建模式取 Agent 保存的创建记录。复制创建时继承来源 Agent 当时最后保存的模式。早期记录或创建时未保存模式的记录显示为「未记录」。'
  ];
  return {
    asOf, snapshotAsOf, sourceLabel, hasCreationMode, clerkStatus: identity.status, clerkAsOf: identity.asOf,
    range: period, metrics, columns, notes, options: {creationMode: seriesKeys},
    charts: [{
      type: 'timeBars', title: 'Agent 创建趋势', rows, monthly, key: seriesKeys[0], seriesKeys, seriesLabels: labels,
      seriesColors: {QUICK: '#397bf1', PRO: '#38865a', UNKNOWN: '#8495ac'},
      label: 'date', filter: 'date', unit: '个', axis: 'Agent 数', integerTicks: true, fullWidth: true,
      note: monthly ? '按创建月份统计' : '按创建日期统计'
    }],
    total: items.length, pageSize, page, sort, direction,
    items: params.get('export') === '1' ? items : items.slice((page - 1) * pageSize, page * pageSize)
  };
}
