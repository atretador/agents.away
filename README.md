# Agents Away

[![CI](https://github.com/atretador/agents.away/actions/workflows/ci.yml/badge.svg)](https://github.com/atretador/agents.away/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**A phone companion for the coding agents running on your own PC: [Claude Code](https://docs.claude.com/en/docs/claude-code), [OpenCode](https://opencode.ai), [pi](https://pi.dev) and [Codex](https://developers.openai.com/codex/cli).**
Follow a session's chat live, answer it, approve permission prompts, get push notifications when
it needs you or finishes, and let your agent send you screenshots to approve, all from your phone.
Use whichever agents you like, one or all of them: none is required, and they show up side by side.

Agents Away is self-hosted. It runs on your PC and your phone reaches it over your home network or your
own VPN (WireGuard, Tailscale…). Nothing goes through a third-party server. The one exception is
the web app's push notifications, which travel end-to-end encrypted through your phone browser's push
service (Google's on Android), plus the optional [update check](#update-notifications-optional) if you turn it on.

It's a web app (PWA) that you add to your home screen, not an app store download. On Android there is
also an optional [Agents Away app](#android-app-several-pcs) that switches between several PCs and gets
its notifications straight from them, with no push service in between.

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/home.png" alt="Sessions list: what needs you, what's working, pending reviews"></td>
    <td width="33%"><img src="docs/screenshots/permission.png" alt="A session asking for permission, answered with one tap"></td>
    <td width="33%"><img src="docs/screenshots/chat.png" alt="Live chat with a queued message and a Send now button"></td>
  </tr>
  <tr>
    <td width="33%"><img src="docs/screenshots/agents.png" alt="Context % and the session's subagents"></td>
    <td width="33%"><img src="docs/screenshots/question.png" alt="Answering Claude's multiple-choice questions from the phone"></td>
    <td width="33%"><img src="docs/screenshots/changes.png" alt="Changes tab: the git diff of the session's repo"></td>
  </tr>
  <tr>
    <td width="33%"><img src="docs/screenshots/new-session.png" alt="Start a session with model, effort and permission mode"></td>
    <td width="33%"><img src="docs/screenshots/review.png" alt="Image review: approve, request changes or reject"></td>
    <td width="33%"><img src="docs/screenshots/settings.png" alt="Settings: notifications, themes and accent colours"></td>
  </tr>
</table>
<p align="center"><sub>Screenshots use made-up demo data (<code>tools/demo/server.ts</code>).</sub></p>

> [!WARNING]
> **Agents Away is meant for a trusted private network: your home LAN or your own VPN. Securing that
> network is up to you.**
> Anyone with a paired phone (or a fresh pairing link) can read your sessions, type into them and
> approve the commands Claude wants to run, which amounts to running code on your PC. Access is
> guarded by pairing: one-time links, plus per-device sign-ins that expire. There are no user
> accounts, no passwords, no rate limiting and no audit log. **Never expose its ports to the internet**
> (no port forwarding, no public reverse proxy). To use it away from home, connect your phone to
> your network with a VPN such as WireGuard or Tailscale. See [Security](#security).

## Features

- **Sessions list:** status (working / needs you / your turn), pin, mute, rename. Swipe a card left to
  end that session; swipe inside a session to move between sessions.
- **Chat:** the live transcript with tool calls, images and queued messages, plus a "while you were
  away" summary of what happened since you last looked.
- **Reply** with text, photos or files. Answer menus and permission prompts with one tap. Includes a
  command palette for slash commands and your own quick replies.
- **Claude's questions** (AskUserQuestion) as a card: every question with its options and
  descriptions, single or multiple choice, plus "Other…" to type your own answer. Sent with one tap.
- **Context and subagents:** the session header shows how full the context window is and the
  subagents it spawned (live running count); open one to read its own chat.
- **Terminal:** a live view of the session's terminal, with key buttons (Esc, arrows, Ctrl-C…).
- **Changes:** `git diff` of the session's repo.
- **Notifications** when a session needs permission, asks you a question ("Claude is asking: …") or
  finishes, with **Allow** right in the notification. They stay quiet while you're typing at the PC.
- **File reviews:** Claude runs `agents-away review shot.png` and you get the file on your phone with
  Approve / Request changes / Reject, plus a comment. Images, videos and audio preview inline; any other file
  (a zip, an APK, a binary…) arrives as a downloadable item, and text-like files (markdown, HTML, plain
  text, logs) also get a **View** button that renders them in place. The answer goes back to Claude.
- **Pick between options:** Claude sends groups of images, sounds or videos and you tick one or more in each, or
  "None of these".
- **Full-quality viewer:** images and videos open full screen as the original file, with pinch zoom.
- **Start, resume and end sessions** from the phone, choosing model, effort and permission mode. ⚙ → Agents
  limits which agents the New session sheet offers (e.g. only Claude Code and Codex).
- **Search** across all past Claude Code transcripts.
- **Claude Code, OpenCode, pi and Codex** sessions in one list, each with its chat, replies, interrupt, and starting and
  resuming sessions. What each one supports differs a little: see [OpenCode](#opencode), [pi](#pi) and [Codex](#codex).
- **Themes:** Warm Light and Warm Dark, neutral Light and Dark, and Black (near-black, OpenCode-style);
  Auto follows the phone. Accent colours and text size too.
- **Languages:** English, Spanish and Brazilian Portuguese. It follows the phone's language, or pick one
  in ⚙ → Appearance. Notifications and the CLI are in English.

## Requirements

- Linux with a systemd user session (Arch, Debian/Ubuntu, Fedora… tested on Arch).
- [Bun](https://bun.sh) ≥ 1.1, `tmux` ≥ 3.2, `openssl`.
- At least one coding agent: [Claude Code](https://docs.claude.com/en/docs/claude-code) (`claude` on your PATH), [OpenCode](https://opencode.ai), [pi](https://pi.dev) (`pi` on your PATH) or [Codex](https://developers.openai.com/codex/cli) (`codex` on your PATH). Any combination works.
- Optional: `ripgrep` (search), `qrencode` (QR codes when pairing), `ffmpeg` (still frames of videos in reviews).
- A phone on the same network as the PC, or connected to it over a VPN. Android/Chrome works best;
  iOS needs the app added to the Home Screen before it can receive notifications (iOS 16.4+).

## Compatibility

Agents Away reads Claude Code's local files (session status files, transcripts, subagent folders) and its
terminal screen, none of which are a documented API. A Claude Code update can change them and break a
feature without warning, so here is exactly what it has been tested with:

| | Tested | Notes |
|---|---|---|
| Claude Code | 2.1.329 | Newer versions usually work; if something breaks after an update, open an issue with the version |
| OpenCode | 2.3.2 | Uses OpenCode's own server API |
| pi | 0.80.2 | Reads pi's session files and uses a small pi extension for status |
| Codex | 0.177.4 | Reads Codex's session files (`~/.codex/sessions`) and its terminal screen; hooks for notifications |
| OS | Arch Linux (kernel 7.3) | Any Linux with a systemd user session should work; macOS/Windows aren't supported |
| Bun / tmux | 1.4.4 / 3.8 | Bun ≥ 1.1 and tmux ≥ 3.2 required |
| Shell | fish 4.9 | The bash/zsh wrapper is included but has had less real-world use |
| Phone | Android, Chrome | iPhone (Safari, iOS 16.4+) and Firefox are untested |

Known limits: the context-window size is inferred from the model name (Claude Code doesn't write it to
disk); a subagent's "running" state is an estimate from its files.

## Install

```bash
git clone <this repo> ~/agents.away && cd ~/agents.away
./install.sh
agents-away pair
```

Or download a release instead of cloning: each [release](https://github.com/atretador/agents.away/releases)
has three files (check them against its `SHA256SUMS`):

| Download | What |
|---|---|
| `agents-away-server-min-vX.Y.Z.tar.gz` | The server and web app. Unpack it where it should live, then `./install.sh`. |
| `agents-away-server-full-vX.Y.Z.tar.gz` | The same, plus the Android app: the PC's setup page offers it right away, no Android SDK needed. |
| `agents-away-vX.Y.Z.apk` | The Android app on its own (Android 10+). |

`install.sh` is safe to re-run (that's also how you update; with a release, unpack the new one over the old
folder first). It:

1. installs the npm dependencies with `bun install`;
2. creates a private certificate authority and an HTTPS certificate for this PC's addresses
   (`~/.config/agents-away/certs`);
3. links the `agents-away` command into `~/.local/bin`, plus the short alias `aa` if that name is free;
4. adds Agents Away's hooks to `~/.claude/settings.json` (for Claude Code), keeping a backup and leaving your other hooks alone, and installs the pi extension if pi is installed;
5. installs the `agents-away-review` skill (`agents-away skill install`), so Claude Code, OpenCode and pi know how to send you files;
6. installs a small `claude` wrapper (and a `pi` one, if pi is installed) for your shell (fish, bash or zsh) that starts interactive
   sessions inside a dedicated tmux server, so Agents Away can type into them (more on this below);
7. installs and starts the `agents-away` systemd user service.

Options: `./install.sh --no-shell` skips the wrapper; `./install.sh --uninstall` removes everything
except your config and data.

### Firewall

If the PC runs a firewall, allow TCP **7443** (the app) and **7440** (the setup page) from your
LAN/VPN only. For example, with ufw:

```bash
sudo ufw allow from 192.168.0.0/16 to any port 7440,7443 proto tcp
sudo ufw allow in on wg0 to any port 7440,7443 proto tcp   # if you use WireGuard
```

Don't expose these ports to the internet. A signed-in phone controls your sessions.

### Pair your phone

`agents-away pair` prints two QR codes (or links, without `qrencode`):

1. **Setup page** (`http://<pc-ip>:7440`): download and install the Agents Away CA certificate.
   Android: *Settings → Security → Encryption & credentials → Install a certificate → CA certificate.*
   iOS: install the profile, then enable it under *Settings → General → About → Certificate Trust Settings*.
2. **Pairing link** (`https://<pc-ip>:7443/pair?t=…`): signs this phone in. Each link works **once,
   within 10 minutes**; run `agents-away pair` again for another phone or address. Then use the browser's
   **Install app / Add to Home Screen** and turn on notifications in the app.

The QR codes point at the PC's LAN address. To pair over a VPN or another interface, name it:
`agents-away pair wg0` (or `tailscale0`, or the IP). The links for every address are printed either way.
The server listens on all interfaces, but the phone only accepts an address the HTTPS certificate
includes: the private IPv4 addresses the PC had when the certificate was made. If an interface came up
later (a new VPN), `agents-away pair` says so; run `bin/agents-away-certs && systemctl --user restart
agents-away` to add it.

The phone stays signed in as long as you keep using it. After **30 days without opening Agents Away** it's
signed out and needs a new pairing link. Change that period (1 day to 1 year) and see or remove
signed-in devices in the app under **⚙ → Sign-in**.

The CA is generated on your PC and only ever signs Agents Away's certificate. It is name-constrained to
private IP ranges and your PC's own names, so even a leaked CA key can't impersonate other websites to
your phone. When installing it, compare the SHA-256 fingerprint the phone shows with the one
`agents-away pair` prints. If your PC's IP changes, run `bin/agents-away-certs && systemctl --user
restart agents-away`; the phone keeps the same CA. Installs from before 0.1.0 have a CA without name
constraints: `bin/agents-away-certs --new-ca`, restart, then replace the CA on the phone.

### Android app (several PCs)

The web app is all you need for one PC. If you run Agents Away on several (a homelab, a laptop…), the
Android app keeps one profile per PC and switches between them from the PC name in the header. Each
profile shows that PC's own web app, so everything works the same.

- **Install:** either let your PC serve it, or download it from GitHub. Android 10 or newer.
  - *From your PC:* run `agents-away apk build` once (needs JDK 17+ and the Android SDK). The setup page
    (`http://<pc-ip>:7440`) then offers **Android app** next to **Web app**, with the download and its
    SHA-256 (`agents-away apk status` shows it on the PC). The app is signed with a key created on the
    first build in `~/.config/agents-away/android/`; back it up, since updates must use the same key.
  - *From GitHub:* download `agents-away-vX.Y.Z.apk` from the
    [releases](https://github.com/atretador/agents.away/releases) and check it against its `SHA256SUMS`.
    Installing the `server-full` package does the same for you: its setup page offers that APK.

  Releases are signed with the project's key. An APK you build with `agents-away apk build` is signed with
  your own key instead, and Android won't install one over the other: stick to one source (or uninstall
  first). Allow your browser to install apps when Android asks.
- **Add a PC:** run `agents-away pair` on the PC and scan the **second** QR code (the pairing link) with
  **Scan QR code**, or paste the link. No certificate install: the link carries the fingerprint of the
  PC's CA, and the app trusts that CA for that PC only. Pairing the same PC again over another address
  (`agents-away pair wg0`) adds the address to the same profile; the app uses whichever one answers.
- **Notifications** come over the app's own connection to each PC (a quiet "Connected to …"
  notification shows it's running; you can hide it in Android's settings). Allow the app to run without
  battery restrictions when it asks, or Android may pause the connection while the phone sleeps. What
  was waiting while the phone was offline arrives when it reconnects. **Allow** and **Approve** work
  straight from the notification.
- **Name a PC** under **⚙ → This PC** in its web app (default: its hostname).
- **Remove a PC** from the switcher: the app forgets it and the PC signs the phone out.

To build it yourself: `cd android && ./gradlew assembleDebug` (JDK 17 and the Android SDK).

## Using it

**Sessions must run inside Agents Away's tmux** for the phone to type into them. After installing, just
run `claude` in a new terminal as usual: the wrapper opens it inside the `agents-away` tmux server
(separate from your own tmux, which stays untouched). It looks and behaves the same.

- Sessions started some other way still show up in the app, but read-only.
- Reattach to a session from the PC with `agents-away attach` (or `agents-away a`), which shows a picker
  with each session's name and folder.
  Sessions you start from the phone are attached the same way.
- Bypass the wrapper once with `command claude …` or `AWAY_NO_TMUX=1 claude`.
- Already inside tmux? The wrapper steps aside and the session works normally, but read-only.

While Claude Code runs a long command or a subagent, a **Run in background** button appears (the same
as pressing Ctrl+B at the PC): the command keeps running and Claude carries on with the next step.

### Approving from the phone

Permission prompts show exactly what you're approving: a plan as formatted markdown (summary, steps,
open questions), a command with its description, an edit as a diff, a new file's content, a web fetch's
URL. The session list and the notification say it in one line ("Plan ready: …", "Run: npm test"). For
Claude Code this comes from its `PreToolUse` hook; if you installed the hooks before 0.1.0, run
`agents-away hooks install` again (`agents-away hooks status` tells you). OpenCode needs no hooks: its
server API says which tool call a permission request is for.

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/plan.png" alt="A plan approval: the plan as formatted markdown with steps and questions, then the three options"></td>
    <td width="33%"><img src="docs/screenshots/permission.png" alt="An edit approval: the file name and a red/green diff"></td>
    <td width="33%"></td>
  </tr>
</table>

### File reviews

Claude Code and OpenCode use this automatically through the `agents-away-review` skill when you ask them to ("send me the
render on my phone"). You can also run it yourself. Any file format works: images, videos and audio preview on the phone,
everything else (a build artifact, a zip, an APK…) is shown as a downloadable item with its original name:

```bash
agents-away review -t "Login page v2" -m "Is the spacing better?" shot1.png shot2.png
agents-away review -t "Build 42" -m "Install this one?" app-debug.apk   # downloaded on the phone, not previewed
# blocks until you answer on the phone (up to 9 min), then prints APPROVED / CHANGES REQUESTED / REJECTED + comment
agents-away review -t "Menu audio" -g "Music" calm.ogg retro.ogg -g "Hit sound" hit1.wav hit2.wav
# groups of options: tick one or more per group, or "None of these"; prints PICKED and the picks of each group
agents-away review --pick logo-a.png logo-b.png   # the same with a single group
agents-away review --async …          # don't wait; the answer is typed into the session later
agents-away review --list             # open reviews from this session
agents-away review --withdraw <id>    # take back a review that's no longer relevant
agents-away notify "Title" "Body"     # a plain push
```

<img src="docs/screenshots/pick.png" width="33%" alt="Pick groups: app icons and start-up sounds with checkboxes, two icons ticked">

### pi

[pi](https://pi.dev) sessions work like Claude Code ones. If pi is installed, `agents-away hooks install` also installs a small extension into
`~/.pi/agent/extensions/` (`agents-away hooks uninstall` removes it) and the installer adds a `pi`
wrapper that starts pi in the same `agents-away` tmux socket as Claude Code. A running pi appears in
the app like a Claude Code session: you can follow the chat (messages, tool calls, results, collapsed
thinking), reply, interrupt (Esc, from the keys row), see the context-window %, get a notification when it
finishes a turn, start new pi sessions (choosing the model from `pi --list-models` and a thinking level) and resume old
ones. A pi that was already running loads the extension with `/reload`.

pi has no permission prompts, so there are no approval cards, and v1 has no subagents or terminal tab.
Sessions started outside the wrapper (not in tmux) are watch-only, as with Claude Code.

### Codex

[Codex](https://developers.openai.com/codex/cli) sessions work like Claude Code ones. The installer adds a
`codex` wrapper that starts Codex in the same `agents-away` tmux socket (its tmux sessions are named
`cx-<folder>`), and `agents-away hooks install` adds Agents Away's hooks to `~/.codex/hooks.json`. **Codex
skips new hooks until you trust them:** after installing, open Codex once, run `/hooks` and trust the
`agents-away hook` entries. Without them everything still works except notifications.

A running Codex appears in the app with its chat (messages, commands and their output, web searches,
reasoning summaries), status, model, effort and context-window %. You can reply, interrupt (Esc), answer
its approval prompts ("Would you like to run the following command?") from the card or the notification,
start new sessions (model from Codex's own list, reasoning effort, and its read-only / auto / full-access
presets) and resume old ones. Titles are the thread names Codex gives its sessions. Headless `codex exec`
runs (scripts, agents.teams workers) aren't listed. Picking an effort passes a `-c` override, which makes
Codex skip its shared background server for that session and show a warning about it; leave effort on
Default to avoid that. Not yet supported: subagents, the command palette and search.

### OpenCode

If [OpenCode](https://opencode.ai) is installed, its sessions appear in the app whenever its
background server is running (`opencode service start`, or just use OpenCode). You can read, reply,
interrupt, answer permission requests and question forms (or dismiss them), see the context-window
% and subagents (child sessions, read-only), read thinking models' reasoning (collapsed "Thinking"
blocks), switch the session's mode mid-conversation (Build, Plan, or any custom primary agent —
the mode chip in the header, like Tab in the TUI), and start new OpenCode sessions with a model, variant
and agent of your choice (it defaults to the model you used last; recent models are one tap). The
Terminal tab shows OpenCode's own screen, like the other agents' (the PC opens it in the background
while you look), and the composer types into it; **Shell** there switches to a shell in the session's
folder. Not yet supported: search.

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/opencode-chat.png" alt="An OpenCode session on DeepSeek V4.1 Flash (free), its thinking expanded, in the Black theme"></td>
    <td width="33%"><img src="docs/screenshots/opencode-permission.png" alt="OpenCode asking to run a command: Allow once, Always allow or Reject"></td>
    <td width="33%"><img src="docs/screenshots/opencode-new.png" alt="Starting an OpenCode session: model, effort variant and agent"></td>
  </tr>
</table>

## Commands

| Command | |
|---|---|
| `agents-away pair [interface\|ip]` | Pairing QR codes / links for a new phone or the Android app (QR for the LAN, or e.g. `wg0`) |
| `agents-away status` | Server status and current sessions |
| `agents-away apk build\|status\|remove` | Build the Android app on this PC and offer it on the setup page |
| `agents-away updates on\|off\|check\|status` | Optional daily check for a new release (off by default) |
| `agents-away attach` / `agents-away a` | Attach this terminal to a Agents Away tmux session |
| `agents-away review …` / `agents-away notify …` | See above |
| `agents-away hooks install\|uninstall\|status` | Manage the Claude Code hooks and the pi extension |
| `agents-away skill install\|uninstall\|status [--claude\|--opencode\|--pi]` | The `agents-away-review` skill for Claude Code, OpenCode and pi |
| `systemctl --user restart agents-away` | Restart the server (the app reloads itself) |
| `journalctl --user -u agents-away -f` | Server logs |

## Configuration

Settings like quiet-while-at-PC and which events notify you are in the app (⚙). Everything else:

| Variable | Default | |
|---|---|---|
| `AWAY_PORT` | `7443` | HTTPS app + WebSocket (all interfaces) |
| `AWAY_ONBOARD_PORT` | `7440` | Plain-HTTP setup page / CA download (all interfaces) |
| `AWAY_LOCAL_PORT` | `7442` | Local API for hooks and the CLI (127.0.0.1 only) |
| `AWAY_CONFIG_DIR` | `~/.config/agents-away` | Secrets: local API token, push keys, certificates, device sign-ins, tmux.conf |
| `AWAY_DATA_DIR` | `~/.local/share/agents-away` | Reviews, uploads, image cache, per-session prefs |
| `AWAY_SHELL` | your login shell | Shell used to launch sessions started from the phone |
| `AWAY_EXTRA_SOCKETS` | none | Extra tmux servers to watch, comma-separated (`tmux -L <name>`), e.g. sessions from an older setup |

Set these in the service with `systemctl --user edit agents-away`, adding `Environment=…` lines.

### Update notifications (optional)

Off by default. `agents-away updates on` makes the server ask GitHub once a day for the latest published
release of this repository (the `repository` URL in `package.json`, so a fork checks its own). When it's
newer than the version you run, you get one notification that opens the release page, and the app shows
it under ⚙. Nothing is downloaded or installed: update with `git pull` and restart the service.
`agents-away updates status` shows the last check, `check` checks now, `off` stops the requests.

The request contains no data about you or your sessions, but GitHub sees your PC's IP address, which is
why it's opt-in.

## Security

Agents Away assumes the network between your phone and your PC is private and trusted (see the warning
at the top). Within that assumption:

- **Pairing links are one-time codes.** `agents-away pair` asks the server for a fresh code that works once
  and expires after 10 minutes. A link that leaks later is useless.
- **Each phone gets its own sign-in:** a random 256-bit session in an HTTP-only, Secure cookie. The
  server stores only a hash of it (`~/.config/agents-away/devices.json`). A sign-in expires after the
  "Stay signed in" period without use (default 30 days) and is renewed whenever the app connects.
- **Lost a phone?** In the app, go to **⚙ → Sign-in → Paired devices** and remove it, or tap
  **Sign out all other devices**. It's cut off immediately. Without the app at hand, delete
  `~/.config/agents-away/devices.json` and restart Agents Away to sign out every phone.
- Treat a signed-in phone like a terminal on your PC: it can type into your sessions and approve
  commands.
- The local API used by hooks and the CLI listens on 127.0.0.1 only and needs the local token from
  `~/.config/agents-away/config.json`, which never leaves the PC.
- Keep `~/.config/agents-away` private. It holds the local token, the push keys, device sign-ins and the
  CA's private key.
- **Android app:** each profile trusts only its own PC's CA (checked against the fingerprint in the
  pairing link) and only for that PC's addresses; the phone's system certificate store isn't used or
  changed. Sign-ins stay in the app's private storage and are excluded from backups. Only the PC's own
  pages can call the app's native features (switch PC, notification settings).
- The setup page on port 7440 is plain HTTP and serves only the public CA certificate and
  instructions.
- What's **not** covered: exposure to the internet, untrusted devices on your LAN that obtain the
  pairing link within its 10 minutes, and anyone with access to your PC user account.
  If your LAN isn't trustworthy (shared flat, office, public Wi-Fi), reach Agents Away over a VPN only
  and restrict the ports to the VPN interface in your firewall.

Found a vulnerability? Please report it privately, not in a public issue: see [SECURITY.md](SECURITY.md).

## How it works

This describes Claude Code; pi and Codex work the same way (see [pi](#pi) and [Codex](#codex)), and OpenCode is read through its server API.

Claude Code writes a small status file per running session (`~/.claude/sessions/<pid>.json`) and a
transcript (`~/.claude/projects/…/<session>.jsonl`). Agents Away reads both, matches each session to its
tmux pane through the process's terminal, and:

- **Chat view:** tails the transcript.
- **Terminal view:** `tmux capture-pane`.
- **Replies:** bracketed-paste into the pane. Menu answers move the ❯ cursor with arrow keys after
  checking the menu is still on screen. Question forms are filled in the same way (arrows, Space,
  typing into "Type something"), re-reading the screen after every step.
- **Notifications:** Claude Code hooks (`agents-away hook`) report "needs permission" and "finished" to
  the server, which sends Web Push, and the same events down the WebSocket of any connected Android app.

See [AGENTS.md](AGENTS.md) for the code layout.

## Uninstall

```bash
./install.sh --uninstall
rm -rf ~/.config/agents-away ~/.local/share/agents-away   # optional: config, certificates, reviews
```

Also remove the Agents Away CA from your phone's trusted certificates.

## Terms of use

Agents Away is a remote control for **your own** sessions. It runs the official, unmodified `claude`
program you signed in to yourself, in a terminal on your PC, and relays what you type and tap on your
phone. It never reads, stores or uses your Claude login or tokens, never calls Anthropic's API, and
doesn't proxy, share or resell access. To stay within
[Anthropic's terms](https://code.claude.com/docs/en/legal-and-compliance) and
[Usage Policy](https://www.anthropic.com/legal/aup):

- **Your account, your devices.** Pair only your own phone. Don't give anyone else a pairing link or
  access to the app: that would be sharing your account, which Anthropic's Consumer Terms don't allow.
- **You stay in the loop.** Everything Claude receives is something you typed or tapped. Agents Away has
  no auto-approve or auto-reply, and forks shouldn't add unattended automation that drives a
  subscription session (the Consumer Terms restrict automated access except via an API key).
- Normal usage limits apply: work done from the phone counts against your plan like any other.

This is a summary, not legal advice; the linked terms are what count.

Agents Away is an independent open-source project, not affiliated with or endorsed by Anthropic, OpenAI,
OpenCode or pi. Claude and Claude Code are trademarks of Anthropic, PBC; Codex is a product of OpenAI; OpenCode and pi
are projects of their respective owners. They're named here only to say what Agents Away works with.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE): free to use, fork and modify.
