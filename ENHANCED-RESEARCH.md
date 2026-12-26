# Chrysler enhanced data: research record

Dodge-specific ("enhanced") data the truck may offer beyond standard OBD2 Mode 01, and whether the page can reach it.
Truck: 2008 Dakota, 4.7L V8, automatic (545RFE expected, not yet confirmed), CAN bus.

**Nothing in this file has been read from the truck.** Everything here is a published *candidate*. Values that are confirmed on the truck live in [REGISTER.md](REGISTER.md). A candidate moves there only after a real reply has been decoded and checked for plausibility (cold soak near outside temperature, steady warm-up, and so on).

Everything listed is a read request: KWP2000 service `21` (read data by local ID) or UDS service `22` (read data by identifier). Nothing here writes, resets, runs an actuator or unlocks a security level.

## Can the Maddox send these? (updated Dec 13 2026, after reading the RS2 app)

The RepairSolutions2 Android app (v2.7.6) was decompiled offline. Nothing was sent to the dongle or the truck. What its code shows:

- **Proven:** the app classes "Dongle425" (Ken's Maddox) as a *dongle VCI* tool. Its raw pass-through protocol (frames starting `0xAE`, used to send arbitrary CAN requests with Chrysler databases) is used only for other Innova tools. With a dongle VCI tool the app only asks the firmware for numbered items, and the firmware builds the vehicle request itself.
- **Proven:** the full list of `AD` commands and `0x80` tunnel functions (group/sub). None of the read functions carries a raw CAN/KWP/UDS request. Switching the dongle to pass-through (`AD EE`) is gated per tool and is not something we will try.
- **Proven:** `AD 61` / `AD 62` (what this page called "service checks") are the app's *OEM PID* commands. Item IDs are little-endian 16-bit numbers, and values come back as 8-byte doubles. For Chrysler the app asks for item 1067 (`0x042B`, trans fluid temp) and TPMS items 1071-1074 and 1104-1107. On Ken's truck `0x042B` was refused and the TPMS items were N/A or unsupported (Dec 12). So the firmware has its own trans temp job, and it doesn't support this truck.
- **Correction:** Mode 06 has a command. The app reads it with `AD 05` (no data) = "Get raw SID6". Our Dec 12 probe used `AD 42`, which is Mode 01 only. That's why it failed.

### Second pass (Dec 13 2026, checking an independent review of the same APK)

Confirmed from the code:

- **Firmware gate on Mode 06.** RS2 only runs Modes 05/06/08 on this dongle when `firmware >= 01.06.03` (`supportedModes568` in its Dongle425 config). The `AD E1` reply holds three 16-byte ASCII fields: bootloader, firmware, database. RS2's own reply builder writes them in that order too. The page logs the fields in order, so its line "V01.00.18 / V01.05.22" means bootloader 01.00.18 and **firmware 01.05.22**. That's below 01.06.03, so RS2 never offers Mode 06 on this dongle. It's at or above the FCA threshold (01.05.18).
- **Mode 06 packet.** RS2's legacy JS `getRawSid6` sends opcode `MODE_6 = 5` with no data, waits up to 120 s, and retries twice. It returns the raw body. The page's v28 `mode06()` sends `AD 05` with no data, a 120 s timeout, and expects `DA 06`. That's the same request with no retries. The native Kotlin `getMonitorTestResults()` for dongles is unimplemented, so the JS path is the right one. Dongle425 uses that path because it never enters the SDK flow (next point).
- **"Dongle PassThru" profile.** The native `ToolProfileCatalog` maps product IDs to profiles, and its `D201PassThru` profile lists 1060 (0x0424) and 1061 (0x0425) with OemLiveData. RS2 only uses that native SDK flow when the tool's frontend config has `supportedPassThru` and the firmware meets it (`checkPassThruModeSupport` sets `toolSupportSdkFlow`). The Dongle425 config has no `supportedPassThru`, so RS2 never switches this dongle to pass-through. In this app version only handhelds (firmware 25.x) carry it. The shared product ID probably covers a newer "D201" pass-through dongle (a guess; the name isn't explained in the code).
- **Firmware updates.** For dongles, RS2 asks Innova's server (`checkUpgradeFirmware`, with chip ID, product ID and the version strings) on every pairing, and shows an update prompt if one exists. Ken has paired many times and hasn't reported a prompt.
- **Bundled databases.** `innova.db` (ymme, vin_decode, wmi_decode, dtc_dtc, enumeration) and `generic.db` (28 tables: generic Mode 01/09 items, formulas, DTC text, drive cycles, ymme, vin_decode) have no Chrysler enhanced items. Every `livedata_itemid` command is Mode 01. The 2008 Dakota appears only as a vehicle row (3.7L V6, 4.7L V8) and in drive-cycle procedures (CAT, CCM, ECT, EGR, EVAP, FUEL, O2S). Chrysler OEM data downloads at runtime and is used only by pass-through tools.

Hypotheses, not proven:

- `AD 05` on firmware 01.05.22 might still answer (the gate is in the app, not proven in the firmware), or the dongle might refuse it. Only a read on the truck tells. It's read-only and is RS2's own command.
- Innova's server may have no newer firmware for this unit, which is why no prompt ever appeared. A newer firmware might lift the Mode 06 gate. Neither is known.

### Third pass (Dec 13 2026): refusal codes and OEM item discovery

Confirmed from the code:

- **Refusal codes.** `C2 xx` = `00` no protocol, `02` no vehicle data, `03` invalid parameter, `04` not supported, `05` general error, `06` process not ready, `07` upgrade write fail. Only `04` means "not supported". The page's service checks labeled every `C2` as "Not supported", which was wrong.
- **What RS2 does with `C2 06`.** It waits 1 s and asks again (up to twice for a single item). In its scan it then waits 2 s and redoes vehicle discovery. So "process not ready" is a timing/link state, not a verdict.
- **A positive `61` answer of `00 00`** is RS2's own "truly not supported" (`rT.emptyHex "0000"`). The page's earlier `00 00` answers (Dec 12, engine off) are real "no" answers for those items. RS2's own capture got `C2 02` (no vehicle data) for trans temp `0x042B`.
- **All-items discovery.** Both of RS2's encoders treat a `61` payload of the single byte `01` as "list every OEM item": the legacy JS builder (`getOemSupportedPidList` with an empty list sends `[01]`) and the native `VciOemLiveDataFormat.allIdsPayload()`. With a list, the payload is LE16 IDs, and the reply has one LE16 ID per asked item (`0000` = no). The native `discoverOemItems()` only runs in the SDK flow, which Dongle425 never enters, and no legacy caller in v2.7.6 sends the empty list. So the request is in RS2's code for this protocol but RS2 doesn't use it on this dongle.
- **What discovery can find.** The IDs name items in RS2's OFM table (service and maintenance items: mileage, oil life, brake pads, trans fluid temp, TPMS pressures, sensor IDs, sensor batteries and temps). It is not a list of engine or transmission PIDs, so knock, line pressure and TCC slip won't come from it.
- **RS2's Chrysler item list** (the request it really sends for this make): 1027 mileage, 1067 trans fluid temp, TPMS 1071-1074, 1099-1102, 1103, 1115-1118, 1120, 1166-1169.

Hypotheses: the Dec 12 7 PM `C2 06` answers came from asking while the dongle was busy or before its vehicle link settled. `61 [01]` might list items, or answer `C2 03`/`C2 04` on this firmware.

### RS2 capture, Dec 12 2026 9:34 PM (Ken's phone, decoded privately)

What RS2 sent and got on Ken's truck (read-only session: pair, live data, service checks, emissions monitors):

- `AD E1` reply body = 32 bytes: `V01.00.18` padded to 16, then `V01.05.22` padded to 16. No database field. Bootloader 01.00.18, firmware 01.05.22, now confirmed from the raw bytes.
- `AD E7` -> `DA E8 [25 04]`: product ID 0x0425.
- Service checks, one item per `61` request:
  - Brake `0x0419`, oil life `0x041D` and oil level `0x0437` each answered `00 00` (not supported). Oil life and oil level came after one or two `C3` keep-alives.
  - Trans temp `0x042B` answered `25 00`, a reference the dongle hands back, not an echo. RS2 then sent `62 [25 00]` and got `C2 02` (no vehicle data). The dongle has a trans temp request for this truck, and the truck didn't answer it.
  - Tire pressure `0x042F`: about 10 s of `C3` keep-alives, and no answer ever came. RS2 stopped waiting after about 6.5 s.
  - There was no `C2 06` this time, and RS2 sent no retries.
- Before the service checks RS2 read vehicle speed (PID 0D = 0) and battery (`3C 02` = 12.534 V).
- Emissions Monitors used `AD 01` (vehicle data buffer, 2491 bytes) and `AD 3F` (`DA 40 [03 00 07 00 0A 00 00]`: zero codes in modes 03, 07 and 0A). There was no `AD 05`, which fits the firmware gate.
- The firmware update link lives in RS2's side menu: tap the "SCAN TOOL PAIRED" row (the arrow expands it). It shows Serial #, Tool ID, Firmware, Bootloader and "Check for Updates" (dongles only). The update check itself is an internet call, not Bluetooth.

### Official firmware check, Dec 12 2026 9:40 PM

Ken tapped Check for Updates in RS2. RS2 answered "Firmware up to date, V01.05.22". Over Bluetooth, RS2 only read the dongle's versions (`AD E1`) and its chip ID (`AD E5`, 16 bytes; this is the serial shown in the app, kept private). The update question itself goes to Innova's server over the internet (`checkUpgradeFirmware` with chip ID, product ID and versions), so it isn't in the Bluetooth capture. Result: no official update exists for this unit, and the Mode 05/06/08 firmware gate (01.06.03) stays closed in RS2.

What's still free to try on the Maddox (all read-only, all from RS2's own command set):
1. The page's Read Mode 06 button (`AD 05`), once, parked after a warm drive. The gate lives in the app, so the firmware might still answer, or refuse.
2. The experimental all-items request `AD 61 [01]`. At best it lists service or TPMS items.

Not possible on the Maddox: trans temp (the truck doesn't answer the dongle's own request), knock, line pressure and TCC slip. Those need an ELM327-type adapter.

### Adapter check: OBDLink CX vs Vgate iCar Pro BLE (Dec 13 2026)

From OBDLink's developer notes for the CX (Ken's PDF, dated Jul 16 2025):
- BLE 5.1 only (no Classic). Its UART service is `FFF0`, with notify `FFF1` and write `FFF2`, the same UUIDs this page already scans for.
- STN chip (ELM327-compatible command set, plus ST commands). HS-CAN on pins 6/14, which is what the Dakota's PCM uses.
- Bonding is allowed only in the first 5 minutes after it's plugged in. The PIN for older BLE stacks is 123456.
- MTU up to 247; on a default 23-byte MTU, a write carries at most 20 bytes. ELM commands are shorter than that.
- Sleep current under 2 mA, so it can stay plugged in. That matters while the battery drain is still being chased.

Both adapters can send the same requests. Trans temp `21 18` to 7E1 (grade A), Mode 06 misfire (standard J1979 `06 A2`-`06 A9`), and the grade C knock, line pressure and TCC slip candidates all depend on the truck, not on the adapter.

The Chrysler Mode 06 PDF Ken re-sent is the same file as before. It names the Dakota (ND) for 2009 and 2010 (NGC4), with MIDs A2-A9, TID 0B (EWMA) and 0C (counts), scaling 24. 2008 isn't named, so a 2008 Dakota answer still needs a real read.

Not done, on purpose: no spoofed tool IDs, no firmware changes, no pass-through switch (`AD EE`), and nothing sent to the truck from this research.

So for trans temp, knock, line pressure and TCC slip there's still no documented path through the Maddox. Per-cylinder misfire counts (Mode 06) via `AD 05` are the one possible exception, untested and gated by firmware in RS2.

Proposed read-only test: `AD 05 00 sum`, with a long timeout (the app allows 120 s). A pass is a `DA 06` reply with raw Mode 06 bytes. Decode OBDMIDs A2-A9, TID 0C (misfire counts per cylinder) and TID 0B (weighted average).

Never send these (writes, resets, tests or firmware): `AD 06` (Mode 08), `3E`, `4A`, `72`, `8C`-`8E`, `E2`-`E7`, `EE`, `F0`-`F3`, or the tunnel's erase/set subs.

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
| 4 | Per-cylinder misfire | Mode 06, OBDMID `A2`-`A9` (cyl 1-8), TID `0C` = counts for the last/current drive cycle, TID `0B` = weighted average | Scaling ID 24 (counts) | Chrysler Mode 06 2007-2010 document: the 2009 and 2010 V6/V8 tables name the Dakota (ND). The 2008 section in the copy we have covers other models, so 2008 isn't listed there | **B** for the method. Not live counters. The Dec 12 probe used the wrong command (`AD 42`). The RS2 app reads Mode 06 with `AD 05`, which is not yet tested |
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
