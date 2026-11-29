# Sliding Session Renewal with Absolute Max Lifetime

To prevent active receptionists and customers from losing in-progress form or slot selections when the 1-hour access JWT expires, we extend active sessions using a **sliding session** endpoint (`POST /api/v1/auth/extend-session`) bounded by an absolute maximum session lifetime (`SESSION_MAX_LIFETIME`, defaulting to `12h`), while preserving `localStorage` storage and server-side `tokenVersion` revocation (`CWB-77`).

## Status

Accepted (2026-11-29)

## Context

- `JWT_EXPIRES_IN` defaults to `1h`, and any expired token triggers an immediate `401` logout and redirect to `/login`, discarding unsaved guest booking, cancellation, refund, or slot-selection input.
- The codebase enforces immediate revocation on password change/reset, "log out everywhere", account lock (`CWB-79`), and account deletion (`CWB-88`) via uncached primary-key checks against `users.token_version`, `locked_at`, and `deleted_at`.
- Multi-tab sessions share `localStorage` (`cospace.accessToken`) and synchronize through `StorageEvent`.

## Considered Options

1. **Rotating Refresh Tokens in Database**: Introduce a `refresh_tokens` table storing SHA-256 hashes, rotate refresh tokens on each renewal, and detect reuse. Deferred because it requires a new Prisma schema migration and careful cross-tab lock/grace-window coordination to prevent concurrent browser tabs from racing on a single-use refresh token and logging each other out.
2. **Sliding Session with Signed Session Bounds (`sa`, `mse`)**: Keep a single HS256 JWT in `localStorage` carrying `sa` (session start unix seconds) and `mse` (absolute max expiry = `sa + SESSION_MAX_LIFETIME`). `POST /api/v1/auth/extend-session` verifies the current JWT, re-checks `token_version`, `locked_at`, and `deleted_at` in MySQL, enforces `now < mse`, and issues a fresh JWT with `expiresIn = min(JWT_EXPIRES_IN, mse - now)`. **Accepted.**

## Consequences

- Zero Prisma schema migrations; all existing `CWB-77` / `CWB-79` / `CWB-88` revocation guarantees remain intact and apply equally to session renewal.
- Concurrent browser tabs can safely renew or receive the renewed token via `StorageEvent` without false-positive token-reuse lockouts.
- Every login or password change establishes a fresh `sa`/`mse` window (default max `12h`, covering a full reception shift), after which re-authentication is required.
- Client performs throttled silent renewal on user activity within the final 15 minutes and opens a keyboard-accessible warning dialog 5 minutes before expiry when idle or approaching the absolute cap.
