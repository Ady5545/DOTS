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

## No API key needed

- **Web answers:** Ask a factual question, or turn on **Search** to choose exactly what gets looked up. Try `/search photosynthesis`. You get source links even with no model installed. Searches use Wikipedia; the Node app can also surface Hacker News discussions for technology queries. This is not a full search engine or a live service for financial prices, weather, or breaking news.
- **General chat and drafting:** Install [Ollama](https://ollama.com/download) locally, open PowerShell or a terminal, and run `ollama pull qwen2.5:1.5b`. Leave Ollama running, then start DOTS with `npm start`. DOTS detects installed models automatically. Set `DOTS_LOCAL_MODEL` to use a specific installed model. Initial model download requires internet and disk space; ordinary local replies do not use a cloud API. Search still needs internet.
- **Browser workspace:** On GitHub Pages, use the root page to open DOTS. The browser version uses Wikipedia search and stores chat, memory, name, and reminders in that browser. It cannot access Ollama or the Node workspace. Browser reminders appear while it is open or when you return, not as background push notifications.

The optional cloud model still works if you deliberately provide `OPENAI_API_KEY` and can incur account charges. No key is necessary for search or Ollama. Search providers receive the query string only, not your conversation history or saved memories. Avoid putting private information in a search query.

## Data and limits

One local user, one running process per state file. Your chat, explicit memories, name, and reminders are stored unencrypted in `.dots/state.json` by default. Use `DOTS_DATA_FILE` to choose a different file, or stop DOTS and delete the state file to erase all local history. DOTS retains the latest 600 chat entries. Removing a saved memory removes that record, not any copies in your chat history. With a model configured, the latest 14 eligible chat entries and up to 12 saved memories are sent as context for an ordinary model request.

This version does not have external notifications, OAuth integrations, voice, multi-device sync, hosted accounts, or arbitrary tool execution. Do not expose it to the internet or run it behind a public proxy.

## Develop

    npm run check
    npm test

The tests exercise the HTTP app against temporary data files. Automated tests use temporary data and stubbed providers. No API key is required. See the [implementation roadmap](docs/ROADMAP.md).
