# Content editor verification

Date: 2026-12-07

## Automated checks

- `node --test tests/content.test.mjs`: 9/9 passed, including validation errors, atomic rollback, repeated imports, 100-profile import, runtime scene playback, CLI package round trip, thumbnail checks, and index recovery.
- 100-profile round trip on Node.js v26.3.1: 2,896.6 ms, 7.06 MiB heap delta. GUI browser run loaded 100 profiles in 388.7 ms and saved Vesna in 588.9 ms; 101 cards rendered after the round trip. Browser JS heap went from 1,760,487 to 3,393,022 bytes.
- GUI flow verified search, create-from-form, asset uploads, scene choices/effects using the shared engine, JSON export/reimport, CLI export, dry-run, and atomic apply. Browser console errors: none.
- Android agent copied the GUI-authored Vesna fixture into isolated APK staging and reports schema validation passed with the six existing profiles plus Vesna.
- Shared `materialReferences` now includes the optional `materials.thumbnail`; importer copies it, exporter packages it, and validation reports missing/unregistered paths by field.

Screenshots: [100 cards](screens/studio/studio-100-characters.png), [Vesna saved](screens/studio/studio-vesna-saved.png), [scene preview](screens/studio/studio-scene-preview.png), [round trip](screens/studio/studio-101-after-roundtrip.png).

## Release export

After disk space became available, the release CLI exported all six indexed profiles and validated the resulting package. See [the release check](game-content-report.md).
