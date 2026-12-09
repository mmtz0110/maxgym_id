function jsonResponse(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function getHeaderValue(headers, name) {
  if (typeof headers?.get === 'function') return headers.get(name);
  const value = headers?.[name.toLowerCase()] ?? headers?.[name];
  return Array.isArray(value) ? value.join(', ') : value;
}

async function readRequestBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body !== 'string') return req.body;
    return JSON.parse(req.body);
  }
  if (typeof req[Symbol.asyncIterator] !== 'function') return undefined;

  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  if (chunks.length === 0) return undefined;
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function createRequest(req, body) {
  return {
    method: String(req.method || '').toUpperCase(),
    headers: {
      get(name) {
        return getHeaderValue(req.headers, name);
      },
    },
    json: async () => body,
  };
}

function createApiHandler(operation) {
  if (typeof operation !== 'function') throw new TypeError('An API operation is required.');

  return async function handleApiRequest(req, res) {
    const method = String(req.method || '').toUpperCase();
    if (method !== 'POST') {
      jsonResponse(res, 405, { error: 'Metode request tidak didukung.' });
      return;
    }

    let body;
    try {
      body = await readRequestBody(req);
    } catch (error) {
      if (error instanceof SyntaxError) {
        jsonResponse(res, 400, { error: 'Format JSON tidak valid.' });
        return;
      }
      console.error('Failed to read Vercel API request body', error);
      jsonResponse(res, 400, { error: 'Isi request tidak dapat dibaca.' });
      return;
    }

    try {
      const result = await operation(createRequest(req, body));
      if (!Number.isInteger(result?.status) || !result.body || typeof result.body !== 'object') {
        throw new TypeError('API operation returned an invalid response.');
      }
      jsonResponse(res, result.status, result.body);
    } catch (error) {
      console.error('Vercel API operation failed', error);
      jsonResponse(res, 500, { error: 'Permintaan API gagal diproses.' });
    }
  };
}

module.exports = { createApiHandler };
