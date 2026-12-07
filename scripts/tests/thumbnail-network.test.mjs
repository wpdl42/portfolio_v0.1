import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isPublicAddress,
  thumbnailUrl,
  resolvePublicHost,
} from '../../lib/thumbnails/network.ts'

test('accepts public deployments, normalizes URLs and removes fragments', () => {
  assert.equal(
    thumbnailUrl(' https://reown-eight.vercel.app/#home ').href,
    'https://reown-eight.vercel.app/',
  )
  assert.equal(thumbnailUrl('http://example.com/').href, 'http://example.com/')
  for (const address of [
    '1.1.1.1',
    '8.8.8.8',
    '2606:4700:4700::1111',
    '2001:4860:4860::8888',
  ])
    assert.ok(isPublicAddress(address), address)
})

test('rejects local, encoded, mapped, metadata and reserved addresses', async () => {
  for (const url of [
    null,
    {},
    '',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pass@example.com/',
    'https://example.com:8443/',
    'http://localhost',
    'http://localhost.',
    'http://a.local/',
    'http://127.1/',
    'http://2130706433/',
    'http://0x7f000001/',
    'http://169.254.169.254/',
    'http://192.168.0.1/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'https://example.com/\nunsafe',
    'https://example.com\\@localhost/',
  ])
    assert.throws(() => thumbnailUrl(url), undefined, String(url))
  for (const address of [
    '0.0.0.0',
    '10.1.2.3',
    '100.100.100.200',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.1',
    '192.0.2.1',
    '198.18.0.1',
    '203.0.113.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:8.8.8.8',
    'fc00::1',
    'fe80::1',
    '2001:db8::1',
    '2002:7f00:1::',
    '3fff::1',
  ])
    assert.equal(isPublicAddress(address), false, address)
  await assert.rejects(resolvePublicHost('127.0.0.1'))
  await assert.rejects(resolvePublicHost('localhost'))
})
