# Changelog

All notable changes to Agents Away. Versions follow [Semantic Versioning](https://semver.org/); while the
version is 0.x, minor releases may change behaviour or configuration.

## 0.6.3 — 2027-01-01

- Chats load over slow connections (a VPN from far away, weak mobile data), where the Terminal tab worked but the chat
  stayed on "Updating…" or "Can't reach your PC". A chat used to arrive as one big message, which started from zero when
  the connection dropped. It now comes in small parts: opening one shows the newest messages first, catching up shows
  what you missed as it arrives, and what has arrived is kept. On a link with half a second of delay, a chat opens in
  1 second instead of 5; after missing a few hundred messages it's current in 3 seconds instead of 23.
- After missing more than 100 messages the chat starts again at the newest ones; "Show earlier" loads the rest.
- Live updates (chats, terminal screens, the session list) are compressed, and the session list no longer goes to an app
  in the background, so the app uses much less mobile data.
- Fix: "Show earlier" could make the chat jump far from what you were reading.
- Fix: after "Show earlier", a tool call could look unfinished although its result was further down.

## 0.6.2 — 2026-12-30

- OpenCode: the model picker in New session could show no models at all ("Search 0 models…", and no recent models)
  when it happened to ask while OpenCode's model list was still empty — just after it starts, or while it reloads —
  because that empty list was then remembered for five minutes. It now waits briefly for the list and never remembers
  an empty one, so the models show up. The same empty list could also blank the context % for a while; fixed too.

## 0.6.1 — 2026-12-29

- Fix: tapping a picture in the chat could open a different one, when the agent had since written a new picture to the
  same file. The chat now shows each picture as it was when the agent read it, also after the file is gone.

## 0.6.0 — 2026-12-25

- Reviews: an agent can send groups of options (images, sounds, videos, any file) and you tick one or more in each
  group, or "None of these": `agents-away review -g "Menu music" a.ogg b.ogg -g "Hit sound" c.wav d.wav`, or `--pick`
  for a single group. You can tick in the full-screen viewer too, and swiping there stays within the group. Run
  `agents-away skill install` again so your agents learn about it.
- Fix: tapping Approve on an old notification approved a review the agent had already withdrawn, or changed an answer
  already given.
- Fix: reviews over 128 MB failed with a crash. The limit is now 500 MB, with a clear message above it.
- Opening the app after the phone slept shows new messages in a fraction of a second. It used to wait 3 seconds to
  notice a dead connection, or up to 8 for its next retry.
- A saved chat or session list no longer passes for a current one: a label says "Updating…" until the PC has confirmed
  it, then "Up to date", or "Can't reach your PC · last updated …" with a Retry button.
- The "Newest" button says "New messages" when some arrived while you were scrolled up.
- Full-screen images turn into the original by themselves, keeping your zoom, instead of staying a 1600 px copy until
  you tapped "Original quality". Very large ones zoom in further than 6×.
- Videos in a review open in the same full-screen viewer, in original quality: pinch or double-tap to zoom, tap to
  pause, drag the bar to seek, swipe to the next one. Back closes the viewer.
- Reviews: coming back to the app, or any other review changing, no longer restarts what's playing. Starting one
  player pauses the others.
- Reviews: a video shows a still frame and loads when you tap it, so several of them open quickly (needs `ffmpeg` on
  the PC; without it the browser loads their first frames, as before).
- Downloads over 5 MB (was 25 MB) go straight to the browser's downloader instead of through memory first.

## 0.5.2 — 2026-12-24

- Fix: when the service ran without a UTF-8 locale, the session list on the phone stayed empty as soon as anything
  was running in tmux.

## 0.5.1 — 2026-12-24

- Chat: after Claude Code compacts a conversation, its summary shows as a collapsed "Conversation compacted" card
  instead of one very long message of yours.
- OpenCode: switch a session's mode (Build, Plan, or any custom primary agent) from the mode chip in the header
  or the session menu — like pressing Tab in the TUI; it applies from the next message.
- `agents-away attach`: the picker shows each session's name (the one on the phone) next to its tmux name and folder.
- Fix: `agents-away attach` crashed in a terminal without a UTF-8 locale (some SSH logins).

## 0.5.0 — 2026-12-24

- OpenCode: the Terminal tab shows OpenCode's own screen, like the tab of the other agents, instead of "No terminal
  in this session". Text and keys go to it, so its menus (models, commands, …) work from the phone. The PC opens the
  screen in the background while you look at the tab and closes it a minute after you leave; the session isn't
  affected. The shell that was there before is behind the new **Shell** button.

## 0.4.4 — 2026-12-24

- Chat: a message from another Claude Code session shows as a card with the sender's name instead of raw
  `<cross-session-message …>` text in one of your own bubbles. Messages and final reports from subagents get the
  same card, collapsed. Messages that arrive while a session is idle, missing from the chat until now, show too.
- Chat: the tool row for a message Claude sends to another session or a subagent shows what it's about.

## 0.4.3 — 2026-12-24

- Fix: after a Claude Code conversation was moved to the background, its chat, status and context % on the phone
  stopped updating while the terminal kept going. The session now follows the background conversation.

## 0.4.2 — 2026-12-22

- Fix: approval prompts where Claude Code shows a countdown ("will automatically block this request in 0:25")
  couldn't be answered from the phone: every tap said the prompt was already answered.
- Approval cards show a long command in full, in a scrollable box, also when its start has scrolled off the
  terminal; before, only the last few lines appeared. Claude Code's warning about the command ("Dangerous rm
  operation on …") is shown under it, and the card keeps its scroll position when it's redrawn.

## 0.4.1 — 2026-12-21

- Chat: a plan Claude Code writes for review (`~/.claude/plans/…md`, shown in full in its terminal) now appears
  in full in the chat as a Plan card after the Write or Edit, instead of only a collapsed tool row.

## 0.4.0 — 2026-12-13

- Codex sessions: a running `codex` (started through the new `codex` wrapper, so it's in the Agents Away tmux)
  shows up like a Claude Code session — chat, status, model, effort and context %, replies, interrupt and
  answering its approval prompts from the card or the notification. Start new Codex sessions from the phone
  (model, effort and its permission presets) and resume old ones. `agents-away hooks install` adds hooks to
  `~/.codex/hooks.json` for notifications; trust them once with `/hooks` in Codex. `agents-away skill install`
  gives Codex the review skill too (`--codex`).
- ⚙ → This PC → **Agents**: pick which agents New session offers, for starting and resuming — say only Claude
  Code and Codex, or only OpenCode and pi. Running sessions always show. The choice is kept on the PC and applies
  to every paired phone; an agent installed later shows up unless you had narrowed the list.
- Fix: the test suite wrote its sample pi and Claude Code sessions into your real home folder (Bun ignores
  `$HOME` for `os.homedir()`). Agents Away now reads `$HOME` first. Leftovers from earlier runs can be deleted:
  `~/.pi/agent/sessions/--work-app--` and `~/.claude/projects/-work-app`.

## 0.3.8 — 2026-12-12

- Every chat message now has a small copy button at its foot — yours, the agent's replies, slash commands
  and queued messages. It copies the message text (for replies, the original markdown), so there's no more
  long-press selecting on the phone.
- Fix: “Archive session…” in a session's ⋮ menu did nothing — the confirmation sheet closed itself at
  once (the same bug hit “End session…”). Both work from the menu now, archive included its Undo toast;
  sliding a session card on the home list was unaffected.

## 0.3.7 — 2026-12-12

- Questions from Claude Code 2.1.346, which draws them differently, show as question cards again, with
  checkboxes and a Send button. Before, they showed as a plain menu with terminal text in the middle and
  multiple-choice ones couldn't be sent. If a later version changes the screen again, the plain menu shows the
  whole question without the terminal text.
- With the size setting above 100%, a tall card at the bottom of a session (a long question, a long approval)
  no longer slides its first lines under the top bar.
- The session top bar is lower: less padding, and the model, position and effort usually take two lines instead
  of three.

## 0.3.6 — 2026-12-12

- The Android app can now update itself from the PC it's paired with: ⚙ → Android app shows the installed
  version next to the APK this PC hosts and, when that one is newer, offers the download (saved to
  Downloads; open it to install — profiles and sign-ins stay). Works from any recent app build, which
  already carries its version in its User-Agent.

## 0.3.5 — 2026-12-12

- Reviews accept any file format: `agents-away review` is no longer limited to images and videos. Images,
  videos and audio preview as before; everything else (a zip, an APK, a binary, a PDF…) arrives as a
  downloadable item with its original file name.
- Text-like review files (markdown, HTML, plain text, logs) get a **View** button next to Download:
  markdown renders readably, HTML renders in a sandboxed frame (its scripts don't run), and plain text
  shows as-is.
- Downloads show progress: the button counts up the percent while a file is on its way, in the browser
  and in the Android app (install this version's app to get it there).
- `agents-away skill` can install the review skill for pi too (`--pi`, into `~/.pi/agent/skills`), which
  is where pi loads its skills from.

## 0.3.4 — 2026-12-10

- pi: context size, model and thinking level now show for sessions the extension does not cover (headless
  workers, past sessions), read from the transcript and pi's model list.
- Fix: Claude Code's "summary" narration lines (thinking blocks) were missing from the chat; they now show
  as collapsed "Thinking" items.
- Fix: a message Claude Code received mid-turn stayed "queued" on the phone when it was wrapped in
  `<pasted_content>` tags in the transcript.
- Fix: a conversation running in two panes at once (resumed in a second terminal) left one pane stuck on
  "Starting…" forever. Each pane now gets its own card — the earliest process keeps the session id,
  duplicates get `<id>-<pid>` — both showing the shared chat, replies going to their own pane.

## 0.3.3 — 2026-12-06

- Attach any kind of file from the chat, not only images, PDFs and text. Files you sent show in the chat as
  chips you can tap to download again.

## 0.3.2 — 2026-12-04

- Download buttons show a spinner and a "Downloading…" message while the file is on its way, and further taps
  no longer queue extra copies.

## 0.3.1 — 2026-12-04

- Download button in the full-screen image viewer and under every image or video of a review; it saves the
  original file. The Android app saves to Downloads (install this version's app to get it).
- Question card: it fits the phone screen (the questions scroll, header and buttons stay visible), can be
  collapsed to read the chat behind it, has a Cancel button, and works again with newer Claude Code's `│`
  question gutter.
- Terminal tab: pinch to zoom the text, including sizes below 8px.

## 0.3.0 — 2026-11-27

### pi
- [pi](https://pi.dev) sessions appear next to Claude Code and OpenCode ones: follow the chat (messages, tool
  calls, results, thinking), reply, interrupt, see the context %, get a "finished" notification, start new
  sessions (choosing the model and thinking level) and resume old ones. `agents-away hooks install` installs a small pi extension
  (`~/.pi/agent/extensions/agents-away.ts`) and the installer adds a `pi` wrapper that runs it in the
  `agents-away` tmux socket. pi has no permission prompts, so there are no approval cards; subagents and a
  terminal tab aren't supported yet.
- The installer no longer warns about a missing `claude` when `pi` or `opencode` is installed instead; the README now
  presents Claude Code, OpenCode and pi as equal, optional choices.

### Web app
- Every session card and session header now names its agent (Claude, OpenCode or pi) with a badge; before, only
  OpenCode and pi sessions had one. When sessions of more than one agent are running, a filter next to the
  session count (All · Claude · OpenCode · pi) narrows the list; it's remembered per phone.
- Images (in chats and in reviews) can be zoomed: pinch, double-tap or mouse wheel, and drag to pan. This now
  works inside the Android app too, where the browser's own pinch-zoom doesn't reach the viewer.

## 0.2.1 — 2026-11-27

### Fixed
- A PC whose page failed to start (server error, crashed page, script that never ran) left the Android
  app on a blank screen with no header, no way back and no way to switch PCs. The app now shows a
  "not responding" screen with **Retry** and **Switch PC** for server errors, a crashed page, or a page
  that stays blank for 10 seconds.
- The web app shows a message with **Reload** (and **Switch PC** in the Android app) when it can't
  start, and reloads itself after a minute.

## 0.2.0 — 2026-11-20

### Android app
- Optional Android app (APK from GitHub Releases, or built and served by your own PC) for using several PCs: one profile per PC, switch from
  the PC name in the header, launcher shortcuts per PC. Each profile shows that PC's own web app.
- Pairing by scanning or pasting the link from `agents-away pair`, with no CA install: the link now
  carries the CA's fingerprint and the app trusts that CA for that PC only. Pairing a PC over another
  address (LAN, VPN) adds it to the same profile; the app uses whichever answers.
- Notifications over the app's own connection to each PC, with no push service or other app: the PC
  sends its notification events down a WebSocket, and re-sends what's pending after a reconnect.
  **Allow** and **Approve** work from the notification.
- `agents-away apk build|status|remove`: build the Android app on the PC (signed with a key kept in
  `~/.config/agents-away/android`) and offer it on the setup page, with its SHA-256.

### Setup and pairing
- Releases come as three downloads: `server-min` (server and web app), `server-full` (plus the Android app,
  offered by the setup page without building it) and the APK alone, with `SHA256SUMS`.
- Setup page redone for phones: choose **Android app** (no certificate) or **Web app** (certificate), each
  with its own steps marked Required or Recommended; Android/iPhone preselected from the browser.
- `agents-away pair <interface|ip>` makes the QR codes for that address (e.g. `wg0` for a VPN) instead of
  the LAN one, and refuses addresses the HTTPS certificate doesn't cover (saying how to add them).

### Web app and server
- Languages: the phone app in English, Spanish or Brazilian Portuguese, following the phone's language
  or chosen under ⚙ → Appearance (per phone). Notifications and the CLI stay in English.
- `/btw` from the phone: the side answer opens in a modal (read from Claude Code's panel), and closing it
  closes the panel on the PC too.
- Waiting, explained: a pending `Yield` lists what it waits for (running subagents and background
  commands, with how long each has run); `ScheduleWakeup` and `sleep N` show a live countdown.
- **⚙ → This PC → Name** sets the name the Android app shows (default: the hostname).
- The question card shows up when you open a session from a notification after the phone slept.
- Optional update notifications (off by default): `agents-away updates on` checks GitHub once a day for
  a newer release and sends one notification that opens its release page; ⚙ shows it too.

## 0.1.0 — first release

The first public version: a self-hosted phone companion (PWA) for the Claude Code and OpenCode sessions
running on your Linux PC, served over your LAN or VPN.

### Sessions
- Sessions list with status (working / needs you / your turn), pin, mute, rename; swipe a card left to end
  a Claude Code session or archive an OpenCode one (with Undo); swipe inside a session to move between
  sessions (wraps around).
- Chat view from the live transcript: messages, tool calls and results, images, queued messages with
  **Send now**, a "while you were away" summary and a floating **Newest** button.
- Reply, attach photos/files, send keys, answer permission prompts and menus with one tap, answer
  Claude Code's multiple-choice questions (AskUserQuestion) and OpenCode's question forms.
- Structured approval cards: plans as formatted markdown, commands as code, edits as diffs, new files'
  content, web fetches' URLs, for Claude Code and OpenCode; one-line summaries in the sessions list and
  notifications.
- OpenCode: thinking models' reasoning as collapsed, expandable "Thinking" blocks.
- **Stop** button (Esc / interrupt) while the agent works, and **Run in background** (Claude Code's
  Ctrl+B) when a long-running command or subagent can be moved to the background.
- Terminal tab (live tmux pane, or OpenCode's own terminal), Changes tab (`git diff` of the session's repo).
- Session header: context-window % (with Claude Code's auto-compact threshold and Compact now) and the
  session's subagents, each readable as a read-only chat; clear finished subagents.
- Start and resume sessions from the phone with model, effort and permission mode (Claude Code) or
  model, variant and agent (OpenCode); command palette and quick replies; transcript search.

### Notifications and reviews
- Web Push when a session needs permission, asks a question or finishes, with **Allow** in the
  notification; quiet while you're typing at the PC.
- Image reviews: `agents-away review` (and the `agents-away-review` skill for Claude Code and OpenCode)
  sends screenshots to the phone for Approve / Request changes / Reject with a comment; withdraw,
  dismiss and clear history; swipeable image viewer.

### Security
- One-time pairing links (valid 10 minutes), per-device sign-ins that expire after a configurable period
  without use (1 day – 1 year, default 30 days), paired-device list with sign-out; only hashes of
  sign-ins are stored. HTTPS with a private CA generated on the PC, limited (name constraints) to private
  addresses and the PC's own names; `agents-away pair` prints its fingerprint to compare on the phone.
  The local API for hooks and the CLI listens on 127.0.0.1 only.
- Answers are tied to the prompt they were meant for: a stale notification's **Allow** can't approve a
  different prompt that has appeared since.
- Strict Content-Security-Policy and related headers; chat markdown can't carry styles, forms or
  external images; the WebSocket only accepts the app's own origin.
- Content an agent or a downloaded repo controls can't run commands: tmux formats in folder names are
  escaped, and the Changes tab ignores the repo's own git hooks, fsmonitor, diff drivers and filters.

### Setup and tooling
- `install.sh` (idempotent, `--uninstall`), `agents-away hooks install`, `agents-away skill install`,
  `claude` wrappers for fish and bash/zsh, systemd user service, `aa` alias.
- Themes: Auto, Warm Light, Warm Dark, Light, Dark, Black; accent colours and text size.
- Test suite (`bun test`), CI on GitHub Actions, demo mode with made-up data (`bun run demo`) and
  automated README screenshots (`bun run screenshots`).
