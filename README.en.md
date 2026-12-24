# dsh-reply-suggestion

[简体中文](README.md) | **English**

Adds a few context-aware **next-reply suggestions** to DeepSeek Harness's composer. After the assistant finishes a turn, short suggested replies appear as the input placeholder; switch between them with `Alt+↑` / `Alt+↓`, press `Tab` to accept the current one into the draft, then edit or send it your way.

<table>
  <tr>
    <td align="center"><img src="assets/screenshots/01-suggestion-placeholder.png" width="280" alt="After the assistant replies, the empty composer shows the suggestion 好的 with a Tab keycap"><br><sub>1. Suggestion appears after the turn completes</sub></td>
    <td align="center"><img src="assets/screenshots/02-free-typing.png" width="280" alt="The user types freely and the suggestion hides itself"><br><sub>2. Type freely; the suggestion gets out of the way</sub></td>
    <td align="center"><img src="assets/screenshots/03-tab-fills-draft.png" width="280" alt="After pressing Tab, 好的 becomes an editable draft in the composer"><br><sub>3. Tab accepts it as an editable draft</sub></td>
  </tr>
</table>

> Screenshots come from the real desktop DSH Web UI. Only the central test conversation and composer are kept; the sidebar, account, workspace paths, model and permission details have been cropped out. They show the single-candidate v0.1.x UI; since v0.3 the default view also shows a `1/3` count and an `Alt ↕` hint, and acceptance is unchanged.

## What it does

- After a main-session assistant turn completes **normally**, if the composer is empty, it shows a short suggested next reply in place of the native placeholder, with a `Tab` keycap. Each turn requests up to **3 distinct candidates** by default (`count` accepts 1–5); when more than one is available, a `current/total` counter and an `Alt ↕` hint are shown as well.
- While the suggestion is visible, press `Alt+↓` / `Alt+↑` to cycle through candidates; `Tab` always accepts the **currently displayed** one. Switching candidates never writes to the draft or sends anything.
- The suggestion is **never sent automatically and is not written to the draft**. You can still click the composer and type whatever you want.
- As soon as you start typing, attach a file, or the composer needs its native placeholder (for example a running status or slash-command hints), the suggestion yields automatically.
- When the suggestion is visible, focus is in that composer input, and you press plain `Tab`, the suggestion is inserted as plain text and becomes an editable draft. **You remain in control of sending.**

## Install

Requires DeepSeek Harness `>= 0.2.1-rc.2` and a desktop or browser Web conversation UI. Verified on DSH `0.2.1-rc.2` desktop.

### npm (recommended)

The plugin is published on npm ([dsh-reply-suggestion](https://www.npmjs.com/package/dsh-reply-suggestion)); in mainland China the default npmmirror registry is used, so no GitHub access is needed:

- Desktop app: open **Plugins → Add plugin**, enter `dsh-reply-suggestion` in the package/source field, choose **Install**, then **Enable now** (or switch it on in the installed plugin card and refresh if prompted).
- CLI-managed profile:

```powershell
dsh plugin --profile <profile> add dsh-reply-suggestion
```

If a stale version is resolved from cache, pin the version explicitly: `dsh-reply-suggestion@0.3.0`.

### Desktop app (local tgz fallback)

The desktop app exclusively manages its Electron `desktop` profile, so an external `dsh plugin` command cannot install into it. If npm is unavailable, install from the `.tgz` in the in-app Plugins page:

1. Download `dsh-reply-suggestion-0.3.0.tgz` from [Releases](https://github.com/w6022511/dsh-reply-suggestion/releases) and note its absolute path (for example `C:\Users\you\Downloads\dsh-reply-suggestion-0.3.0.tgz`).
2. Open **Plugins → Add plugin** in the sidebar and paste the absolute path of the `.tgz` into the package/source field. The field accepts a package name, Git address, tarball, or absolute local path.
3. Choose **Install**, then choose **Enable now** when it finishes. If it is not enabled yet, switch `dsh-reply-suggestion` on in the installed plugin card and refresh the page if prompted.
4. To upgrade, uninstall the old version from the Plugins page first, then install the new `.tgz` as above. To uninstall, remove the plugin from the Plugins page.

### CLI-managed profiles (non-desktop)

Use the CLI only when the profile is managed by the CLI or by your own Web server, and name the profile explicitly:

```powershell
dsh plugin --profile <profile> add ./dsh-reply-suggestion-0.3.0.tgz
```

Do not run `dsh plugin --profile desktop add ...` against the Electron desktop app's `desktop` profile: DSH rejects it with `profile "desktop" is managed exclusively by the Electron application`. If you use only the desktop app, follow the section above.

### Build from source

```powershell
git clone https://github.com/w6022511/dsh-reply-suggestion.git
cd dsh-reply-suggestion
npm pack
```

Then install the generated `dsh-reply-suggestion-0.3.0.tgz`: on desktop, paste its absolute path into **Plugins → Add plugin**; for a CLI-managed profile, run `dsh plugin --profile <profile> add ./dsh-reply-suggestion-0.3.0.tgz`. After installation, confirm the plugin is enabled and the composer works normally.

## Usage

1. Send an ordinary message in a main session and wait for the assistant to finish its answer.
2. With an empty composer, a suggestion such as `好的` appears at the placeholder position with a `Tab` keycap; with multiple candidates there is also a `1/3` counter and an `Alt ↕` hint on the right.
3. Click the composer and type: the suggestion disappears and your input is unaffected.
4. If the suggestion is still visible and there are multiple candidates, press `Alt+↓` or `Alt+↑` until the counter shows the one you want (for example `2/3`).
5. Press `Tab`: the currently displayed suggestion becomes the draft, with normal editing and cursor behavior. Keep editing and send when you are ready.
6. If no suggestion appears, the turn may have produced no usable text, the composer may need its native placeholder for another state, or the model route may be temporarily unavailable. In that case the native placeholder stays in place and the plugin falls back silently.

`Shift+Tab`, `Tab` with `Ctrl` / `Alt` / `Meta`, and `Tab` during IME composition are never intercepted. Without a visible suggestion, `Tab` behaves exactly as DSH normally does. Only while a suggestion is visible, focus is in the matching composer and more than one candidate exists, are plain `Alt+↑` / `Alt+↓` (without `Shift`/`Ctrl`/`Meta`) used to switch candidates; single-candidate turns never intercept arrow keys. Each session keeps one batch after a turn (up to 5 candidates); a new turn or session disposal clears it and resets to the first candidate.

## Configuration

Every option has a default, so the plugin works without any configuration. To change behavior, set the plugin's `config` field in the profile config layer and override any of these. The plugin uses its own standard-schema validation (no `@deepseek-ai/schemastery` dependency), so the Plugins page does not render a visual settings form for it; configuration lives in the config layer only.

| Key | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | `false` registers no route and makes no model call at all. |
| `provider` / `model` | empty | Fixed route for suggestion requests. **Both must be set** to take effect; with only one set, the turn's own session route is reused. |
| `count` | `3` | Candidates requested per turn, 1–5. If the model returns fewer usable lines than `count`, they are shown as-is; no follow-up request is made to fill the batch. |
| `maxChars` | `80` | Maximum characters per suggestion (Unicode code points); longer text is clipped with `…`. Hard cap 200. |
| `maxTokens` | `320` | Generation cap for one suggestion request (multiple candidates need multiple lines). |
| `temperature` | `0.3` | Temperature of the suggestion request, 0–1.5. |
| `timeoutMs` | `25000` | Per-request timeout in milliseconds, 3000–120000. |
| `retry` | `1` | Retries after a failure or unusable result, 0–2; `0` means a single request. |
| `dedupe` | `true` | Deduplicates within the batch by normalized text; also rejects candidates that repeat recently shown ones (last 10 texts are remembered across turns) or the user's own recent message. Rejected candidates are dropped; if all are duplicates the attempt counts as a failure and consumes a retry. |
| `language` | `auto` | Candidate language: `auto` follows the main language of the user's recent messages, `zh` forces Simplified Chinese, `en` forces English. Other values fall back to `auto`. |
| `instructions` | empty | Extra preference prompt (up to 300 characters, clipped by code points). Affects only content, tone and style of candidates, not the count or formatting rules. |

Configuration is **lenient**: out-of-range numbers are clamped and rounded, values of the wrong type fall back to the default, booleans also accept `1/0`, `yes/no`, `on/off`, and `language` is case-insensitive with unknown values falling back to `auto`. `instructions` is trimmed. A typo therefore never blocks plugin loading — the effective values can be compared against the defaults in the plugin log.

```yaml
# profile config layer example (excerpt)
- insert:
    - id: dsh-reply-suggestion
      name: 'dsh-reply-suggestion'
      config:
        count: 3
        language: auto
        instructions: Keep it casual and direct
        maxChars: 40
        retry: 0            # turn retries off when you don't want the extra quota use
        dedupe: true
```

## Privacy and network

- **Never sends automatically:** accepting only fills the draft; the send button is still yours to press.
- **Makes one extra model call:** after each completed assistant turn, the plugin uses DSH Host's `ctx.llm` with the actual provider, model and parameters recorded for that turn to request a batch of up to `count` (default 3) very short candidate suggestions. Recent conversation excerpts are therefore sent to the model provider configured in your DSH, just like a regular chat turn.
- **Bounded input and output:** only genuine user messages and non-empty assistant messages from recent history are used, up to 12 messages; each message keeps at most the last 1,200 characters for a total budget of at most 6,000 characters. The whole batch is generated in one request, defaulting to 320 max tokens, temperature 0.3, a 25-second timeout and at most one retry (all configurable; `retry: 0` means one request per turn; retries happen only when the whole batch has no usable candidate).
- **No new third parties:** no telemetry, analytics, external requests or third-party dependencies. The plugin creates no new session, consumes no conversation turn and does not write back to the session transcript.
- **Suggestions live in memory only:** stored in the Host process per session, up to 5 per batch and 80 Unicode code points each by default, plus the last 10 shown texts for cross-turn dedupe; cleared on Host restart or plugin disposal. The browser receives them over an authenticated same-origin SSE stream.
- **No sensitive text in logs:** plugin logs only record error names or codes, never conversation content, suggested text or model credentials. Repository screenshots are cropped and contain no account, email, path or provider details.

If you do not want the current conversation to generate one more model request, do not install this plugin: its core behavior is reading recent context after each turn and asking the current model for a suggestion. Failures retry at most `retry` times, never in a storm, and never show an error popup.

## How it works

- **Host (`lib/index.js`):** a regular DSH Host entry with `inject = ['webServer', 'llm', 'sessions']`; its config contract lives in `lib/config.js` (standard-schema v1, validated synchronously by Cordis at load time). It listens to `session/event`, triggers on `turn/end` when `reason.kind === 'completed'`, remembers the route from `request/header`, and calls `ctx.llm.prepareCall(route, signal)` plus `call.stream(...)`. `buildSystemPrompt` produces the multi-line prompt from `count` / `language` / `instructions`; one response is parsed by `sanitizeSuggestions`, which cleans each line, dedupes within the batch, clips long lines and keeps at most `count` items. Only when the whole batch has no usable candidate (empty text, or everything repeats cross-turn history / the user's own words) does it retry up to `retry`. `turn/start`, a newer completed turn, or `session/disposed` clears old suggestions and aborts stale generation through the `AbortSignal`; subagent sessions do not trigger it. History excerpts, sanitization, cross-turn dedupe and block-stream collection live in `lib/text.js`, using `block-end` text blocks and ignoring reasoning / tool-call blocks.
- **Transport:** authenticated same-origin `GET /__dsh-reply-suggestion/events` SSE (`auth: 'required'`, reusing DSH auth). New or reconnecting clients receive a full snapshot first, followed by a comment heartbeat every 20 seconds. Each per-session snapshot entry carries `id`, `text` (first candidate) and `alternatives` (the rest); push only, no cross-origin write endpoint.
- **Client (`lib/client.js`):** a hand-written, zero-build IIFE bundle loaded through the platform `window.__ModuleLoader__`, with `inject = ['slots']`. React comes from the platform's `require('react')`, so no framework is bundled. A low-priority `conversation.input.placeholder` slot chain renders the suggestion; a hidden `conversation.input.overlay` probe locates the composer card. Each session remembers the viewed index for the current batch `id` (a new batch resets to item 0); the placeholder subscribes to index changes and re-renders, showing `(index+1)/count` and `Alt ↕` when there is more than one candidate.
- **Keyboard guard:** in the capture phase, only when focus is inside `[data-composer-input]` and that card actually holds this plugin's suggestion for the session. `Tab` requires `event.key === 'Tab'` and no `Shift`/`Alt`/`Ctrl`/`Meta`; it is intercepted and calls `inputActions.setDraft(currentCandidate)`. `Alt+↓` / `Alt+↑` are intercepted only with more than one candidate and without `Shift`/`Ctrl`/`Meta`, cycling the index. Events during IME composition or already `defaultPrevented` are ignored. Accepted suggestions are suppressed in page memory; if `setDraft` throws, both the suppression and the index are rolled back so `Tab` works again once recovered. Plugin disposal cleans up listeners, SSE, slot registrations and in-memory state.

## Compatibility

- Only targets DSH's browser / desktop Web shell. It does not modify DSH core code or prebuilt frontend assets, and does not affect CLI, TUI or other interfaces.
- `engines.dsh` is `>=0.2.1-rc.2`; the actually verified version is `0.2.1-rc.2`. Newer versions with changed slots or session event interfaces may need an update.
- If no reusable model route was recorded for the turn, the provider cannot make the extra call, or generation fails / times out, it silently falls back to the native placeholder.

## Development and tests

Node.js ≥ 20 is only needed for development and tests. The plugin uses DSH's built-in runtime, has **no third-party dependencies**, and needs **no build step**. GitHub Actions (`.github/workflows/test.yml`) runs `npm run check` on Node 20 and 24.

```powershell
npm test        # pure text helpers + Host lifecycle / SSE unit tests
npm run check   # syntax checks + full test suite
npm pack --dry-run
```

Layout:

```text
dsh-reply-suggestion/
├─ package.json              # DSH Bundle manifest: Host entry, Web Client, cordis patch
├─ cordis.patch.yml          # adds the dsh-reply-suggestion loader entry to a profile
├─ lib/
│  ├─ index.js               # Host: session events, model call, memory state, SSE
│  ├─ config.js              # config contract: standard-schema validation + lenient normalization
│  ├─ text.js                # plain-text helpers: sanitize, history excerpt, block stream
│  └─ client.js              # browser IIFE: placeholder slot, Tab acceptance
├─ test/                     # text / config / host test suites (multi-candidate, prompt and SSE cases)
├─ .github/workflows/test.yml # CI: syntax checks and unit tests on Node 20 / 24
├─ locale/                   # plugin-market metadata (Chinese / English)
├─ assets/                   # marketplace icon + sanitized UI screenshots
├─ screenshots.json          # dsh-market detail-page screenshot list
├─ CHANGELOG.md              # release history
├─ README.md / README.en.md  # Chinese default / English docs
└─ LICENSE                   # MIT
```

## License

[MIT](LICENSE) © 2026 wang.y
