# Building, Committing,  Releases, and Versioning

## Building
There is an existing build script (build-and-package.sh).  It will build a .zip release file.  Move any prior build zip to the prior_builds folder.

## Committing
Commit work with each each, given detail commit comments.

## Versioning

Use the "#.#.#” standard. Element breakdown is:
First spot - Major version, only change when given direction
Second spot - Update with each release
Third spot - Bug and defect fixes for the current release

This must get updated as with every commit & release.

## Releases
For every release notes are generated for use on Github. Follow this format

#.#.# - A release name (the release name is just the major focus or update)

New 
- feature name: description
Fixed
- feature name:  description
Notes
- Any noteworthy comments