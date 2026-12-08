const rpcUrl = process.env.BSC_RPC_URL || 'https://bsc-dataseed.bnbchain.org/';
const usdtAddress = '55d398326f99059ff775485246999027b3197955';
const multicallAddress = '0xcA11bde05977b3631167028862bE2a173976CA11';
const batchSize = 100;
const concurrency = 2;
const cacheMs = 60_000;
const unit = 10n ** 18n;

export const normalizeAddress = address => address.trim().toLowerCase();

export function formatUsdt(amount) {
  if (amount < 0n) return '-' + formatUsdt(-amount);
  const fraction = (amount % unit).toString().padStart(18, '0').replace(/0+$/, '');
  return fraction ? (amount / unit) + '.' + fraction : (amount / unit).toString();
}

const abiWord = value => value.toString(16).padStart(64, '0');

function encodeAggregate3(addresses) {
  const calls = addresses.map(address => {
    const balanceOf = '70a08231' + address.slice(2).padStart(64, '0');
    // Call3(target, allowFailure, callData). The 36-byte callData occupies two ABI words.
    return usdtAddress.padStart(64, '0') + abiWord(1) + abiWord(96) +
      abiWord(36) + balanceOf.padEnd(128, '0');
  });
  const callSize = calls[0].length / 2;
  const offsets = calls.map((_, i) => abiWord(32 * calls.length + i * callSize));
  return '0x82ad56cb' + abiWord(32) + abiWord(calls.length) + offsets.join('') + calls.join('');
}

function decodeAggregate3(result, count) {
  if (typeof result !== 'string' || !/^0x[\da-f]+$/i.test(result)) return [];
  const bytes = result.slice(2);
  const wordAt = offset => bytes.slice(2 * offset, 2 * offset + 64);
  const integerAt = offset => {
    const word = wordAt(offset);
    return word.length === 64 ? Number(BigInt('0x' + word)) : NaN;
  };
  // The result is a dynamic array of (success, returnData) tuples.
  const arrayOffset = integerAt(0);
  const head = arrayOffset + 32;
  if (arrayOffset !== 32 || integerAt(arrayOffset) !== count || 2 * (head + count * 32) > bytes.length) return [];
  return Array.from({length: count}, (_, i) => {
    const entry = head + integerAt(head + i * 32);
    if (!Number.isSafeInteger(entry) || entry < head + count * 32 || integerAt(entry) !== 1) return null;
    const data = entry + integerAt(entry + 32);
    const balance = wordAt(data + 32);
    return data === entry + 64 && integerAt(data) === 32 && balance.length === 64
      ? BigInt('0x' + balance)
      : null;
  });
}

export function createUsdtBalanceReader(fetchRpc = fetch, now = Date.now) {
  let cached, pending;

  async function rpc(method, params) {
    const response = await fetchRpc(rpcUrl, {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params}),
      signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) throw new Error('BSC RPC HTTP ' + response.status);
    const body = await response.json();
    if (body.error) throw new Error(body.error.message);
    return body.result;
  }

  async function readSnapshot(addresses) {
    const balances = new Map();
    if (!addresses.length) return {balances, balanceAsOf: null};

    const block = await rpc('eth_blockNumber', []).catch(() => null);
    if (typeof block !== 'string' || !/^0x[\da-f]+$/i.test(block)) {
      return {balances, balanceAsOf: null};
    }

    const chunks = [];
    for (let i = 0; i < addresses.length; i += batchSize) chunks.push(addresses.slice(i, i + batchSize));
    for (let i = 0; i < chunks.length; i += concurrency) {
      const batch = chunks.slice(i, i + concurrency);
      const results = await Promise.allSettled(batch.map(async addresses => {
        const result = await rpc('eth_call', [{to: multicallAddress, data: encodeAggregate3(addresses)}, block]);
        return decodeAggregate3(result, addresses.length);
      }));
      results.forEach((result, index) => {
        if (result.status === 'rejected') return;
        result.value.forEach((amount, addressIndex) => {
          if (amount !== null) balances.set(batch[index][addressIndex], amount);
        });
      });
    }
    return {balances, balanceAsOf: balances.size ? new Date(now()).toISOString() : null};
  }

  return async function readBalances(addresses) {
    const unique = [...new Set(addresses.map(normalizeAddress).filter(address => /^0x[\da-f]{40}$/.test(address)))].sort();
    const key = unique.join(',');
    if (cached?.key === key && now() < cached.expiresAt) return cached.snapshot;
    if (pending) {
      const active = pending;
      const snapshot = await active.promise;
      return active.key === key ? snapshot : readBalances(unique);
    }
    const promise = readSnapshot(unique).then(snapshot => {
      cached = {key, snapshot, expiresAt: now() + cacheMs};
      return snapshot;
    }).finally(() => {pending = undefined;});
    pending = {key, promise};
    return promise;
  };
}
