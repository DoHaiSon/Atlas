# Drop a file (swarm.json)

Use this to load your own profile, private repositories included, without giving a token to the site.

## Make swarm.json

You need [GitHub CLI](https://cli.github.com/) 2.48 or newer, signed in (`gh auth login`).

```sh
curl -fsSL https://dohaison.github.io/Atlas/swarm.graphql -o swarm.graphql
gh api graphql --paginate --slurp -F query=@swarm.graphql > swarm.json
```

The query reads the signed-in account only. `--paginate --slurp` saves every page of repositories as one JSON array.

## Load it

Open Atlas, choose **Load a profile**, then **Drop file**, and drop `swarm.json`. The file is read in your browser and nothing is sent anywhere.

Older `atlas-input.json` files still load ([schema](atlas-input.schema.json)).
