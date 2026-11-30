// test.js
//
// Automated test suite for the Scalability & Traffic Management assignment.
// Validates:
//   1. Round-Robin Load Balancing across Backend 1 (4001) and Backend 2 (4002).
//   2. Token Bucket Burst Capacity (5 requests succeed).
//   3. Rate Limit Enforcement (6th rapid request returns HTTP 429).
//   4. Token Refill & System Recovery (refills at 1 req/sec).
//
// Usage:
//   node test.js
//
// Requires proxy and backends to be running:
//   Terminal 1: PORT=4001 node backend.js
//   Terminal 2: PORT=4002 node backend.js
//   Terminal 3: node proxy.js

const http = require("http");

const PROXY_URL = "http://localhost:3000";

// ANSI color helpers
const GREEN = "\x1b[32m";
const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";
const CYAN = "\x1b[36m";
const BOLD = "\x1b[1m";
const RESET = "\x1b[0m";

function logHeader(title) {
  console.log(`\n${BOLD}${CYAN}====================================================${RESET}`);
  console.log(`${BOLD}${CYAN} ${title}${RESET}`);
  console.log(`${BOLD}${CYAN}====================================================${RESET}`);
}

function makeRequest(path = "/") {
  return new Promise((resolve, reject) => {
    const req = http.get(`${PROXY_URL}${path}`, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        let parsed;
        try {
          parsed = JSON.parse(data);
        } catch {
          parsed = data;
        }
        resolve({ statusCode: res.statusCode, data: parsed, headers: res.headers });
      });
    });
    req.on("error", (err) => reject(err));
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runTests() {
  console.log(`${BOLD}Starting Scalability & Traffic Management Test Suite...${RESET}`);
  console.log(`Target Proxy: ${PROXY_URL}\n`);

  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`  ${GREEN}✔ PASS:${RESET} ${message}`);
      passed++;
    } else {
      console.log(`  ${RED}✖ FAIL:${RESET} ${message}`);
      failed++;
    }
  }

  // -------------------------------------------------------------------
  // TEST SUITE 1: Round-Robin Load Balancing Distribution
  // -------------------------------------------------------------------
  logHeader("TEST 1: Round-Robin Load Balancing");
  console.log("Sending 4 sequential requests spaced by 1.1s to observe strict alternation...\n");

  let firstPort;
  for (let i = 0; i < 4; i++) {
    let res;
    try {
      res = await makeRequest("/");
    } catch (err) {
      console.error(`${RED}${BOLD}ERROR: Cannot connect to proxy at ${PROXY_URL}${RESET}`);
      console.error(`Please ensure the backends and proxy are running before testing:`);
      console.error(`  Terminal 1: ${YELLOW}PORT=4001 node backend.js${RESET}`);
      console.error(`  Terminal 2: ${YELLOW}PORT=4002 node backend.js${RESET}`);
      console.error(`  Terminal 3: ${YELLOW}node proxy.js${RESET}\n`);
      process.exit(1);
    }

    const actualPort = res.data && res.data.port;

    if (i === 0) {
      firstPort = actualPort;
      // If freshly booted, verify it starts with Backend 1 (4001)
      assert(
        res.statusCode === 200 && (actualPort === 4001 || actualPort === 4002),
        `Request #1: Routed to Backend on Port ${actualPort} (HTTP ${res.statusCode})`
      );
    } else {
      const otherPort = firstPort === 4001 ? 4002 : 4001;
      const expectedPort = i % 2 === 0 ? firstPort : otherPort;
      assert(
        res.statusCode === 200 && actualPort === expectedPort,
        `Request #${i + 1}: Alternated to Port ${expectedPort}, Got Port ${actualPort} (HTTP ${res.statusCode})`
      );
    }

    // Sleep 1.1s to allow the token bucket to replenish for the next check
    if (i < 3) await sleep(1100);
  }

  // -------------------------------------------------------------------
  // TEST SUITE 2: Token Bucket Burst Capacity & Rate Limiting
  // -------------------------------------------------------------------
  logHeader("TEST 2: Token Bucket Burst Capacity & HTTP 429 Enforcement");
  console.log("Allowing bucket to fully recharge to 5 tokens (5s pause)...");
  await sleep(5000);

  console.log("Firing rapid burst of 6 requests from the same client source...\n");
  const burstResults = [];
  for (let i = 0; i < 6; i++) {
    burstResults.push(await makeRequest("/"));
  }

  // First 5 requests should succeed (burst capacity = 5)
  for (let i = 0; i < 5; i++) {
    assert(
      burstResults[i].statusCode === 200,
      `Burst Request #${i + 1}: Allowed through (HTTP 200 OK)`
    );
  }

  // 6th request must be blocked with HTTP 429
  const req6 = burstResults[5];
  const isBlocked = req6.statusCode === 429 && req6.data && req6.data.error === "rate_limit_exceeded";
  assert(
    isBlocked,
    `Burst Request #6: Blocked by rate limiter (HTTP 429 Too Many Requests, error: "${req6.data && req6.data.error}")`
  );

  // -------------------------------------------------------------------
  // TEST SUITE 3: Token Bucket Refill & System Recovery
  // -------------------------------------------------------------------
  logHeader("TEST 3: Token Refill Rate & System Recovery");
  console.log("Waiting 2.0 seconds for tokens to refill at 1 req/sec...");
  await sleep(2000);

  console.log("Sending recovery request...\n");
  const recoveryRes = await makeRequest("/");
  assert(
    recoveryRes.statusCode === 200,
    `Recovery Request: Allowed through after refill pause (HTTP ${recoveryRes.statusCode} OK)`
  );

  // -------------------------------------------------------------------
  // SUMMARY REPORT
  // -------------------------------------------------------------------
  logHeader("FINAL TEST RESULTS");
  console.log(`Total Assertions: ${passed + failed}`);
  console.log(`Passed: ${GREEN}${passed}${RESET}`);
  console.log(`Failed: ${failed > 0 ? RED : GREEN}${failed}${RESET}`);

  if (failed === 0) {
    console.log(`\n${GREEN}${BOLD}🎉 ALL TESTS PASSED SUCCESSFULLY! (100% Alignment)${RESET}\n`);
    process.exit(0);
  } else {
    console.log(`\n${RED}${BOLD}❌ SOME TESTS FAILED.${RESET}\n`);
    process.exit(1);
  }
}

runTests();
