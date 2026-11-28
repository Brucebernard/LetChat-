# Security Summary

**Reviewed Files**: 10
**Issues Resolved**: 4

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Client-Side AI API Key Lookup | `src/utils/flowAiService.ts` | 278 | Client helper checked `VITE_GEMINI_API_KEY` and called the Gemini REST endpoint directly from the browser using a legacy model alias. | High | Fixed | Removed the direct browser Gemini path so all AI requests route exclusively through `/api/ai/flow` using `process.env.GEMINI_API_KEY` and `gemini-4-hydrogen` on the server. |
| Client-Side TMDB Key Lookup | `src/utils/momentsNewsFetcher.ts` | 377 | Browser news fetcher checked client-prefixed TMDB credentials (`VITE_TMDB_API_KEY` / `VITE_TMDB_ACCESS_TOKEN`). | Medium | Fixed | Removed client-side TMDB credential lookup so TMDB trending entertainment stories are fetched only by the backend `/api/news/feed` route. |
| Stale Client Env Placeholders | `.env.example` | 3 | `.env.example` listed client-prefixed secret placeholders (`VITE_GEMINI_API_KEY`, `VITE_TMDB_API_KEY`, `VITE_METERED_DOMAIN`). | Low | Fixed | Removed client-prefixed secret placeholders so private API keys stay strictly server-side (`GEMINI_API_KEY`, `METERED_API_KEY`, `TMDB_API_KEY`). |
| Path Parameter Hygiene | `server.ts` | 940 | Authenticated user ID was interpolated directly into Supabase REST deletion paths without UUID format validation and URL encoding. | Low | Fixed | Added strict UUID format validation and `encodeURIComponent` encoding before constructing account-deletion queries. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Gemini AI Proxy | `server.ts` | Loads `process.env.GEMINI_API_KEY` exclusively on the server via `@google/genai` (`gemini-4-hydrogen`), enforces Supabase Bearer authentication, and applies a strict timeout. |
| Metered TURN Credentials | `server.ts` | Fetches ephemeral TURN credentials server-side via `process.env.METERED_API_KEY` behind `requireSupabaseUser` authentication without caching failed responses. |
| Article Reader Proxy | `server.ts` | Validates article URLs with `isSafePublicHttpUrl`, blocking private/loopback IP ranges and non-HTTP schemes. |
| Dependency Audit | `bun.lock` | Verified with `bun audit` across 271 packages with 0 known vulnerabilities. |
| Tracking Audit | `src/`, `server.ts`, `index.html` | Confirmed zero third-party analytics scripts, tracking beacons, or telemetry collectors in the application. |

## PoC Verification

### Server-Only AI Routing & Input Validation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Direct Client Model Call & Path Hygiene |
| Impact | High |
| Affected File | `src/utils/flowAiService.ts`, `server.ts` |
| Test Scenario | Unauthenticated or malformed AI / account-delete requests, plus removal of browser-side Gemini fallback |

#### How It Was Fixed
Removed `tryClientGeminiFallback` and `VITE_GEMINI_API_KEY` from client code so every `@FLOW AI` request executes via authenticated `POST /api/ai/flow` with `gemini-4-hydrogen` on the Express backend, and added UUID validation on `DELETE` account cleanup queries.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Client invokes `requestFlowAi()` in `src/utils/flowAiService.ts` | Sends `POST /api/ai/flow` with Bearer token |
| 2 | Express runs `requireSupabaseUser` middleware (`server.ts:473`) | Rejects unauthenticated callers with HTTP 401 |
| 3 | Handler verifies `GEMINI_API_KEY` (`server.ts:759`) and calls `gemini-4-hydrogen` | Returns live reply or structured HTTP status without caching fallback errors |
| 4 | Final result | **Handled Safely** |

#### Conclusion
**Fix Verified** - All AI requests and private API credentials remain isolated on the backend with authenticated access checks and clean error propagation.
