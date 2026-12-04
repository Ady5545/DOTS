# DOTS implementation roadmap

## Product direction

An ongoing personal conversation, not a stack of disposable chat sessions. Give DOTS a task, see the result where you asked for it, and stay in control of what it remembers and what actions it takes.

## 1. Local assistant foundation (implemented)

- One conversation, a mobile-friendly web workspace, editable assistant name.
- Explicit memory with a visible list and removal.
- Durable in-app reminders with date/time forms and simple chat commands. Restart recovery and duplicate prevention.
- Optional server-side OpenAI model; bounded context, readable failures, and no model-controlled actions.
- Automatic checks for local persistence, scheduling, input limits, and model isolation.

Architecture: a dependency-free Node HTTP server, static web client, atomic JSON writes, and separate model and local action paths. Keep the one-person local mode simple; do not make it pretend to be a hosted service.

## 1.1. Keyless intelligence (implemented)

- Wikipedia answers with sources, explicit Search mode and direct factual lookup without a key.
- Optional local Ollama inference for open-ended chat, with web excerpts as a fallback when no model is running.
- Browser-only workspace for static hosting, with explicit limits and browser storage.

## 2. Safe actions and activity

Define a typed registry for product-approved actions. Show the intended target, preview, and effects before external mutations; bind approval to that exact action and log the result. Start with local tasks and read-only file summaries before enabling sending or writing. A model may propose, not approve or directly execute, an action.

Acceptance: tests cover deny-by-default behavior, stale and duplicate approvals, failed actions, and an honest activity timeline.

## 3. Private hosted mode and scheduled work

Introduce account authentication, server-side user isolation, a transactional database with export and deletion, and a durable scheduler separate from the web process. Add time zones, recurrence, and a delivery preference before background automations.

Acceptance: one user cannot read another user's data; recurring jobs remain correct over DST and restarts; retries do not duplicate notifications; scheduled work stops when disabled.

## 4. Opt-in connectors and channels

Add one read-only connector first with least-privilege OAuth, revocation, and source links. Add write actions only through the approval registry. Add channel adapters for web notifications, connected messaging, and voice after routing and privacy rules are testable. Never copy private conversation context into a shared channel by default.

Acceptance: each connector has a permissions review, clear destination preview, disconnect flow, and a verified end-to-end delivery test.

## Development workflow

Use the selected DevForge workflows at each stage: AutoForge for scope and verification, UIForge and screenshot-driven UI for frontend work, and targeted quality checks when introducing actions, credentials, or networking. Verify on the entry point people actually use before claiming a feature works.
