import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encode } from '@msgpack/msgpack';
import { networkAddresses, lookupPublicIp, startServer, PUBLIC_IP_URL } from '../server.js';

const IFACES = {
  lo0: [
    { address: '127.0.0.1', family: 'IPv4', internal: true },
    { address: '::1', family: 'IPv6', internal: true },
  ],
  en0: [
    { address: 'fe80::1', family: 'IPv6', internal: false },
    { address: '192.168.1.23', family: 'IPv4', internal: false },
  ],
  en1: [{ address: '10.0.0.5', family: 4, internal: false }],
};

const snapshot = encode({ at: 1767049453, s: 1, src: [], k: [], dr: {}, ob: 0, t: [] });
const text = (body, status = 200) => new Response(body, { status });

/** fetch stub: routes the public-IP service to `ipReply`, everything else to an empty snapshot. */
const makeFetch = (ipReply) => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push(String(url));
    if (String(url) === PUBLIC_IP_URL) return ipReply();
    return new Response(snapshot, { status: 200 });
  };
  return { fetchImpl, calls };
};

async function start(opts) {
  const lines = [];
  const server = await startServer({ port: 0, interfaces: () => IFACES, log: (l) => lines.push(l), ...opts });
  const port = server.address().port;
  return { server, lines, port, close: () => new Promise((r) => server.close(r)) };
}

// networkAddresses

test('networkAddresses lists non-internal IPv4 only', () => {
  assert.deepEqual(networkAddresses(IFACES), ['192.168.1.23', '10.0.0.5']);
});

test('networkAddresses handles no interfaces', () => {
  assert.deepEqual(networkAddresses({}), []);
  assert.deepEqual(networkAddresses({ lo0: IFACES.lo0 }), []);
});

// lookupPublicIp

test('lookupPublicIp returns the trimmed address', async () => {
  const { fetchImpl } = makeFetch(() => text('203.0.113.5\n'));
  assert.equal(await lookupPublicIp(fetchImpl), '203.0.113.5');
});

test('lookupPublicIp rejects non-2xx', async () => {
  const { fetchImpl } = makeFetch(() => text('nope', 503));
  await assert.rejects(lookupPublicIp(fetchImpl), /503/);
});

test('lookupPublicIp rejects a body that is not an IP', async () => {
  const { fetchImpl } = makeFetch(() => text('<html>hi</html>'));
  await assert.rejects(lookupPublicIp(fetchImpl), /not an IPv4/);
});

test('lookupPublicIp rejects when fetch throws', async () => {
  await assert.rejects(lookupPublicIp(async () => { throw new TypeError('fetch failed'); }), /fetch failed/);
});

// startServer

test('startServer logs local, network and public URLs and serves /osint', async () => {
  const { fetchImpl } = makeFetch(() => text('203.0.113.5'));
  const { server, lines, port, close } = await start({ fetchImpl });
  try {
    await server.publicIpLookup;
    assert.ok(lines.includes(`  local:   http://localhost:${port}/`));
    assert.ok(lines.includes(`  network: http://192.168.1.23:${port}/`));
    assert.ok(lines.includes(`  network: http://10.0.0.5:${port}/`));
    assert.ok(lines.some((l) => l.includes(`public:  http://203.0.113.5:${port}/`) && l.includes('forwarded')));
    assert.ok(!lines.some((l) => l.includes('127.0.0.1') || l.includes('fe80')));
    assert.equal(server.address().address, '0.0.0.0');
    const res = await fetch(`http://127.0.0.1:${port}/osint`);
    assert.equal(res.status, 200);
  } finally {
    await close();
  }
});

test('startServer reports no network address', async () => {
  const { fetchImpl } = makeFetch(() => text('203.0.113.5'));
  const { server, lines, close } = await start({ fetchImpl, interfaces: () => ({ lo0: IFACES.lo0 }) });
  await server.publicIpLookup;
  await close();
  assert.ok(lines.includes('  network: none found'));
});

test('startServer keeps serving when the public lookup fails', async () => {
  const { fetchImpl } = makeFetch(() => { throw new TypeError('fetch failed'); });
  const { server, lines, port, close } = await start({ fetchImpl });
  try {
    await server.publicIpLookup;
    assert.ok(lines.includes('  public:  unavailable (fetch failed)'));
    assert.equal((await fetch(`http://127.0.0.1:${port}/osint`)).status, 200);
  } finally {
    await close();
  }
});

test('startServer serves while the public lookup is pending', async () => {
  const { fetchImpl } = makeFetch(() => new Promise(() => {}));
  const { lines, port, close } = await start({ fetchImpl });
  try {
    assert.equal((await fetch(`http://127.0.0.1:${port}/osint`)).status, 200);
    assert.ok(!lines.some((l) => l.includes('public:')));
  } finally {
    await close();
  }
});

test('startServer with a specific host prints only that URL and skips the lookup', async () => {
  const { fetchImpl, calls } = makeFetch(() => text('203.0.113.5'));
  const { server, lines, port, close } = await start({ fetchImpl, host: '127.0.0.1' });
  await close();
  assert.equal(server.publicIpLookup, undefined);
  assert.ok(lines.includes(`  url:     http://127.0.0.1:${port}/`));
  assert.ok(!lines.some((l) => l.includes('network:') || l.includes('public:')));
  assert.ok(!calls.includes(PUBLIC_IP_URL));
});
