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
  - `browser_ttlive.js`: the main page's trans temp card (v34): auto-read only with the engine running, a short hello right before 61 2B 04, live data resuming, the CSV column, the JSON trans_temp list, and every frame on the read-only list. About 5 minutes (it waits for the background code scan)
  - `browser_recover.js`: an interrupted recording is recovered
  - `browser_status.js`: the Tests tab status bar (running, waiting, done, problem, not connected)
  - `browser_elm.js`: a generic BLE ELM327 (the black v1.5 clones) against `fake_elm.js`: the Generic ELM327 button, the normal Bluetooth button falling back from Innova to ELM327, the protocol 6 fallback, and the adapter check catching a clone that fakes ATSH/ATCAF0/multi-frame

  - `browser_auto.js`: the automatic trip card (auto.js) with a simulated truck (`fake_truck.js`) and the ELM327: key off, key on, a start with the scanner dropping out, drive with a late reply, a long red light, post-drive tests, saved by itself, a new recording, connecting while driving, leaving the page, both guided tests, switched off, and a poor clone. About 1 minute; add `main`, `driving`, `guided`, `turbine` or `off` to run one part
  - `browser_trans.js`: trans temp and line pressure gauges on the ELM327: read live with no gap in the other sensors, blank instead of stale, warnings, a clone that ignores ATSH, CSV/JSON. About 2 minutes
  - `browser_views.js`: phone view upright and sideways (main gauges fit three phone sizes with no scrolling), every offered sensor in the list, tap for details, blank instead of stale, and the Tests page: each guided test, Stop, refusing the buttons test with the engine running, and what counts as done. Add `views`, `testpage` or `maddox` to run one part; set `SHOTS=folder` for screenshots

## Maddox experiments page (experiments.html, exp.js, exp_packets.js)
- `node tests/exp_packets.test.js`: every packet on the page's allowlist matches the reviewed test table byte for byte, and forbidden commands are refused.
- `node tests/gen_command_register.js --check`: COMMAND_REGISTER.md matches the experiments page code (run without `--check` to regenerate it).
- `node tests/browser_exp.js`: runs the three buttons against fake_inn.js (engine check by RPM, or Ken's confirmation with voltage as a hint; engine start time; button 2 without re-init, refusals with reasons, trans temp retry after a fresh hello, readings at 0/2/5/10 min, Stop, damaged reply and Reconnect, junk bytes, silent dongle, late reply, VIN masking, the export).

## Trans temp lab (tt.html, tt.js)
- `node tests/browser_tt.js`: one Start against fake_inn.js set so trans temp only answers when 61 comes first after a hello with no live stream since. Checks the try order (engine off, engine start wait, engine running, the repeat loop), per-try context (commands before 61, stream flag, 61/62 timing, connection age, RPM, coolant), background reads, Stop, that every frame is on the allowlist, VIN masking and the saved run. About 3 minutes.

## First night page (firstnight.html, firstnight.js)
- `node tests/browser_firstnight.js`: one tap on Connect, then the page follows a simulated truck by itself (key on, start with the scanner dropping out, parked tests, drive with a late reply, parked again). Also an early start, connecting with the engine running, a poor clone, a stored v2 recording, a reload, older recordings, sensor gaps, and that only read requests are sent. About 1 minute.
