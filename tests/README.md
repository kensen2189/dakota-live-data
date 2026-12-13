# Tests

Nothing here talks to a real truck or dongle.

- `node tests/unit.test.js` runs offline checks with no browser:
  - Health verdicts never say OK on weak evidence: flat O2 sensors, incomplete code scans, a thermostat with no warm-up history, unknown loop status.
  - The airbag module can't be erased.
  - The Test box only sends read-only commands.
  - Innova frames are reassembled correctly.
  - Decodes match readings taken on the truck.
- `browser_*.js` drive the real page in Chromium with Playwright against `fake_inn.js`. That file is a simulated Maddox dongle, built from the replies captured from RepairSolutions2 (with a fake VIN). Each one takes 1–5 minutes:
  - `browser_phone.js`: phone recording and the CSV/JSON downloads
  - `browser_tests.js`: Tests tab
  - `browser_tests_g.js`: sensor sweep while recording in Garage view; this catches the stream race fixed in v24
  - `browser_inn.js`: code scan and erase
  - `browser_recover.js`: an interrupted recording is recovered

## Maddox experiments page (experiments.html, exp.js, exp_packets.js)
- `node tests/exp_packets.test.js`: every packet on the page's allowlist matches the reviewed test table byte for byte, and forbidden commands are refused.
- `node tests/browser_exp.js`: runs all three phases against fake_inn.js (baseline stream, Mode 06 decode, C2 02/C2 04/00 00 classes, VIN masking, the stop rule with a silent dongle, the export).
