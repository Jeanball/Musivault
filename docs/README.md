# Musivault documentation

| Read this | If you want to |
|---|---|
| [User guide](user-guide.md) | Use Musivault: the collection, adding records, prices, the wantlist, Discover, sharing, importing, connecting Discogs, settings |
| [Configuration](configuration.md) | Set up a server: every environment variable, what it does and what happens without it, with examples |
| [Architecture](architecture.md) | Understand how it fits together: the parts, request flow, data model, Discogs integration, background tasks, migrations |
| [Developer guide](developer-guide.md) | Change the code: run it locally, conventions, recipes, testing, documentation upkeep, pull requests, CI and releases |

New here? The [README](../README.md) has the five-minute install. Contributing? Start with
[CONTRIBUTING.md](../CONTRIBUTING.md), then the developer guide.

## Keeping the docs true

Documentation is updated in the same pull request as the change, like tests; the table in the
[developer guide](developer-guide.md#documentation) says which page a change belongs to. When something changed
without its docs, fix them in a separate `docs:` commit that names the change.

Each page was written from the code. If you find a sentence that is wrong, that is a bug: please open an issue or a
pull request.
