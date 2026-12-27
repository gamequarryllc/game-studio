# Privacy

Elsewise collects nothing about you and sends nothing anywhere.

- **No telemetry, no account, no server.** There is no Elsewise server.
- **Local storage only.** Personas, the activity log and measurement results live in your browser's extension storage. The background app keeps a small status file and a log in `~/.local/share/elsewise`.
- **Your tabs are off-limits.** The extension only runs scripts in its own noise window. It never reads, opens or changes tabs in your windows.
- **What it does read.** In its own window it reads the pages the personas visit (to pick the next link, note which ads are shown, and remember a few names of products and places those pages mention, for the personas' later searches) and, once a week, your Google and Meta ad-profile pages (to measure whether the noise works). Those results stay on your computer.
- **History.** Noise pages stay in your browser history by default. "Remove noise from my history" (off by default) deletes them after each session; pages you visited yourself are never removed. If Chrome Sync includes history, Chrome applies those deletions to the synced copy in your Google account too, which would show which visits were noise, so leave it off unless history sync is off.
- **How you word searches.** Once a month the extension reads the search URLs in your own browser history from before you installed it and keeps five averages (share of one-word searches, all-lowercase searches, questions, repeated searches, and average length), so persona searches are worded the way you word yours. If there is little history from before install, it also counts your own searches since then, skipping every search the personas made. The searches themselves are not kept, and nothing is sent anywhere.
- **The search writer (in testing).** The background app can write persona searches with a small open language model that runs on your own computer. It downloads the model and llama.cpp once, from pinned addresses, checks each file's SHA-256 digest before use, and keeps them in the app's data folder. The model only sees a persona, its interest, names from pages the personas read, that persona's own earlier searches and the five averages above; never your own searches. It runs at the lowest priority, listens only on your own computer, and stops after each batch. `elsewise-app writer clean` deletes the downloads.
- **Export and delete.** The dashboard can export everything as a JSON file. Removing the extension deletes its storage.

Searches and visits made by the personas do reach the websites involved, from your connection and with your normal browser identity. That is the point: they become part of the profile those companies keep.
