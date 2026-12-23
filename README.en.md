# dsh-reply-suggestion

[简体中文](README.md) | **English**

Adds a context-aware **next-reply suggestion** to DeepSeek Harness's composer. After the assistant finishes a turn, a short suggested reply appears as the input placeholder; press `Tab` to accept it into the draft, then edit or send it your way.

<table>
  <tr>
    <td align="center"><img src="assets/screenshots/01-suggestion-placeholder.png" width="280" alt="After the assistant replies, the empty composer shows the suggestion 好的 with a Tab keycap"><br><sub>1. Suggestion appears after the turn completes</sub></td>
    <td align="center"><img src="assets/screenshots/02-free-typing.png" width="280" alt="The user types freely and the suggestion hides itself"><br><sub>2. Type freely; the suggestion gets out of the way</sub></td>
    <td align="center"><img src="assets/screenshots/03-tab-fills-draft.png" width="280" alt="After pressing Tab, 好的 becomes an editable draft in the composer"><br><sub>3. Tab accepts it as an editable draft</sub></td>
  </tr>
</table>

> Screenshots come from the real desktop DSH Web UI. Only the central test conversation and composer are kept; the sidebar, account, workspace paths, model and permission details have been cropped out.

## What it does

- After a main-session assistant turn completes **normally**, if the composer is empty, it shows one short suggested next reply in place of the native placeholder, with a `Tab` keycap.
- The suggestion is **never sent automatically and is not written to the draft**. You can still click the composer and type whatever you want.
- As soon as you start typing, attach a file, or the composer needs its native placeholder (for example a running status or slash-command hints), the suggestion yields automatically.
- When the suggestion is visible, focus is in that composer input, and you press plain `Tab`, the suggestion is inserted as plain text and becomes an editable draft. **You remain in control of sending.**

## Install

Requires DeepSeek Harness `>= 0.2.1-rc.2` and a desktop or browser Web conversation UI. Verified on DSH `0.2.1-rc.2` desktop.

### Desktop app (recommended)

The desktop app exclusively manages its Electron `desktop` profile, so an external `dsh plugin` command cannot install into it. Use the in-app Plugins page instead:

1. Download `dsh-reply-suggestion-0.2.0.tgz` from [Releases](https://github.com/w6022511/dsh-reply-suggestion/releases) and note its absolute path (for example `C:\Users\you\Downloads\dsh-reply-suggestion-0.2.0.tgz`).
2. Open **Plugins → Add plugin** in the sidebar and paste the absolute path of the `.tgz` into the package/source field. The field accepts a package name, Git address, tarball, or absolute local path.
3. Choose **Install**, then choose **Enable now** when it finishes. If it is not enabled yet, switch `dsh-reply-suggestion` on in the installed plugin card and refresh the page if prompted.
4. To upgrade, uninstall the old version from the Plugins page first, then install the new `.tgz` as above. To uninstall, remove the plugin from the Plugins page.

### CLI-managed profiles (non-desktop)

Use the CLI only when the profile is managed by the CLI or by your own Web server, and name the profile explicitly:

```powershell
dsh plugin --profile <profile> add ./dsh-reply-suggestion-0.2.0.tgz
```

Do not run `dsh plugin --profile desktop add ...` against the Electron desktop app's `desktop` profile: DSH rejects it with `profile "desktop" is managed exclusively by the Electron application`. If you use only the desktop app, follow the section above.

### Build from source

```powershell
git clone https://github.com/w6022511/dsh-reply-suggestion.git
cd dsh-reply-suggestion
npm pack
```

Then install the generated `dsh-reply-suggestion-0.2.0.tgz`: on desktop, paste its absolute path into **Plugins → Add plugin**; for a CLI-managed profile, run `dsh plugin --profile <profile> add ./dsh-reply-suggestion-0.2.0.tgz`. After installation, confirm the plugin is enabled and the composer works normally.

## Usage

1. Send an ordinary message in a main session and wait for the assistant to finish its answer.
2. With an empty composer, a suggestion such as `好的` appears at the placeholder position with a `Tab` keycap.
3. Click the composer and type: the suggestion disappears and your input is unaffected.
4. If the suggestion is still visible, press `Tab`: the whole suggestion becomes the draft, with normal editing and cursor behavior. Keep editing and send when you are ready.
5. If no suggestion appears, the turn may have produced no usable text, the composer may need its native placeholder for another state, or the model route may be temporarily unavailable. In that case the native placeholder stays in place and the plugin falls back silently.

`Shift+Tab`, `Tab` with `Ctrl` / `Alt` / `Meta`, and `Tab` during IME composition are never intercepted. Without a visible suggestion, `Tab` behaves exactly as DSH normally does. At most one suggestion is kept per session after a turn; a new turn or session disposal clears it.

## Configuration

Every option has a default, so the plugin works without any configuration. To change behavior, set the plugin's `config` field in the profile config layer and override any of these. The plugin uses its own standard-schema validation (no `@deepseek-ai/schemastery` dependency), so the Plugins page does not render a visual settings form for it; configuration lives in the config layer only.

| Key | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | `false` registers no route and makes no model call at all. |
| `provider` / `model` | empty | Fixed route for suggestion requests. **Both must be set** to take effect; with only one set, the turn's own session route is reused. |
| `maxChars` | `80` | Maximum characters per suggestion (Unicode code points); longer text is clipped with `…`. Hard cap 200. |
| `maxTokens` | `160` | Generation cap for one suggestion request. |
| `temperature` | `0.3` | Temperature of the suggestion request, 0–1.5. |
| `timeoutMs` | `25000` | Per-request timeout in milliseconds, 3000–120000. |
| `retry` | `1` | Retries after a failure or unusable result, 0–2; `0` means a single request. |
| `dedupe` | `true` | Rejects a suggestion that repeats recently shown ones or the user's own recent message; such a result counts as a failure and consumes a retry. |

Configuration is **lenient**: out-of-range numbers are clamped and rounded, values of the wrong type fall back to the default, and booleans also accept `1/0`, `yes/no`, `on/off`. A typo therefore never blocks plugin loading — the effective values can be compared against the defaults in the plugin log.

```yaml
# profile config layer example (excerpt)
- insert:
    - id: dsh-reply-suggestion
      name: 'dsh-reply-suggestion'
      config:
        maxChars: 40
        retry: 0            # turn retries off when you don't want the extra quota use
        dedupe: true
```

## Privacy and network

- **Never sends automatically:** accepting only fills the draft; the send button is still yours to press.
- **Makes one extra model call:** after each completed assistant turn, the plugin uses DSH Host's `ctx.llm` with the actual provider, model and parameters recorded for that turn to request a very short suggestion. Recent conversation excerpts are therefore sent to the model provider configured in your DSH, just like a regular chat turn.
- **Bounded input and output:** only genuine user messages and non-empty assistant messages from recent history are used, up to 12 messages; each message keeps at most the last 1,200 characters for a total budget of at most 6,000 characters; by default output is capped at 160 tokens with a 25-second timeout and at most one retry (all configurable; `retry: 0` means one request per turn).
- **No new third parties:** no telemetry, analytics, external requests or third-party dependencies. The plugin creates no new session, consumes no conversation turn and does not write back to the session transcript.
- **Suggestions live in memory only:** stored in the Host process per session, capped at 80 Unicode code points by default; cleared on Host restart or plugin disposal. The browser receives them over an authenticated same-origin SSE stream.
- **No sensitive text in logs:** plugin logs only record error names or codes, never conversation content, suggested text or model credentials. Repository screenshots are cropped and contain no account, email, path or provider details.

If you do not want the current conversation to generate one more model request, do not install this plugin: its core behavior is reading recent context after each turn and asking the current model for a suggestion. Failures retry at most `retry` times, never in a storm, and never show an error popup.

## How it works

- **Host (`lib/index.js`):** a regular DSH Host entry with `inject = ['webServer', 'llm', 'sessions']`; its config contract lives in `lib/config.js` (standard-schema v1, validated synchronously by Cordis at load time). It listens to `session/event`, triggers on `turn/end` when `reason.kind === 'completed'`, remembers the route from `request/header`, and calls `ctx.llm.prepareCall(route, signal)` plus `call.stream(...)`. `turn/start`, a newer completed turn, or `session/disposed` clears old suggestions and aborts stale generation through the `AbortSignal`; subagent sessions do not trigger it. Text sanitization, history excerpts, cross-turn dedupe and block-stream collection live in `lib/text.js`, using `block-end` text blocks and ignoring reasoning / tool-call blocks.
- **Transport:** authenticated same-origin `GET /__dsh-reply-suggestion/events` SSE (`auth: 'required'`, reusing DSH auth). New or reconnecting clients receive a full snapshot first, followed by a comment heartbeat every 20 seconds. Push only; no cross-origin write endpoint.
- **Client (`lib/client.js`):** a hand-written, zero-build IIFE bundle loaded through the platform `window.__ModuleLoader__`, with `inject = ['slots']`. React comes from the platform's `require('react')`, so no framework is bundled. A low-priority `conversation.input.placeholder` slot chain renders the suggestion; a hidden `conversation.input.overlay` probe locates the composer card.
- **Tab guard:** intercepts only when `event.key === 'Tab'`, no modifiers are held, focus is inside `[data-composer-input]`, and the encounter actually contains this plugin's suggestion for that card. It then calls `inputActions.setDraft(text)`. Accepted suggestions are suppressed in page memory; if `setDraft` throws, the suppression is rolled back so `Tab` works again once recovered. Plugin disposal cleans up listeners, SSE, slot registrations and in-memory state.

## Compatibility

- Only targets DSH's browser / desktop Web shell. It does not modify DSH core code or prebuilt frontend assets, and does not affect CLI, TUI or other interfaces.
- `engines.dsh` is `>=0.2.1-rc.2`; the actually verified version is `0.2.1-rc.2`. Newer versions with changed slots or session event interfaces may need an update.
- If no reusable model route was recorded for the turn, the provider cannot make the extra call, or generation fails / times out, it silently falls back to the native placeholder.

## Development and tests

Node.js ≥ 20 is only needed for development and tests. The plugin uses DSH's built-in runtime, has **no third-party dependencies**, and needs **no build step**.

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
├─ test/                     # text / config / host test suites
├─ locale/                   # plugin-market metadata (Chinese / English)
├─ assets/                   # marketplace icon + sanitized UI screenshots
├─ screenshots.json          # dsh-market detail-page screenshot list
├─ README.md / README.en.md  # Chinese default / English docs
└─ LICENSE                   # MIT
```

## License

[MIT](LICENSE) © 2026 wang.y
