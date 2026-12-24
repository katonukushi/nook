# Trying nook

nook is in its alpha: it works every day on one computer, and now it needs others.
It shows the Claude Code sessions of a folder next to your terminal, and it only reads.

## Install

You need macOS or Linux and [Claude Code](https://code.claude.com).
nook was built with Claude Code 2.1.357; older versions may record less.

**With Nix**

```
nix run github:katonukushi/nook -- ~/some/folder     # try it once
nix profile add github:katonukushi/nook              # keep the `nook` command
```

**With Node 22.18 or newer**

```
git clone https://github.com/katonukushi/nook && cd nook
npm ci && npm run build -w @nook/web
npm link -w @nook/server                             # adds the `nook` command
```

The npm package called `nook` is something else: do not install that one.

## Start

```
cd ~/some/folder && nook
```

Open the link it prints.
The link has a token that lets your browser in, so do not share it; every start makes a new one.
For a second folder at the same time, add `--port 0`.

## Worth a try

- Keep nook next to a terminal with `claude`, and see whether it follows.
- Let `claude` ask for a permission: nook should say "Waits for you".
- **Context**: does it list the instruction files you expect? What is never used?
- **Context, Permissions**: what stops Claude, and is the suggested setting right?
- Search (⌘K or Ctrl+K) for something from an old session.

## What nook reads, keeps and never does

| | |
|---|---|
| **Reads** | Claude Code's transcripts, its list of running sessions, its settings files, and the instruction files, skills and subagents it loads. Instruction files can lie outside the folder: in the folders above it, in `~/.claude`, and where an import points |
| **Reads from other folders** | The start of transcripts, to find out which folder they belong to. "All workspaces" reads all transcripts, but only when you open it, and it keeps names and numbers, no conversation |
| **Keeps** | A copy of every session of the folder you open and its subfolders, with their subagents, and a search index. It stays after Claude Code deletes the original, until you delete nook's folder: `~/Library/Application Support/nook` on macOS, `~/.local/share/nook` on Linux |
| **Never** | Sends anything over the network, starts `claude`, opens the files with your sign-in, or changes Claude Code's files. The one exception is `nook restore`, which you run yourself: it puts a deleted transcript back |

A subfolder with a git repository of its own counts as a different folder.
In your home folder that still means almost everything: start nook in a project instead, unless you want that.
Claude Code's settings files can hold keys; nook takes only the few settings it shows and leaves the rest.

The server listens on `127.0.0.1` only.
Your sessions can hold secrets that Claude read, and so can nook's copy: it is readable for your user only, but not encrypted.

## Known limits

- Tested in Chromium and in the engines of Safari and Firefox, not yet by a person with a screen reader.
- Windows is not supported.
- Token counts at the start of a session are estimates.
- nook copies sessions only while it runs, and only of folders you opened.
- Search does not find words inside Chinese or Japanese text ([#62](https://github.com/katonukushi/nook/issues/62)).
- Claude Code's files are internal and can change with any version. Settings says when nook skipped lines it did not understand.

## Report a problem

[Open an issue](https://github.com/katonukushi/nook/issues/new?template=problem.yml) and paste the summary from **Settings, About**: it has versions, kinds and counts, never message text.
Issues are public, so leave out session titles, folder names and transcripts.

## Remove it

`nix profile remove nook` or `npm unlink -g @nook/server`, then delete nook's folder from the table above.
That deletes the copies too, also those of sessions that Claude Code no longer has.
