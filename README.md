# DOTS

A personal assistant inspired by the one-to-one Dot experience. This is an independent implementation, not the OpenAI Dot service.

## Run it

Requires Node.js 22 or newer. There are no packages to install.

    npm start

Open **http://127.0.0.1:4150**. DOTS runs on this computer only.

- **Chat:** one ongoing conversation with your assistant. Try `/help`.
- **Memory:** say “Remember that I use DevForge,” or save and remove entries from Memory.
- **Reminders:** say “Remind me in 10 minutes to check the build,” or pick a date and time in Reminders. If DOTS was closed when the reminder was due, it appears in chat the next time the server starts.
- **Settings:** rename the assistant and check whether a model is configured.

For general AI replies, set `OPENAI_API_KEY` in your local environment before starting DOTS (`DOTS_MODEL` optionally overrides the default, `gpt-4.1-mini`). Never put a key in the repository or browser. Calls use your OpenAI API account and can incur charges. Local commands do not call OpenAI.

## Data and limits

One local user, one running process per state file. Your chat, explicit memories, name, and reminders are stored unencrypted in `.dots/state.json` by default. Use `DOTS_DATA_FILE` to choose a different file, or stop DOTS and delete the state file to erase all local history. DOTS retains the latest 600 chat entries. Removing a saved memory removes that record, not any copies in your chat history. With a model configured, the latest 14 eligible chat entries and up to 12 saved memories are sent as context for an ordinary model request.

This version does not have external notifications, OAuth integrations, voice, multi-device sync, cloud hosting, or arbitrary tool execution. Do not expose it to the internet or run it behind a public proxy.

## Develop

    npm run check
    npm test

The tests exercise the HTTP app against temporary data files. The model test uses a stub and does not need a key. See the [implementation roadmap](docs/ROADMAP.md).
