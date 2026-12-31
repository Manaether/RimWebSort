# Synced lists

Open **Lists & saves → Mod lists → Synced lists**. A subscription points to one JSON file in a GitHub repository. Each player decides when to sync and when to save their draft to RimWorld.

## Share a list

1. Prepare the active draft in load order, including Core, the required DLC and all required dependencies.
2. Enter a list name and select **Export JSON**. Commit the downloaded file to your GitHub repository. You can rename it to `rimwebsort.json`.
3. Give players the repository, branch and file path. For a fixed campaign release, also share the full 40-character list commit.

The JSON contains package IDs, names, source details and order. Workshop entries include build and mod versions when available. Local Mods and Multiplayer entries use the repository, folder and commit recorded when RimWebSort installed each mod. Different mods from the same repository may have different commits. Local edits, saves, settings, credentials and machine paths stay on your computer. Publish any custom changes in the source repository and install that commit through RimWebSort before exporting.

## Follow a list

1. Select **New subscription**, enter the repository (for example `team/lists`), branch and path relative to the repository root, and save. Leave the pin blank to follow the branch on each review.
2. Select **Review changes**. Inspect the revision, active order, Workshop actions, extra draft entries, source trust and files to install or replace. Only accept mods and assemblies you trust. **Pin this revision** keeps future reviews on this commit. Edit the subscription and clear the pin to follow the branch again.
3. Select **Sync** once. Keep the dialog open while RimWebSort subscribes to missing Workshop items, requests current builds from Steam, installs the reviewed GitHub files and checks the library. It adds or enables the required Local Mods and Multiplayer sources. Steam build differences appear as warnings. Check that the configured Workshop folder is the library Steam updates.
4. **Draft updated** means the ordered list is loaded in RimWebSort. Review the warnings and use **Save** separately when you want to write the order to RimWorld.

## How Review checks GitHub mods

For Local Mods and Multiplayer, RimWebSort compares the installed receipt with the repository, branch, folder and exact commit in the list. When they match, it checks local files against GitHub's file hashes for that commit. Unchanged files skip the download. Review can reuse recently checked file indexes while RimWebSort is running.

Missing, edited or extra runtime files still trigger a replacement review. Sync downloads approved replacements and verifies the installed files again before updating the draft.

## Recovery

- Mods outside the list leave the draft. Their files and Steam subscriptions stay in place. **Forget** removes only the saved list link.
- Replacing a managed mod preserves the previous folder under `data/mpcompat-backups`. Replaced files affect the installed library even before saving the draft.
- Cancellation and failures leave the draft alone. Steam may finish requests it already accepted and completed installs are kept. Resolve the reported issue and review again. The review expires after 30 minutes.
- Resolve duplicate packages, missing official content or untracked local mods before sharing. A missing dependency must be included in the author's list. A list pin fixes the list revision and its GitHub commits. Steam continues to provide its current Workshop builds.
