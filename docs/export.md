# Exporting a GitHub profile for offline Atlas mode

Atlas Mode C lets you inspect any GitHub profile (including private repositories and full contribution statistics) completely offline without pasting a token into the browser.

## One-line command

Run this command in a terminal where the [GitHub CLI (`gh`)](https://cli.github.com/) is signed in:

```sh
curl -fsSL https://raw.githubusercontent.com/DoHaiSon/Atlas/master/tools/export-profile.sh | bash -s -- <username> atlas-input.json
```

Or from a local clone of this repository:

```sh
bash tools/export-profile.sh <username> atlas-input.json
```

Omit `<username>` to export your own signed-in GitHub account.

## Loading the exported file

1. Open Atlas and click **Load a profile**.
2. Switch to the **Drop file** tab.
3. Drop `atlas-input.json` onto the dropzone or choose it with the file picker.

Atlas validates the file against [atlas-input.schema.json](atlas-input.schema.json) locally in your browser and builds the world without making any network requests.
