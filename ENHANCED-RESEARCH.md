# Chrysler enhanced data: research record

Dodge-specific ("enhanced") data the truck may offer beyond standard OBD2 Mode 01, and whether the page can reach it.
Truck: 2008 Dakota, 4.7L V8, automatic (545RFE expected, not yet confirmed), CAN bus.

**Nothing in this file has been read from the truck.** Everything here is a published *candidate*. Values that are confirmed on the truck live in [REGISTER.md](REGISTER.md). A candidate moves there only after a real reply has been decoded and checked for plausibility (cold soak near outside temperature, steady warm-up, and so on).

Everything listed is a read request: KWP2000 service `21` (read data by local ID) or UDS service `22` (read data by identifier). Nothing here writes, resets, runs an actuator or unlocks a security level.

## Can the Maddox send these? (as of Dec 13 2026)

**No, as far as the evidence shows.** Evidence, from the three RS2 Bluetooth captures and truck tests:

| What we have | What it shows |
|---|---|
| Single read `AD 42 [32 00 mode pid]` | One byte of PID, no CAN address, no room for a 2-byte identifier. The Mode 06 probe (`42 [32 00 06 mid]`, Dec 12) came back as a Mode 01 reply, so the dongle does not pass the mode byte to the truck as sent |
| Stream `AD 42 [64 00 01 pids…]` | Mode 01 only |
| `0x80` tunnel, fn `64` / fn `65` sub `03` `05` `06` | High-level jobs: vehicle select, list modules, read codes, erase codes. Modules are named by the dongle's own IDs (1 = PCM, 0x153 = FCM), not CAN addresses. This is a menu of built-in jobs, not a raw pass-through |
| Service checks `AD 61 [id 04]` / `AD 62` | Built-in jobs by number. Id `0x2B` is the dongle's own trans temp job, and on this truck it is refused (`C2 02`). RS2 shows N/A |

No captured or documented command carries a raw request (CAN header + service + identifier). So none of the candidates below can be sent through the Maddox today. It is a firmware limit, not something the page can fix.

What would change this: a capture of RS2 or another Innova app doing something that is clearly a raw request. RS2 shows no enhanced live data for this truck, so there is nothing on this truck to capture. We will **not** probe unknown tunnel functions or sub-codes: sub `06` is erase, so an unknown one could also write.

Optional closing check (read-only, documented envelope only): `AD 43`, `AD 42 [32 00 21 72]`, `AD 45`. That's the same single-read frame the page already uses, with service `21` and local ID `72` in place of `01`/PID. Expected result: a refusal or a Mode 01 reply, like the Mode 06 probe. Only a reply that echoes `61 72` would count as evidence of pass-through.

## Where they work: an ELM327-type BLE adapter

A standard adapter (Vgate iCar Pro BLE 4.0, or OBDLink CX) accepts `ATSH7E1` then `2172` and returns the raw reply. The page already falls back to ELM327 mode when the dongle isn't an Innova. With one of those, read in Park, parked, at most one request a second, one at a time, and stop on any negative reply (`7F …`).

## Candidates, by Ken's priority

Confidence: **medium** = an official vendor list names this transmission or engine family. **Low** = only OBDb's pooled Chrysler list, which mixes in diesel and turbo items no Dakota has, so it doesn't prove this truck supports it.

| Priority | Item | Request (to → reply) | Decode | Sources | Confidence |
|---|---|---|---|---|---|
| 1 | Trans fluid temp (primary) | `21 72` to 7E1 → 7E9, reply `61 72 …` | 16-bit value ÷ 64 = °F. The byte position must be confirmed from a real reply (OBDb: bit 32 of the data; ScanGauge counts differently) | [ScanGauge 545RFE TFT, 2007-2010](https://www.scangauge.com/xgauge/545rfe-transmission-temperature/) (TXD 07E12172, MTH ×1/64); OBDb `DAKOTA_ATF_T_7E1` | **Medium-high**: an official list names the 545RFE for these years |
| 1 | Trans fluid temp (fallback) | `22 B0 10` to 7E0 → 7E8, reply `62 B0 10 A B` | (256A+B) ÷ 64 = °F | [ScanGauge, 2007-2011 Wrangler 3.8L](https://www.scangauge.com/support/x-gauge-commands/dodge-chrysler-jeep/) (TXD 07E022B010); [ramforum, 2016 Ram, confirmed by owner](https://www.ramforum.com/threads/transmission-temperature-pid.151001/); OBDb `DAKOTA_ATF_T_VAR_1` | Medium: same computer family, other transmission. Try only if `21 72` is refused |
| 2 | Short-term knock retard | `22 01 AE` to 7E0 | 16-bit ÷ 2 = degrees | OBDb `DAKOTA_SHORT_TERM_KNOCK` | Low |
| 3 | Knock sensor 1 / 2 voltage | `22 01 A9` / `22 01 AA` to 7E0 | 16-bit ÷ 13107 = volts | OBDb `DAKOTA_KNOCK_SENS_1/2` | Low |
| 4 | Per-cylinder misfire | Mode 06 (Chrysler test IDs, see the 2007-2010 Chrysler Mode 06 PDF linked in Ken's research) | per the PDF | Chrysler Mode 06 reference | Medium for the method, unverified for this calibration. Not live counters: test results updated per drive cycle. **Not reachable through the Maddox** (Dec 12 probe) |
| 5 | Line pressure (and duty cycle) | `21 17` to 7E0 | pressure = byte at bit 16, psi; duty = 16-bit ÷ 655 % | OBDb `DAKOTA_LINE_P` | Low |
| 6 | Torque converter slip | `22 B0 28` to 7E0 | signed 16-bit × 9 ÷ 640 = rpm | OBDb `DAKOTA_TQ_CONV_SLIP_VAR_1` | Low |

Other OBDb candidates that are relevant to a gas 4.7 (all low confidence): output shaft speed `21 CA` (7E0), TCC lock status `22 B0 9B` (7E0, no meaning for the values), current gear `22 3C 22` (7E1, no meaning for the values), A/C high-side pressure `21 A7` (7E0).

Not found anywhere with a source: ABS wheel speeds and TPMS pressures for this truck (OBDb's `22 17 37…` wheel speeds sit with the PCM and are from newer platforms), long-term knock retard.

## Sources and credit

- OBDb Dodge Dakota signal set, by OBDb contributors, CC BY-SA 4.0: https://github.com/OBDb/Dodge-Dakota (`signalsets/v3/default.json`, read Dec 13 2026). OBDb asks anyone building a product with its data to contact them first. This page is a personal, non-commercial tool.
- ScanGauge X-Gauge lists: https://www.scangauge.com/support/x-gauge-commands/dodge-chrysler-jeep/ and the 545RFE entry above.
- Research drop from ChatGPT (Dec 12 2026, "Research Drop 01"): its 22-row candidate list matches the OBDb file above. Rows were checked against the OBDb source and ScanGauge.

## Test log

| Date | Adapter | Request | Reply (hex) | Result |
|---|---|---|---|---|
| – | – | – | – | Nothing tested yet |
