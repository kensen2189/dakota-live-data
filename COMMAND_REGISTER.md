# Maddox experiments: exact command register

Generated from the code by `node tests/gen_command_register.js` for **exp-2.1 (built on DakotaScan v30; engine state confirmed by RPM or by Ken, uninterrupted warm-up watch, engine start time)**. Source of truth: `exp_packets.js` (the allowlist) and `exp.js` (buttons and tests). `tests/exp_packets.test.js` checks every frame byte for byte and checks that refused commands stay refused; `--check` on the generator fails if this file is out of date.

## The guard

Every transmission goes through one guard (`connect()` wraps `tr.writeBytes`). Before each frame it checks the header, length and checksum, that the frame is on the list below, and, for 62, that the reference was returned by a validated 61 reply on this connection. It also refuses after a stop, an unstable link, a damaged reply or bytes outside a frame; after a stop only the stream cleanup frames 46 00 and 43 may go out.

## Allowed frames

| Exact frame | Used by |
|---|---|
| `AD E1 00 8E` | H, I1: bootloader, firmware and database version strings |
| `AD E7 00 94` | H: product id |
| `AD 47 00 F4` | I1, I4: clear vehicle discovery info (hello start) |
| `AD 48 00 F5` | I1, I4: start vehicle discovery (hello finish) |
| `AD 40 00 ED` | I1: VIN (masked everywhere) |
| `AD 41 00 EE` | I1: supported Mode 01 PID list |
| `AD 43 00 F0` | I2, I3, B0/B1/BQ, RPM fallback: reset the single-read / stream setup |
| `AD 45 00 F2` | I3, trans temp lab: do the single read (vehicle speed or coolant) |
| `AD 46 01 00 F4` | I2, B0/B1/BQ, RPM fallback: stop the live stream |
| `AD 46 01 01 F5` | B0/B1/BQ, RPM fallback: start the live stream |
| `AD 42 04 32 00 00 0D 32` | I3, trans temp lab: single read of vehicle speed (RS2 form) |
| `AD 42 04 32 00 00 05 2A` | trans temp lab: single read of coolant temp (same RS2 form as the speed read, Mode 01 PID 05) |
| `AD 42 0B 64 00 01 0C 05 0D 0B 11 06 07 42 E8` | B0/B1/BQ, RPM fallback: proven DakotaScan stream (RPM, coolant, speed, MAP, TPS, STFT B1, LTFT B1, module voltage) |
| `AD 3C 01 01 EB` | Engine check, I1 (before discovery), engine-start watch after button 1: RPM measured by the dongle |
| `AD 3C 01 02 EC` | Engine check, link check before every test, I1: battery voltage at the plug |
| `AD 61 01 01 10` | T4: OEM all-items list (list only, never followed by 62) |
| `AD 61 02 2B 04 3F` | T5: OEM item 0x042B, transmission fluid temp |
| `AD 61 02 2F 04 43` | T10: OEM item 0x042F, tire pressure (RS2 Service Checks) |
| `AD 4B 00 F8` | T6: IM readiness (offline-mode read) |
| `AD 01 00 AE` | T7: vehicle data buffer |
| `AD 4A 02 06 00 FF` | T8: stored vehicle profiles list (read) |
| `AD 03 00 B0` | T9: freeze frame |
| `AD 3F 00 EC` | T9: code counts |
| `AD 62 02 r0 r1 sum` | T5, T10: only the 2-byte non-zero reference a validated 61 reply returned on this connection (truck, Dec 13: `25 00`). T4 never sends 62. |

## Buttons

**1. Key ON, engine OFF** (engine must be OFF, key ON): H, I1, B0, T9, T6, T8, T7.

**2. Engine running, parked** (engine must be running): trans temp at 0 min after button 2 (no re-init), trans temp at 2 min after button 2 (no re-init), trans temp at 5 min after button 2 (no re-init), trans temp at 10 min after button 2 (no re-init).

**3. Warm engine, parked and running** (engine must be running): trans temp (retry after a fresh hello if empty), T4, T10, B1, H.

- Engine check before each button: plug voltage (3C 02) and RPM (3C 01, then the stream as a fallback). Only measured RPM confirms the engine state. If RPM can't be read, the voltage is recorded as a hint and Ken confirms on screen; no answer means nothing runs.
- Button 2 (warm-up watch) never re-initializes: each reading is BQ (10 s live data) then T5 on the existing discovery, labeled `warm-up watch (no re-init)`.
- Button 3 and "Read trans temp now": BQ then T5; if T5 has no value, one fresh hello (I1) and one retry, labeled `retry after fresh hello (re-init)`.
- After button 1 the page polls 3C 01 every 2 s (up to 30 min, only while no test runs) to record the real engine start time, separate from the button 2 press.

## Tests

| Id | Test | Runs first |
|---|---|---|
| H | Hardware identity (E1 versions, E7 product id) | – |
| B0 | Baseline before: proven live stream 60 s + plug voltage | I1 |
| BQ | Quick 10 s live-data check (coolant, RPM, voltage) | I1 |
| B1 | Baseline after: proven live stream 60 s + plug voltage | – |
| I1 | Hello in RS2 order (E1, 47, 48, 40, 41) | – |
| I2 | Stop stream, reset single read (46 00, 43) | – |
| I3 | Speed check, must be 0 (43, 42 speed, 45, 43) | – |
| I4 | Re-discovery after "not ready" (47, wait 2 s, 48) | – |
| T4 | OEM all-items list (61 01), list only | I1, I2, I3 |
| T5 | Transmission temp after full init (61 2B 04, then 62) | I1, I2, I3 |
| T10 | OEM tire pressure (61 2F 04, then 62) | I1, I2, I3 |
| T6 | IM readiness (AD 4B) | I1 |
| T7 | Vehicle data buffer, about 2.5 KB (AD 01) | I1 |
| T8 | Stored vehicle profiles in the dongle (AD 4A 06 00) | I1 |
| T9 | Freeze frame and code counts (AD 03, AD 3F) | I1 |

## Not on the list (refused before Bluetooth)

- AD 05 (Mode 06) and AD 04 (Mode 05): removed in 2.0 after the truck refused both with C2 04 (Dec 13, three times). Recorded as physically rejected.
- Never sent: AD 06 (Mode 08 and actuations), 4A subs other than 06, 49, 3E, 70-75, FB, 8C-8E, E2-E6 (E5 = chip id), EE, F0-F3, the 0x80 module tunnel, 3C subs other than 01/02, and any erase, reset, flash or mode-switch command.
