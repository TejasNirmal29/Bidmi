# Phase 19 Browser Network Diagnostics — 2026-10-28

## Finding

The earlier `net::ERR_NETWORK_ACCESS_DENIED` was caused by the default command execution boundary blocking Chromium/loopback access, not by an application response or a refused connection from the local app. Direct loopback checks and Playwright launched through the approved host execution boundary succeeded. No firewall, Defender, browser sandbox, proxy, or TLS protection was disabled.

| Check | Result |
|---|---|
| Default-boundary HTTP to `127.0.0.1:5000/api/v1/health` | Socket access denied by execution boundary |
| Default-boundary HTTP to `127.0.0.1:5174` | Socket access denied by execution boundary |
| Approved host-boundary health/frontend checks | API 200; frontend 200 |
| Playwright through approved host boundary | Procurement and spec-isolated suite executions completed |
| Browser launch configuration | Chromium, installed Chrome channel, 15-second launch timeout, trace retained on failure; protections unchanged |
| Local service identity | API/frontend PIDs and executable/command lines matched the guarded service record |

The failing trace pointed to navigation to `http://127.0.0.1:5174/...`; the server returned 200 when queried through the host boundary. This isolates the failure to the execution boundary. Windows firewall rules and Defender state were not inspected or changed.

## Startup compatibility

`scripts/start-local.ps1` uses `Start-Process -Environment`, which is unsupported by Windows PowerShell 5. Running it there failed after the guarded stop with `A parameter cannot be found that matches parameter name 'Environment'`. The unchanged script succeeded under the installed PowerShell 7 `pwsh.exe` runtime. The API and frontend then returned 200 and the marked local PostgreSQL database remained intact.

Use the approved host boundary and PowerShell 7 for local verification. Do not relax browser or OS protections to work around default-boundary loopback denial.
