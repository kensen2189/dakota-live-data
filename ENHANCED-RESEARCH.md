# Chrysler enhanced data: research record

Dodge-specific ("enhanced") data the truck may offer beyond standard OBD2 Mode 01, and whether the page can reach it.
Truck: 2008 Dakota, 4.7L V8, automatic (545RFE expected, not yet confirmed), CAN bus.

**Nothing in this file has been read from the truck.** Everything here is a published *candidate*. Values that are confirmed on the truck live in [REGISTER.md](REGISTER.md). A candidate moves there only after a real reply has been decoded and checked for plausibility (cold soak near outside temperature, steady warm-up, and so on).

Everything listed is a read request: KWP2000 service `21` (read data by local ID) or UDS service `22` (read data by identifier). Nothing here writes, resets, runs an actuator or unlocks a security level.

## Can the Maddox send these? (as of Dec 13 2026)

**Not with any command we know of.** That is an inference, not proof: the captures show only the commands RS2 uses on this truck, not every command the firmware supports. The next step is to read the RS2 Android app offline (JADX) for its full command table. Evidence so far, from the three RS2 Bluetooth captures and truck tests:

| What we have | What it shows |
|---|---|
| Single read `AD 42 [32 00 mode pid]` | One byte of PID, no CAN address, no room for a 2-byte identifier. The Mode 06 probe (`42 [32 00 06 mid]`, Dec 12) came back as a Mode 01 reply, so the dongle does not pass the mode byte to the truck as sent |
| Stream `AD 42 [64 00 01 pids…]` | Mode 01 only |
| `0x80` tunnel, fn `64` / fn `65` sub `03` `05` `06` | High-level jobs: vehicle select, list modules, read codes, erase codes. Modules are named by the dongle's own IDs (1 = PCM, 0x153 = FCM), not CAN addresses. This is a menu of built-in jobs, not a raw pass-through |
| Service checks `AD 61 [id 04]` / `AD 62` | Built-in jobs by number. Id `0x2B` is the dongle's own trans temp job, and on this truck it is refused (`C2 02`). RS2 shows N/A |

No captured or documented command carries a raw request (CAN header + service + identifier). So none of the candidates below can be sent through the Maddox today. Whether that's a hard firmware limit is still **unproven** until the app's command table has been read.

What would change this: a capture of RS2 or another Innova app doing something that is clearly a raw request. RS2 shows no enhanced live data for this truck, so there is nothing on this truck to capture. We will **not** probe unknown tunnel functions or sub-codes: sub `06` is erase, so an unknown one could also write.

Optional closing check (read-only, documented envelope only): `AD 43`, `AD 42 [32 00 21 18]`, `AD 45`. That's the same single-read frame the page already uses, with service `21` and local ID `18` in place of `01`/PID. Expected result: a refusal or a Mode 01 reply, like the Mode 06 probe. Only a reply that echoes `61 18` would count as evidence of pass-through.

## Where they work: an ELM327-type BLE adapter

A standard adapter (Vgate iCar Pro BLE 4.0, or OBDLink CX) accepts `ATSH7E1` then `2118` (or `2172`) and returns the raw reply. The page already falls back to ELM327 mode when the dongle isn't an Innova. With one of those, read in Park, parked, at most one request a second, one at a time, and stop on any negative reply (`7F …`).

## Candidates, by Ken's priority

How each is graded:
- **A**: a real reply from a Dakota of the same generation (2005-2011) is on record.
- **B**: an official vendor list names this transmission or engine family for 2007-2010.
- **C**: only OBDb's pooled list. That file mixes in diesel, turbo and newer-platform items no 2008 Dakota has, so being in it doesn't show that this truck supports it.

| Priority | Item | Request (to → reply) | Decode | Evidence | Grade |
|---|---|---|---|---|---|
| 1 | Trans fluid temp | `21 18` to 7E1 → 7E9, reply `61 18 A B …` | (256A+B) ÷ 64 − 40 = °F | OBDb test case from a **2006 Dakota**: replies `61 18 1E 78 04` = 81.9 °F and `61 18 1E AF 04` = 82.7 °F (`tests/test_cases/2006/commands/7E1.7E9.2118`). On that truck, 7E1 refused `21 5C`, `22 04FE`, `22 5503` and `22 5504` | **A** (2006, same generation; 2008 not yet confirmed) |
| 1 | Trans fluid temp, alternate | `21 72` to 7E1 → 7E9, reply `61 72 …` | 16-bit ÷ 64 = °F. Byte position to confirm from a real reply | [ScanGauge "545RFE Transmission Temperature", 2007-2010](https://www.scangauge.com/xgauge/545rfe-transmission-temperature/) (TXD 07E12172, MTH ×1/64); OBDb `DAKOTA_ATF_T_7E1` | **B** |
| 1 | Trans fluid temp, fallback | `22 B0 10` to 7E0 → 7E8 | (256A+B) ÷ 64 = °F | [ScanGauge, 2007-2011 Wrangler 3.8L](https://www.scangauge.com/support/x-gauge-commands/dodge-chrysler-jeep/); [ramforum, 2016 Ram](https://www.ramforum.com/threads/transmission-temperature-pid.151001/) | **B−** (same computer family, different transmission) |
| 2 | Short-term knock retard | `22 01 AE` to 7E0 | 16-bit ÷ 2 = degrees | OBDb only. AeroForce lists short- and long-term knock retard for "2007+ Dakota" but gives no request IDs | **C** (the data exists, the address is unconfirmed) |
| 3 | Knock sensor 1 / 2 voltage | `22 01 A9` / `22 01 AA` to 7E0 | 16-bit ÷ 13107 = V | OBDb only. AeroForce lists knock sensor 1 and 2 voltages for "2007+ Dakota" | **C** |
| 4 | Per-cylinder misfire | Mode 06, OBDMID `A2`-`A9` (cyl 1-8), TID `0C` = counts for the last/current drive cycle, TID `0B` = weighted average | Scaling ID 24 (counts) | Chrysler Mode 06 2007-2010 document: the 2009 and 2010 V6/V8 tables name the Dakota (ND). The 2008 section in the copy we have covers other models, so 2008 isn't listed there | **B** for the method. Not live counters. **The Maddox returned Mode 01 data to a Mode 06 request (Dec 12)** |
| 5 | Line pressure | `21 17` to 7E0 | byte at bit 16 = psi (duty cycle: 16-bit ÷ 655 %) | OBDb only. AeroForce lists line pressure for Platform 2 | **C** |
| 6 | Torque converter slip | `22 B0 28` to 7E0 | signed 16-bit × 9 ÷ 640 = rpm | OBDb only. AeroForce lists TCC slip for Platform 2 | **C** |

Other OBDb rows relevant to a gas 4.7 (all grade C): output shaft speed `21 CA` (7E0), TCC lock status `22 B0 9B` (7E0, meaning of values unknown), current gear `22 3C 22` (7E1, meaning unknown; `22 5503` was refused on the 2006 Dakota), A/C high-side pressure `21 A7` (7E0).

Not usable: OBDb's wheel-speed, turbo, EGR, DPF, fuel-rail and cylinder-fuel rows come from other platforms (diesel, turbo, MDS Hemi). No source gives ABS wheel speeds or TPMS pressures for this truck.

AeroForce Interceptor manual v3.8.5 (Ken's copy, Dec 13): "Platform 2: 2007+ Durango, 2007+ Dakota …" lists knock retard (short/long term), knock sensor voltages 1 and 2, line pressure, trans temp, TCC slip/state, gear, shift time and total misfires. That is good evidence these values exist in the 2008 Dakota's computer, but it gives no request IDs.

Maddox MRBT manual (HF 70894, 2025 edition): safety and basic setup only, with no protocol or feature details.

## Sources and credit

- OBDb Dodge Dakota signal set, by OBDb contributors, CC BY-SA 4.0: https://github.com/OBDb/Dodge-Dakota (`signalsets/v3/default.json`, read Dec 13 2026). OBDb asks anyone building a product with its data to contact them first. This page is a personal, non-commercial tool.
- ScanGauge X-Gauge lists: https://www.scangauge.com/support/x-gauge-commands/dodge-chrysler-jeep/ and the 545RFE entry above.
- AeroForce Interceptor user manual v3.8.5, Chrysler section (Ken's PDF).
- Chrysler Mode $06 2007-2010 application charts (Ken's PDF, from scannerdanner).
- OBDb Dodge-Dakota repo zip (Ken's copy, Dec 13): `tests/test_cases/2006` and `2012` hold real Dakota replies; 2012 shows only standard PIDs.
- Research drop from ChatGPT (Dec 12 2026, "Research Drop 01"): its 22-row candidate list matches the OBDb file above. Rows were checked against the OBDb source and ScanGauge.

## Test log

| Date | Adapter | Request | Reply (hex) | Result |
|---|---|---|---|---|
| – | – | – | – | Nothing tested yet |
