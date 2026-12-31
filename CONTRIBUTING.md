# Contributing

Thank you for wanting to help. Please read this before you open a pull request.

## What is accepted

The Label Site Generator is under active development again (since 31 December
2026). Bug fixes, security fixes and features are welcome. For a new feature,
open an issue first so we can agree on the approach before you write code.

Issues are welcome for bugs and security problems. Report security problems as
described in [SECURITY.md](SECURITY.md), not in a public issue.

## Contributor License Agreement (CLA)

The software is dual-licensed: under the GPL-3.0-or-later and under a
commercial license (see [LICENSE-COMMERCIAL.md](LICENSE-COMMERCIAL.md)). To keep
both options possible, every contribution needs the agreement below. A pull
request can only be merged when its description contains the confirmation
from the pull request template.

By submitting a contribution (code, documentation, templates or other
material) to this repository, you agree that:

1. **You have the right to contribute it.** The contribution is your own
   work, or you have the right to submit it under these terms. If your
   employer has rights to your work, you have their permission.
2. **You keep your copyright.** You grant Falk Merten / Aenaos Records a
   perpetual, worldwide, non-exclusive, royalty-free, irrevocable license to
   use, copy, modify, sublicense and distribute your contribution as part of
   the Label Site Generator and its derivatives, under the GPL-3.0-or-later,
   under a commercial license, or under any other license.
3. **You grant a patent license** for any patent claims you can license that
   are necessarily infringed by your contribution, on the same terms.
4. **The contribution is provided as is**, without warranty of any kind.
5. **Third-party material is marked.** If your contribution contains material
   you did not write, you name its source and license in the pull request.

The contribution stays available to everyone under the GPL-3.0-or-later.

## How to contribute

1. Open an issue first for anything larger than a small fix.
2. Keep the change focused on one fix; follow the existing code style.
3. Run `npm test` and make sure it passes.
4. Do not commit real label data (`content/`, `cache.json`, `.env`); use
   placeholders such as "Artist Name" and "Album Title" in examples and tests.
5. Add an entry under `### Unreleased` in [CHANGELOG.md](CHANGELOG.md).
