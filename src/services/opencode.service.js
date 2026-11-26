const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const DEFAULT_TIMEOUT_MS = 120000;
const DEFAULT_MODEL = 'openai/gpt-6.1-terra-fast';

let serverPromise = null;
let localServer = null;

function findOpenCodeBinary() {
  const candidates = [
    process.env.OPENCODE_CLI_PATH,
    path.join(os.homedir(), '.opencode', 'bin', 'opencode'),
    '/opt/homebrew/bin/opencode',
    '/usr/local/bin/opencode',
    ...String(process.env.PATH || '').split(path.delimiter)
      .filter(Boolean)
      .map(directory => path.join(directory, process.platform === 'win32' ? 'opencode.exe' : 'opencode'))
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, process.platform === 'win32' ? fs.constants.F_OK : fs.constants.X_OK);
      return candidate;
    } catch (_) {
      // Try the next known installation location.
    }
  }
  return null;
}

function getAuthHeader(password) {
  if (!password) return {};
  return {
    Authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`
  };
}

async function reservePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function ensureServer() {
  if (process.env.OPENCODE_SERVER_URL) {
    return {
      baseUrl: process.env.OPENCODE_SERVER_URL.replace(/\/+$/, ''),
      password: process.env.OPENCODE_PASSWORD || process.env.OPENCODE_SERVER_PASSWORD || ''
    };
  }
  if (serverPromise) return serverPromise;

  serverPromise = (async () => {
    const binary = findOpenCodeBinary();
    if (!binary) {
      throw new Error('OpenCode CLI was not found. Install it or set OPENCODE_CLI_PATH.');
    }

    const port = await reservePort();
    const password = crypto.randomBytes(32).toString('base64url');
    const baseUrl = `http://127.0.0.1:${port}`;
    const child = spawn(binary, ['serve', '--hostname', '127.0.0.1', '--port', String(port), '--log-level', 'error'], {
      cwd: os.homedir(),
      env: { ...process.env, OPENCODE_PASSWORD: password },
      stdio: ['ignore', 'ignore', 'ignore'],
      windowsHide: true
    });
    localServer = { child, baseUrl, password };

    child.once('error', () => {
      if (localServer?.child === child) localServer = null;
      serverPromise = null;
    });
    child.once('exit', () => {
      if (localServer?.child === child) localServer = null;
      serverPromise = null;
    });

    const deadline = Date.now() + 20000;
    let lastError = null;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(`OpenCode server exited during startup (code ${child.exitCode}).`);
      }
      try {
        const response = await fetch(`${baseUrl}/api/info`, {
          headers: getAuthHeader(password),
          signal: AbortSignal.timeout(1500)
        });
        if (response.ok) return { baseUrl, password };
        lastError = new Error(`OpenCode server returned HTTP ${response.status}`);
      } catch (error) {
        lastError = error;
      }
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    child.kill('SIGTERM');
    throw new Error(`OpenCode server did not become ready: ${lastError?.message || 'timeout'}`);
  })().catch(error => {
    serverPromise = null;
    throw error;
  });

  return serverPromise;
}

async function apiRequest(server, pathname, { method = 'GET', body, signal } = {}) {
  const response = await fetch(`${server.baseUrl}${pathname}`, {
    method,
    headers: {
      ...getAuthHeader(server.password),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 1200);
    throw new Error(`OpenCode API returned HTTP ${response.status}${detail ? `: ${detail}` : ''}`);
  }
  if (response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

async function listModels() {
  const binary = findOpenCodeBinary();
  if (!binary) {
    return { success: false, models: [], error: 'OpenCode CLI was not found. Install it or set OPENCODE_CLI_PATH.' };
  }

  return new Promise(resolve => {
    const child = spawn(binary, ['models'], {
      cwd: os.homedir(),
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      resolve({ success: false, models: [], error: 'Timed out while reading OpenCode model catalog.' });
    }, 30000);

    child.stdout.on('data', chunk => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString('utf8')).slice(-2000); });
    child.once('error', error => {
      clearTimeout(timer);
      resolve({ success: false, models: [], error: error.message });
    });
    child.once('close', code => {
      clearTimeout(timer);
      if (code !== 0) {
        resolve({ success: false, models: [], error: stderr.trim() || `OpenCode exited with code ${code}` });
        return;
      }
      const models = [...new Set(stdout.split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => /^[A-Za-z0-9._-]+\/[A-Za-z0-9._:/-]+$/.test(line)))];
      resolve({ success: true, models });
    });
  });
}

function getPromptParts(request) {
  const systemText = request.systemInstruction?.parts
    ?.map(part => part.text || '')
    .filter(Boolean)
    .join('\n');
  const lines = [];
  if (systemText) lines.push(`System instructions (follow these):\n${systemText}`);

  const files = [];
  for (const item of request.contents || []) {
    const role = item.role === 'model' || item.role === 'assistant' ? 'Assistant' : 'User';
    const parts = item.parts || [];
    const text = parts.filter(part => typeof part.text === 'string').map(part => part.text).join('\n');
    if (text) lines.push(`${role}:\n${text}`);
    for (const part of parts) {
      if (!part.inlineData?.data) continue;
      const mime = part.inlineData.mimeType || 'image/png';
      files.push({
        uri: `data:${mime};base64,${part.inlineData.data}`,
        name: `opencluely-image-${files.length + 1}.${mime.includes('jpeg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png'}`
      });
    }
    if (files.length) {
      const mostRecentImageCount = parts.filter(part => part.inlineData?.data).length;
      if (mostRecentImageCount) {
        lines.push(`${role}: [${mostRecentImageCount} image attachment${mostRecentImageCount === 1 ? '' : 's'} included]`);
      }
    }
  }
  return { text: lines.join('\n\n'), files };
}

async function subscribeToSession(server, sessionID, signal, onDelta) {
  const response = await fetch(`${server.baseUrl}/api/event`, {
    headers: {
      ...getAuthHeader(server.password),
      Accept: 'text/event-stream'
    },
    signal
  });
  if (!response.ok || !response.body) {
    throw new Error(`Could not subscribe to OpenCode events (HTTP ${response.status}).`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let fullText = '';

  const handleLine = line => {
    if (!line.startsWith('data:')) return false;
    let event;
    try { event = JSON.parse(line.slice(5).trim()); } catch (_) { return false; }
    const payload = event.payload || event;
    const type = payload.type;
    const data = payload.data || payload.properties || {};
    if (data.sessionID !== sessionID) return false;

    if (type === 'session.text.delta' && typeof data.delta === 'string') {
      fullText += data.delta;
      if (typeof onDelta === 'function') onDelta(data.delta);
    }
    if (type === 'session.execution.failed') {
      throw new Error(data.error?.message || data.message || 'OpenCode model request failed.');
    }
    return type === 'session.execution.succeeded' || type === 'session.execution.failed';
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value || new Uint8Array(), { stream: !done });
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() || '';
      for (const line of lines) {
        if (handleLine(line)) {
          await reader.cancel().catch(() => {});
          return fullText;
        }
      }
      if (done) break;
    }
  } finally {
    reader.releaseLock();
  }
  throw new Error('OpenCode event stream closed before the response completed.');
}

async function complete(request, model = DEFAULT_MODEL, onDelta = null) {
  if (typeof model !== 'string' || !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._:/-]+$/.test(model)) {
    throw new Error('Choose a model from the OpenCode model list.');
  }
  const { text, files } = getPromptParts(request);
  if (!text.trim()) throw new Error('OpenCode request has no text or image content.');

  const server = await ensureServer();
  const workspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'opencluely-opencode-'));
  const timeout = Number(process.env.OPENCODE_REQUEST_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS;
  let sessionID = null;
  const eventController = new AbortController();
  const timeoutTimer = setTimeout(() => eventController.abort(new Error('OpenCode request timed out.')), timeout);

  try {
    const created = await apiRequest(server, '/api/session', {
      method: 'POST',
      body: {
        title: 'OpenCluely response',
        location: { directory: workspace },
        model: {
          providerID: model.slice(0, model.indexOf('/')),
          id: model.slice(model.indexOf('/') + 1)
        }
      },
      signal: AbortSignal.timeout(10000)
    });
    sessionID = created?.data?.id;
    if (!sessionID) throw new Error('OpenCode did not return a session ID.');

    // Open the event stream before queuing the prompt so a fast first token
    // cannot race ahead of the subscription.
    const responsePromise = subscribeToSession(server, sessionID, eventController.signal, onDelta);
    responsePromise.catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 40));
    await apiRequest(server, `/api/session/${encodeURIComponent(sessionID)}/prompt`, {
      method: 'POST',
      body: { text, files },
      signal: AbortSignal.timeout(15000)
    });
    const response = await responsePromise;
    if (!response.trim()) throw new Error('OpenCode completed without returning a text response.');
    return response;
  } catch (error) {
    if (eventController.signal.aborted && !error.message?.includes('timed out')) {
      throw new Error('OpenCode request timed out.');
    }
    throw error;
  } finally {
    clearTimeout(timeoutTimer);
    eventController.abort();
    if (sessionID) {
      apiRequest(server, `/api/session/${encodeURIComponent(sessionID)}`, { method: 'DELETE' })
        .catch(() => {});
    }
    await fs.promises.rm(workspace, { recursive: true, force: true }).catch(() => {});
  }
}

function shutdown() {
  if (localServer?.child && !localServer.child.killed) {
    localServer.child.kill('SIGTERM');
  }
  localServer = null;
  serverPromise = null;
}

module.exports = {
  listModels,
  complete,
  startServer: ensureServer,
  shutdown,
  DEFAULT_MODEL,
  findOpenCodeBinary
};
