import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, chmod, rm, writeFile, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import https from 'node:https'
import assert from 'node:assert/strict'
const project = `doklika-isolation-${process.pid}`
await mkdir(resolve('.build'), { recursive: true })
const folder = await mkdtemp(resolve('.build/isolation-'))
const cert = resolve(folder, 'cert.pem'),
  key = resolve(folder, 'key.pem')
const port = '18443'
const env = {
  ...process.env,
  PORT: port,
  PUBLIC_ORIGIN: `https://localhost:${port}`,
  TLS_CERT: cert,
  TLS_KEY: key,
  LISTEN_IP: '127.0.0.1',
}
const records = []
function runCommand(command, args, quiet = false) {
  return new Promise((done, fail) => {
    let output = ''
    const child = spawn(command, args, {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stdout.on('data', (d) => {
      output += d
      if (!quiet) process.stdout.write(d)
    })
    child.stderr.on('data', (d) => {
      output += d
      if (!quiet) process.stderr.write(d)
    })
    child.on('error', fail)
    child.on('exit', (code) =>
      code === 0 ? done(output) : fail(Error(`${command} exited ${code}\n${output.slice(-4000)}`)),
    )
  })
}
const compose = (...args) => runCommand('docker', ['compose', '-p', project, ...args])
function requestAPI(path, ca, body) {
  return new Promise((done, fail) => {
    const request = https.request(
      {
        hostname: 'localhost',
        port,
        path,
        ca,
        method: body ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json', Origin: env.PUBLIC_ORIGIN } : {},
      },
      (r) => {
        let data = ''
        r.on('data', (d) => (data += d))
        r.on('end', () => done({ status: r.statusCode, body: data }))
      },
    )
    request.on('error', fail)
    request.setTimeout(18000, () => request.destroy(Error('request timeout')))
    request.end(body ? JSON.stringify(body) : undefined)
  })
}
async function waitForHealthyServer(ca) {
  let health
  for (let i = 0; i < 20; i++) {
    try {
      health = await requestAPI('/healthz', ca)
      if (health.status === 200) break
    } catch {}
    await new Promise((r) => setTimeout(r, 250))
  }
  assert.equal(health?.status, 200)
}

async function verifyAPI(ca) {
  const spelling = await requestAPI('/api/v1/analyze', ca, {
    url: 'https://example.com',
    follow_redirects: false,
  })
  assert.equal(spelling.status, 200)
  assert.equal(JSON.parse(spelling.body).redirect_status, 'not_requested')
  records.push('Spelling-only API: no outbound request')
  const publicResult = await requestAPI('/api/v1/analyze', ca, {
    url: 'https://example.com',
    expected_domain: 'example.com',
    follow_redirects: true,
  })
  assert.equal(publicResult.status, 200)
  assert.equal(JSON.parse(publicResult.body).chain.status, 'complete', publicResult.body)
  records.push('Public HTTPS URL: complete')
  const blocked = await requestAPI('/api/v1/analyze', ca, {
    url: 'http://169.254.169.254/latest/meta-data',
    follow_redirects: true,
  })
  assert.equal(JSON.parse(blocked.body).chain.code, 'network_policy')
  records.push('Metadata API: blocked before a response')
}

try {
  await chmod(folder, 0o700)
  await runCommand(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      key,
      '-out',
      cert,
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost,IP:127.0.0.1',
    ],
    true,
  )
  // Каталог закрыт от других пользователей. Ключ нужен UID 65532 внутри контейнера.
  await chmod(key, 0o644)
  await compose('config', '--quiet')
  await compose('build')
  await compose('up', '-d', '--wait', '--wait-timeout', '45')
  const ca = await readFile(cert)
  await waitForHealthyServer(ca)
  records.push('HTTPS health: 200, certificate verified')
  await verifyAPI(ca)
  const probe = await compose('exec', '-T', 'egress', '/usr/local/bin/egress', 'probe')
  records.push(probe)
  const id = String(await compose('ps', '-q', 'app'))
    .trim()
    .split('\n')
    .at(-1)
  const inspect = JSON.parse(await runCommand('docker', ['inspect', id], true))[0]
  assert.equal(inspect.Config.User, '65532:65532')
  assert.deepEqual(inspect.HostConfig.CapDrop, ['ALL'])
  assert.equal(inspect.HostConfig.ReadonlyRootfs, true)
  records.push('Application: non-root, all capabilities dropped, read-only filesystem')
  console.log('PASS: isolated HTTPS application and firewall')
} finally {
  try {
    await compose('down', '--volumes', '--remove-orphans', '--rmi', 'local')
  } finally {
    await rm(folder, { recursive: true, force: true })
    await writeFile('.build/isolation-checks.txt', records.join('\n') + '\n')
  }
}
