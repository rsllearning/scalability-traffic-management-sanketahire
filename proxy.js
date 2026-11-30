// proxy.js
//
// A skeleton HTTP reverse proxy. The server setup and request-forwarding
// plumbing below is already done for you. You need to implement:
//
//   1. pickBackend()        - round-robin backend selection
//   2. isAllowed(clientId)  - token bucket rate limiting
//        - burst capacity: 5 requests (bucket starts full, max capacity 5)
//        - refill rate: 1 request/second
//
// This starter kit is provided in Node.js (built-in http module only,
// nothing to install). If you'd rather use a different language/runtime
// (Python, Go, Java, etc.), that's fine too — build your own equivalent
// from scratch and proceed with the same task and deliverables described
// in the assignment.
//
// Run two backend instances first (in separate terminals):
//   PORT=4001 node backend.js
//   PORT=4002 node backend.js
//
// Then run this proxy:
//   node proxy.js
//
// And send it traffic:
//   curl http://localhost:3000/
//   for i in $(seq 1 20); do curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/; done

const http = require("http");

const PROXY_PORT = 3000;

const BACKENDS = ["http://localhost:4001", "http://localhost:4002"];

// ---------------------------------------------------------------------
// Round-robin backend selection
// ---------------------------------------------------------------------
let currentBackendIndex = 0;

/**
 * Selects the next backend instance using round-robin scheduling.
 * Starts with Backend 1 (index 0) on the first request and cycles
 * sequentially through all configured backends.
 *
 * @returns {string} The base URL of the selected backend instance.
 */
function pickBackend() {
  if (!BACKENDS || BACKENDS.length === 0) {
    throw new Error("No backend servers configured in BACKENDS pool");
  }

  const backend = BACKENDS[currentBackendIndex];
  currentBackendIndex = (currentBackendIndex + 1) % BACKENDS.length;
  return backend;
}

// ---------------------------------------------------------------------
// Token bucket rate limiting configuration & state
// ---------------------------------------------------------------------
const BUCKET_CAPACITY = 5;
const REFILL_RATE_PER_SECOND = 1;

/**
 * In-memory state tracking per client.
 * Maps clientId -> { tokens: number, lastRefillTime: number }
 */
const clientBuckets = new Map();

/**
 * Decides whether a request from a given client should be allowed
 * using the continuous-time Token Bucket algorithm.
 *
 * Requirements:
 * - Burst capacity: 5 requests per client (each client's bucket starts full
 *   with 5 tokens; max capacity is also 5).
 * - Refill rate: 1 request/second (fractional refill based on elapsed time).
 *
 * @param {string} clientId - Unique client identifier (e.g., client IP).
 * @returns {boolean} True if the request is allowed, false if rate limited.
 */
function isAllowed(clientId) {
  const now = Date.now();

  let bucket = clientBuckets.get(clientId);

  if (!bucket) {
    // New client: bucket starts full with 5 tokens
    bucket = {
      tokens: BUCKET_CAPACITY,
      lastRefillTime: now,
    };
    clientBuckets.set(clientId, bucket);
  } else {
    // Refill tokens proportionally based on elapsed time
    const elapsedSeconds = (now - bucket.lastRefillTime) / 1000;
    const tokensToAdd = elapsedSeconds * REFILL_RATE_PER_SECOND;

    if (tokensToAdd > 0) {
      bucket.tokens = Math.min(BUCKET_CAPACITY, bucket.tokens + tokensToAdd);
      bucket.lastRefillTime = now;
    }
  }

  // Consume 1 token if available
  if (bucket.tokens >= 1) {
    bucket.tokens -= 1;
    return true;
  }

  // Insufficient tokens -> reject request (triggers HTTP 429)
  return false;
}

// ---------------------------------------------------------------------
// Request handling / forwarding — this part is done for you.
// ---------------------------------------------------------------------

function getClientId(req) {
  // Good enough for local testing. In a real system you might use an
  // API key or authenticated user ID instead of IP.
  return req.socket.remoteAddress || "unknown";
}

function forwardRequest(targetBaseUrl, req, res) {
  const target = new URL(req.url, targetBaseUrl);

  const proxyReq = http.request(
    {
      hostname: target.hostname,
      port: target.port,
      path: target.pathname + target.search,
      method: req.method,
      headers: req.headers,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode, proxyRes.headers);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on("error", (err) => {
    console.error(`Error forwarding to ${targetBaseUrl}:`, err.message);
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "bad_gateway", detail: err.message }));
    }
  });

  req.pipe(proxyReq);
}

const server = http.createServer((req, res) => {
  const clientId = getClientId(req);

  let allowed;
  try {
    allowed = isAllowed(clientId);
  } catch (err) {
    // isAllowed() not implemented yet — surface it clearly instead of
    // silently proxying every request.
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: err.message }));
    return;
  }

  if (!allowed) {
    res.writeHead(429, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "rate_limit_exceeded" }));
    return;
  }

  let backend;
  try {
    backend = pickBackend();
  } catch (err) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: err.message }));
    return;
  }

  console.log(`[proxy] ${req.method} ${req.url} -> ${backend} (client: ${clientId})`);
  forwardRequest(backend, req, res);
});

server.listen(PROXY_PORT, () => {
  console.log(`Proxy listening on http://localhost:${PROXY_PORT}`);
  console.log(`Forwarding to: ${BACKENDS.join(", ")}`);
});
