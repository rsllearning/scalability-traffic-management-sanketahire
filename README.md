# Scalability & Traffic Management: HTTP Reverse Proxy

**Author:** Sanket Ahire

[![Node.js](https://img.shields.io/badge/Node.js-16%2B-green.svg)](https://nodejs.org/)
[![Status](https://img.shields.io/badge/Status-Complete-success.svg)]()
[![Tests](https://img.shields.io/badge/Tests-11%2F11%20Passed-brightgreen.svg)]()
[![License](https://img.shields.io/badge/License-MIT-blue.svg)]()

A lightweight, zero-dependency **Layer-7 HTTP Reverse Proxy** built in native Node.js. This system demonstrates two core distributed systems patterns covered in the **Scalability & Traffic Management** training:

1. **Round-Robin Load Balancing (`pickBackend`)**: Evenly distributes incoming requests across multiple backend instances with strict cyclic alternation.
2. **Token Bucket Rate Limiting (`isAllowed`)**: Enforces per-client traffic limits allowing controlled bursts up to 5 requests while capping sustained throughput at 1 request/second and returning `HTTP 429 Too Many Requests` when exhausted.

---

## Architecture Overview

The reverse proxy sits between clients and a pool of stateless backend instances, terminating client HTTP connections, applying rate-limiting policies at the edge, and forwarding permitted traffic to backend instances.

```mermaid
flowchart TD
    Client["Client (curl / test.js / Browser)"]
    Proxy["HTTP Reverse Proxy (Port 3000)<br/>• Token Bucket Rate Limiter<br/>• Round-Robin Load Balancer"]
    Backend1["Backend Instance 1 (Port 4001)"]
    Backend2["Backend Instance 2 (Port 4002)"]

    Client --> Proxy
    Proxy -->|Odd Requests: 1, 3, 5...| Backend1
    Proxy -->|Even Requests: 2, 4, 6...| Backend2
    Proxy -.->|Blocked: HTTP 429 Too Many Requests| Client
```

### Topology Summary

| Component | Port / Address | Role |
| :--- | :--- | :--- |
| **Reverse Proxy** | `http://localhost:3000` | Ingress gateway, client rate limiter, and L7 load balancer |
| **Backend Instance 1** | `http://localhost:4001` | Application server handling odd-numbered requests (1, 3, 5...) |
| **Backend Instance 2** | `http://localhost:4002` | Application server handling even-numbered requests (2, 4, 6...) |

---

## Core Algorithms & Implementation

### 1. Round-Robin Load Balancing (`pickBackend()`)
* **Behavior:** Selects the backend server for each incoming request in strict sequential order:
  $$\text{Backend 1 (4001)} \longrightarrow \text{Backend 2 (4002)} \longrightarrow \text{Backend 1 (4001)} \longrightarrow \text{Backend 2 (4002)} \dots$$
* **First-Request Requirement:** Starts strictly with **Backend 1** (`BACKENDS[0]`) on the first request.
* **Bounded Modulo Indexing:** Advances the pointer using `currentBackendIndex = (currentBackendIndex + 1) % BACKENDS.length`, guaranteeing that the index strictly alternates between `0` and `1` without integer overflow risks.
* **Defensive Guard:** Validates that the `BACKENDS` array is populated and non-empty.

```javascript
let currentBackendIndex = 0;

function pickBackend() {
  if (!BACKENDS || BACKENDS.length === 0) {
    throw new Error("No backend servers configured in BACKENDS pool");
  }

  const backend = BACKENDS[currentBackendIndex];
  currentBackendIndex = (currentBackendIndex + 1) % BACKENDS.length;
  return backend;
}
```

---

### 2. Token Bucket Rate Limiting (`isAllowed(clientId)`)
* **Behavior:** Evaluates requests on a per-client basis (keyed by `clientId` derived from client IP) to protect downstream backends from being overwhelmed while accommodating legitimate bursts.
* **Burst Capacity ($B = 5$):** Each client's bucket starts **full with 5 tokens**, and the maximum capacity is capped at 5 tokens.
* **Refill Rate ($r = 1\text{ req/sec}$):** Tokens refill continuously based on the exact elapsed millisecond time delta ($\Delta t$):
  $$\text{tokens} = \min\left(B, \text{tokens} + \Delta t \times r\right)$$
* **Enforcement:**
  * When $\ge 1$ token is available: 1 token is consumed and the request is permitted (`true`).
  * When $< 1$ token is available: The request is blocked (`false`), causing the proxy to return:
    ```json
    HTTP/1.1 429 Too Many Requests
    Content-Type: application/json

    {"error": "rate_limit_exceeded"}
    ```

```javascript
const BUCKET_CAPACITY = 5;
const REFILL_RATE_PER_SECOND = 1;
const clientBuckets = new Map();

function isAllowed(clientId) {
  const now = Date.now();
  let bucket = clientBuckets.get(clientId);

  if (!bucket) {
    bucket = { tokens: BUCKET_CAPACITY, lastRefillTime: now };
    clientBuckets.set(clientId, bucket);
  } else {
    const elapsedSeconds = (now - bucket.lastRefillTime) / 1000;
    const tokensToAdd = elapsedSeconds * REFILL_RATE_PER_SECOND;
    if (tokensToAdd > 0) {
      bucket.tokens = Math.min(BUCKET_CAPACITY, bucket.tokens + tokensToAdd);
      bucket.lastRefillTime = now;
    }
  }

  if (bucket.tokens >= 1) {
    bucket.tokens -= 1;
    return true;
  }

  return false;
}
```

---

## Quickstart & Local Setup

### Prerequisites
* [Node.js](https://nodejs.org/) (v16.0.0 or later recommended).
* No third-party packages or `npm install` required — relies solely on built-in Node.js modules (`http`, `url`).

### Running the System
Open three separate terminal windows in the project directory:

```bash
# Terminal 1: Launch Backend Instance 1 (Port 4001)
PORT=4001 node backend.js

# Terminal 2: Launch Backend Instance 2 (Port 4002)
PORT=4002 node backend.js

# Terminal 3: Launch the Reverse Proxy (Port 3000)
node proxy.js
```

---

## Exercising & Testing the Features

### Option A: Automated Test Suite (Recommended)

An automated regression test suite is included in `test.js`. It validates all requirements end-to-end:
1. **Test 1:** Round-robin alternation across both backends.
2. **Test 2:** 5-request burst capacity followed immediately by `HTTP 429` on the 6th request.
3. **Test 3:** Token bucket refill and system recovery after an idle period.

In a 4th terminal, run:

```bash
node test.js
```

#### Expected Automated Test Output
```text
Starting Scalability & Traffic Management Test Suite...
Target Proxy: http://localhost:3000

====================================================
 TEST 1: Round-Robin Load Balancing
====================================================
Sending 4 sequential requests spaced by 1.1s to observe strict alternation...

  ✔ PASS: Request #1: Routed to Backend on Port 4001 (HTTP 200)
  ✔ PASS: Request #2: Alternated to Port 4002, Got Port 4002 (HTTP 200)
  ✔ PASS: Request #3: Alternated to Port 4001, Got Port 4001 (HTTP 200)
  ✔ PASS: Request #4: Alternated to Port 4002, Got Port 4002 (HTTP 200)

====================================================
 TEST 2: Token Bucket Burst Capacity & HTTP 429 Enforcement
====================================================
Allowing bucket to fully recharge to 5 tokens (5s pause)...
Firing rapid burst of 6 requests from the same client source...

  ✔ PASS: Burst Request #1: Allowed through (HTTP 200 OK)
  ✔ PASS: Burst Request #2: Allowed through (HTTP 200 OK)
  ✔ PASS: Burst Request #3: Allowed through (HTTP 200 OK)
  ✔ PASS: Burst Request #4: Allowed through (HTTP 200 OK)
  ✔ PASS: Burst Request #5: Allowed through (HTTP 200 OK)
  ✔ PASS: Burst Request #6: Blocked by rate limiter (HTTP 429 Too Many Requests, error: "rate_limit_exceeded")

====================================================
 TEST 3: Token Refill Rate & System Recovery
====================================================
Waiting 2.0 seconds for tokens to refill at 1 req/sec...
Sending recovery request...

  ✔ PASS: Recovery Request: Allowed through after refill pause (HTTP 200 OK)

====================================================
 FINAL TEST RESULTS
====================================================
Total Assertions: 11
Passed: 11
Failed: 0

🎉 ALL TESTS PASSED SUCCESSFULLY! (100% Alignment)
```

---

### Option B: Manual `curl` Commands

#### 1. Demonstrate Round-Robin Load Balancing
Send requests spaced out by 1.1 seconds so each request consumes 1 replenished token:

```bash
curl http://localhost:3000/ && sleep 1.1 && \
curl http://localhost:3000/ && sleep 1.1 && \
curl http://localhost:3000/ && sleep 1.1 && \
curl http://localhost:3000/
```

**Expected Responses:**
```json
{"message":"hello from backend","port":4001,"timestamp":"..."}
{"message":"hello from backend","port":4002,"timestamp":"..."}
{"message":"hello from backend","port":4001,"timestamp":"..."}
{"message":"hello from backend","port":4002,"timestamp":"..."}
```

#### 2. Demonstrate Token Bucket Burst & HTTP 429 Rate Limiting
Send a rapid burst of 7 requests in sub-second succession from the same client IP:

```bash
for i in {1..7}; do curl -s -w "HTTP %{http_code}\n" http://localhost:3000/; done
```

**Expected Responses:**
```text
{"message":"hello from backend","port":4001,...} HTTP 200
{"message":"hello from backend","port":4002,...} HTTP 200
{"message":"hello from backend","port":4001,...} HTTP 200
{"message":"hello from backend","port":4002,...} HTTP 200
{"message":"hello from backend","port":4001,...} HTTP 200
{"error":"rate_limit_exceeded"} HTTP 429
{"error":"rate_limit_exceeded"} HTTP 429
```

---

## Visual Demonstration Evidence

### Live Multi-Terminal Demonstration
The following screenshot displays all four processes running simultaneously:
* **Top-Left:** Backend 1 (`PORT=4001`) logging incoming traffic.
* **Bottom-Left:** Backend 2 (`PORT=4002`) logging incoming traffic.
* **Top-Right:** Proxy (`PORT=3000`) logging round-robin routing decisions.
* **Bottom-Right:** Client terminal demonstrating round-robin alternation and the 7-request rate-limiting burst returning `HTTP 429`.

![Multi-Terminal Live Demonstration](screenshots/multi-terminal-live-demo.png)

---

### Automated Test Runner Execution
The following screenshot captures the complete execution of `test.js` validating all 11 test assertions:

![Automated Test Suite Output](screenshots/automated-test-suite.png)

---

### Individual Process Logs

<details>
<summary><b>Click to expand individual terminal captures</b></summary>

#### Proxy Routing Terminal
![Proxy Routing Terminal](screenshots/proxy-terminal.png)

#### Backend 1 Terminal (`PORT=4001`)
![Backend 1 Terminal](screenshots/backend-1-terminal.png)

#### Backend 2 Terminal (`PORT=4002`)
![Backend 2 Terminal](screenshots/backend-2-terminal.png)

</details>

---

## Project Structure

```text
scalability-traffic-management-sanketahire/
├── .gitignore             # Standard Node.js & OS ignore rules
├── backend.js             # Reference backend HTTP server
├── proxy.js               # HTTP Reverse Proxy with Round-Robin & Token Bucket
├── test.js                # Zero-dependency automated test runner
├── README.md              # Project documentation and evaluation guide
├── docs/                  # Reference assignment and training documentation
│   ├── Training.Assignment.Scalability & Traffic Management.pdf
│   └── Training.Material.Scalability & Traffic Management.pdf
└── screenshots/           # High-resolution demonstration evidence
    ├── automated-test-suite.png
    ├── backend-1-terminal.png
    ├── backend-2-terminal.png
    ├── multi-terminal-live-demo.png
    └── proxy-terminal.png
```
