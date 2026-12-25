# Security

## Reporting a problem

Please don't open a public issue or pull request for a security problem. [Report it privately](https://github.com/Asquarer02/CryWolf/security/advisories/new) instead, and say how to reproduce it.

Fixes go into a new release. Only the newest one gets them, and existing tags are never moved.

## What counts

Anything that lets someone without write access to a repo:

- read or use the keys that CryWolf was given
- make CryWolf call a model at the owner's cost
- write to the repo, or post links or notifications through CryWolf's comment

People with write access can already use a repo's secrets, so that isn't a problem in CryWolf. [Protecting your key and your bill](docs/configuration.md#protecting-your-key-and-your-bill) has the settings we recommend.
