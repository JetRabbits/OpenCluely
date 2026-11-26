const { spawn } = require('child_process');
const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');

const DEFAULT_TIMEOUT_MS = 120000;
const DEFAULT_MODEL = 'openai/gpt-6.1-terra-fast';
const execFile = promisify(require('child_process').execFile);

let serverPromise = null;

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

function directRequest(url, { method = 'GET', headers = {}, body, signal } = {}) {
  const target = new URL(url);
  if (target.hostname === 'localhost') target.hostname = '127.0.0.1';
  const transport = target.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const request = transport.request(target, {
      method,
      headers,
      ...(target.hostname === '127.0.0.1' ? { family: 4, autoSelectFamily: false } : {})
    }, response => {
      resolve({
        status: response.statusCode || 0,
        ok: response.statusCode >= 200 && response.statusCode < 300,
        body: response,
        text: async () => {
          const chunks = [];
          for await (const chunk of response) chunks.push(Buffer.from(chunk));
          return Buffer.concat(chunks).toString('utf8');
        }
      });
    });
    const abort = () => request.destroy(signal.reason || new Error('OpenCode request aborted.'));
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
    request.once('error', error => {
      signal?.removeEventListener('abort', abort);
      const nestedErrors = Array.isArray(error.errors)
        ? error.errors.map(item => `${item.code || item.name || 'error'}${item.address ? ` ${item.address}` : ''}${item.port ? `:${item.port}` : ''}`).join(', ')
        : '';
      error.message = `OpenCode HTTP ${method} ${target.origin}${target.pathname} failed: ${nestedErrors || error.code || error.message || error.name}`;
      reject(error);
    });
    request.once('close', () => signal?.removeEventListener('abort', abort));
    if (body !== undefined) request.write(body);
    request.end();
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

    // Connect to the user's already-running `opencode service`; never launch
    // another server (which would have a different port and generated password).
    const { stdout } = await execFile(binary, ['service', 'status'], {
      cwd: os.homedir(),
      env: process.env,
      windowsHide: true,
      timeout: 5000,
      maxBuffer: 16 * 1024
    });
    const baseUrl = stdout.trim().split(/\r?\n/).find(line => /^https?:\/\//i.test(line))?.replace(/\/+$/, '');
    if (!baseUrl) {
      throw new Error('The OpenCode background service is not running. Start it with `opencode service start`.');
    }

    const configRoot = process.env.XDG_CONFIG_HOME ||
      (process.platform === 'win32'
        ? (process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'))
        : path.join(os.homedir(), '.config'));
    const serviceConfigPath = path.join(configRoot, 'opencode', 'service.json');
    let password = process.env.OPENCODE_PASSWORD || process.env.OPENCODE_SERVER_PASSWORD || '';
    if (!password) {
      try {
        const serviceConfig = JSON.parse(await fs.promises.readFile(serviceConfigPath, 'utf8'));
        password = typeof serviceConfig.password === 'string' ? serviceConfig.password : '';
      } catch (_) {
        // A passwordless service can still be used; /api/info verifies access below.
      }
    }

    const server = { baseUrl, password };
    const response = await directRequest(`${baseUrl}/api/info`, {
      headers: getAuthHeader(password),
      signal: AbortSignal.timeout(2500)
    });
    if (response.status === 401) {
      throw new Error(`OpenCode service authentication failed. Check ${serviceConfigPath} or OPENCODE_PASSWORD.`);
    }
    if (!response.ok) {
      throw new Error(`OpenCode service returned HTTP ${response.status} at ${baseUrl}.`);
    }
    await response.text();
    return server;
  })().catch(error => {
    serverPromise = null;
    throw error;
  });

  return serverPromise;
}

async function apiRequest(server, pathname, { method = 'GET', body, signal } = {}) {
  const response = await directRequest(`${server.baseUrl}${pathname}`, {
    method,
    headers: {
      ...getAuthHeader(server.password),
      ...(body !== undefined ? {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(JSON.stringify(body))
      } : {})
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
  const response = await directRequest(`${server.baseUrl}/api/event`, {
    headers: {
      ...getAuthHeader(server.password),
      Accept: 'text/event-stream'
    },
    signal
  });
  if (!response.ok || !response.body) {
    throw new Error(`Could not subscribe to OpenCode events (HTTP ${response.status}).`);
  }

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
    for await (const value of response.body) {
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() || '';
      for (const line of lines) {
        if (handleLine(line)) {
          response.body.destroy();
          return fullText;
        }
      }
    }
  } finally {
    response.body.destroy();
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
  // The OpenCode service is owned by the user; only discard our cached handle.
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
