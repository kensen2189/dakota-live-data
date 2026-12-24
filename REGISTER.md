# Dakota parameter register

What the page can read from the 2008 Dakota (4.7L V8) through the Maddox dongle, where each value comes from, and how sure we are of it.
Generated from `obd.js`. Everything listed here is read-only.

**Kind**: *measured* is a sensor reading. *calculated* is worked out by the engine computer from other inputs. *commanded* is what the computer is asking for, not a sensor. *status* is a state or a counter.

**Confidence**: a standard SAE J1979 formula that the truck lists as supported and that returned plausible values in real logs is high confidence. Anything else says why not.

## Standard engine sensors (Mode 01)

| Name | Module | Service / PID | Formula | Units | Kind | Source | Truck lists it | Read on the truck |
|---|---|---|---|---|---|---|---|---|
| Engine RPM | PCM | 01 0C | (256A+B)/4 | rpm | measured (confirmed) | Crank sensor | yes | yes, Dec 12 2026 logs |
| Vehicle speed | PCM | 01 0D | A km/h, shown in mph | mph | measured (confirmed) | Speed sensor | yes | yes, Dec 12 2026 logs |
| Engine load | PCM | 01 04 | 100A/255 | % | calculated (confirmed) | PCM load model | yes | yes, Dec 12 2026 logs |
| Absolute load | PCM | 01 43 | 100(256A+B)/255 | % | calculated (confirmed) | PCM load model | yes | yes, Dec 12 2026 logs |
| Timing advance | PCM | 01 0E | A/2-64 degrees | ° | commanded (confirmed) | Spark timing the PCM commands | yes | yes, Dec 12 2026 logs |
| Run time since start | PCM | 01 1F | 256A+B seconds | s | status (confirmed) | Counter | yes | yes, Dec 12 2026 logs |
| Coolant temp | PCM | 01 05 | A-40 C, shown in F | °F | measured (confirmed) | Coolant sensor | yes | yes, Dec 12 2026 logs |
| Intake air temp | PCM | 01 0F | A-40 C, shown in F | °F | measured (confirmed) | Intake air sensor | yes | yes, Dec 12 2026 logs |
| Outside air temp | PCM | 01 46 | A-40 C, shown in F | °F | measured (confirmed) | Outside temp sensor, via the bus | yes | yes, Dec 12 2026 logs |
| Catalyst temp B1 | PCM | 01 3C | (256A+B)/10-40 C | °F | calculated (confirmed) | Modeled: no catalyst temp sensor. B1 and B2 read the same on the truck | yes | yes, Dec 12 2026 logs |
| Catalyst temp B2 | PCM | 01 3D | (256A+B)/10-40 C | °F | calculated (confirmed) | Modeled: no catalyst temp sensor. B1 and B2 read the same on the truck | yes | yes, Dec 12 2026 logs |
| Manifold pressure | PCM | 01 0B | A kPa | kPa | measured (confirmed) | MAP sensor | yes | yes, Dec 12 2026 logs |
| Barometric pressure | PCM | 01 33 | A kPa | kPa | calculated (confirmed) | Chrysler learns baro from the MAP sensor at key-on and wide-open throttle | yes | yes, Dec 12 2026 logs |
| Air flow rate | PCM | 01 10 | (256A+B)/100 g/s | g/s | measured (unsupported) | Not on this truck (speed-density, no MAF) | no | no |
| Throttle position | PCM | 01 11 | 100A/255 | % | measured (confirmed) | Throttle sensor | yes | yes, Dec 12 2026 logs |
| Relative throttle | PCM | 01 45 | 100A/255 | % | calculated (confirmed) | Throttle relative to its learned closed position | yes | yes, Dec 12 2026 logs |
| Commanded throttle | PCM | 01 4C | 100A/255 | % | commanded (confirmed) | Electronic throttle target | yes | yes, Dec 12 2026 logs |
| Gas pedal position | PCM | 01 49 | 100A/255 | % | measured (confirmed) | Pedal sensor 1 | yes | yes, Dec 12 2026 logs |
| Gas pedal position 2 | PCM | 01 4A | 100A/255 | % | measured (confirmed) | Pedal sensor 2 | yes | yes, Dec 12 2026 logs |
| Throttle position B | PCM | 01 47 | 100A/255 | % | measured (confirmed) | Throttle sensor 2 | yes | yes, Dec 12 2026 logs |
| Commanded EGR | PCM | 01 2C | 100A/255 | % | commanded (confirmed) | EGR command (this engine has no EGR valve, reads about 0) | yes | yes, Dec 12 2026 logs |
| EGR error | PCM | 01 2D | (A-128)*100/128 | % | calculated (confirmed) | EGR error | yes | yes, Dec 12 2026 logs |
| Short fuel trim B1 | PCM | 01 06 | (A-128)*100/128 | % | calculated (confirmed) | PCM fuel correction | yes | yes, Dec 12 2026 logs |
| Short fuel trim B2 | PCM | 01 08 | (A-128)*100/128 | % | calculated (confirmed) | PCM fuel correction | yes | yes, Dec 12 2026 logs |
| Long fuel trim B1 | PCM | 01 07 | (A-128)*100/128 | % | calculated (confirmed) | PCM learned fuel correction | yes | yes, Dec 12 2026 logs |
| Long fuel trim B2 | PCM | 01 09 | (A-128)*100/128 | % | calculated (confirmed) | PCM learned fuel correction | yes | yes, Dec 12 2026 logs |
| Fuel system | PCM | 01 03 | bit field A | – | status (confirmed) | Open or closed loop | yes | yes, Dec 12 2026 logs |
| Commanded air/fuel | PCM | 01 44 | (256A+B)/32768 | λ | commanded (confirmed) | Air/fuel ratio target | yes | yes, Dec 12 2026 logs |
| Fuel level | PCM | 01 2F | 100A/255 | % | measured (confirmed) | Fuel level sender | yes | yes, Dec 12 2026 logs |
| O2 bank 1 upstream | PCM | 01 14 | A/200 V | V | measured (confirmed) | Upstream O2 sensor | yes | yes, Dec 12 2026 logs |
| O2 bank 2 upstream | PCM | 01 18 | A/200 V | V | measured (confirmed) | Upstream O2 sensor | yes | yes, Dec 12 2026 logs |
| O2 bank 1 downstream | PCM | 01 15 | A/200 V | V | measured (confirmed) | Downstream O2 sensor | yes | yes, Dec 12 2026 logs |
| O2 bank 2 downstream | PCM | 01 19 | A/200 V | V | measured (confirmed) | Downstream O2 sensor | yes | yes, Dec 12 2026 logs |
| EVAP purge | PCM | 01 2E | 100A/255 | % | commanded (confirmed) | Purge valve duty | yes | yes, Dec 12 2026 logs |
| EVAP pressure | PCM | 01 32 | signed(256A+B)/4 Pa | Pa | measured (unsupported) | Not on this truck | no | no |
| Miles with check engine light on | PCM | 01 21 | 256A+B km, shown in mi | mi | status (confirmed) | Counter | yes | yes, Dec 12 2026 logs |
| Miles since codes cleared | PCM | 01 31 | 256A+B km, shown in mi | mi | status (confirmed) | Counter | yes | yes, Dec 12 2026 logs |
| Warm-ups since codes cleared | PCM | 01 30 | A | – | status (confirmed) | Counter | yes | yes, Dec 12 2026 logs |
| Module voltage | PCM | 01 42 | (256A+B)/1000 V | V | measured (confirmed) | Voltage the PCM sees | yes | yes, Dec 12 2026 logs |

Status-only PIDs the truck lists but the page does not show as gauges: 01 (check engine light and monitors, shown on the Codes page), 13 (which O2 sensors exist; the truck answers 33 = B1S1, B1S2, B2S1, B2S2, decoded by the sensor sweep), 1C (OBD standard), 41 (monitors this drive cycle; the dongle returned an empty reply when streamed).

## Read by the dongle itself (Innova protocol)

| Name | Command | Formula | Units | Kind | Confidence |
|---|---|---|---|---|---|
| Battery voltage at the OBD plug | AD 3C [02] → DA 3D [mV LE16] | (A + 256B)/1000 | V | measured (dongle) | High. Seen in RS2's battery and alternator tests (capture of Dec 12 2026), about 20 ms per reading |
| Engine RPM (dongle) | AD 3C [01] → DA 3D [LE16] | raw value = rpm | rpm | measured | Medium. Seen in RS2's capture, not yet compared side by side with PID 0C |
| Mode 06 test results (misfire counts per cylinder, catalyst, O2, EVAP monitors) | AD 05, no data → DA 06 [raw Mode 06 body] | SAE J1979 records: OBDMID, TID, unit ID, value, min, max | per unit ID | status | Medium. Command found in the RS2 app's code (GET_RAW_SID6) on Dec 13 2026; not yet read on the truck. The Dec 12 attempt used AD 42, which only does mode 01 |
| VIN | AD 40 | ASCII | – | status | High |
| Supported PID list | AD 41 | raw PID bytes | – | status | High |

## Other modules (codes only)

Codes come through the dongle's 0x80 tunnel (read with fn 65 sub 05, erase with sub 06 behind a confirmation). Live data from these modules is **not** available: RS2 itself shows no live data for them on this truck.

| Module ID | Name | Confidence |
|---|---|---|
| 0x01 | PCM (engine and transmission) | High |
| 0x03 | ABS | High |
| 0x04 | ORC (airbags) | High. Codes are read only. The page never sends anything else to this module |
| 0x11 | WCM / TPMS | High |
| 0x09 | CCN (instrument cluster) | High |
| 0x153 | FCM (front control module) | High |
| 0x08, 0x31, 0x0B, 0xB2, 0x132 | Unknown, shown with "?" | Low. Not named in the capture. 0xB2 reported B1051 |

## Enhanced reads (ELM327/STN adapters only, all UNCONFIRMED)

Read-only service 21/22 requests sent to one module. They need an ELM327-type adapter such as an OBDLink CX; the Maddox can't send them. Each entry has its own address, echo check, byte count and formula, and they are never merged. None has been read on this truck yet.

| Name | Address | Request | Expected echo | Formula | Units | Source |
|---|---|---|---|---|---|---|
| Trans temp, 7E1 21 72 | 7E1 | 2172 | 6172 | (256A+B)/64 | °F | ScanGauge X-Gauge list, entry for the 545RFE 2007-2010 |
| Trans temp, 7E1 21 18 | 7E1 | 2118 | 6118 | (256A+B)/64 - 40 | °F | OBDb, real reply from a 2006 Dakota (61 18 1E 78 04 = 81.9 °F) |
| Trans temp, 7E0 21 18 | 7E0 | 2118 | 6118 | (256A+B)/64 | °F | OBDb listing as reviewed by Ken and ChatGPT (engine-side address) |
| **Line pressure, 7E0 21 17** (live on the main page since v38; matched to the truck Dec 23 while parked, not yet on a drive) | 7E0 | 2117 | 6117 | byte 2 = measured, byte 4 = requested, (256A+B)/655 = solenoid duty % | psi | Ken's Dec 23 recordings, OBDb Dodge-Dakota definition |
| Trans temp, 7E0 22 B0 10 | 7E0 | 22B010 | 62B010 | (256A+B)/64 | °F | ScanGauge X-Gauge list, 2007-2011 Wrangler 3.8L (same PCM family) |
| Knock item, 7E0 22 01 AE | 7E0 | 2201AE | 6201AE | raw only (scaling not sourced) | – | OBDb pooled Chrysler list (grade C) |
| Knock item, 7E0 22 01 A9 | 7E0 | 2201A9 | 6201A9 | raw only (scaling not sourced) | – | OBDb pooled Chrysler list (grade C) |
| Knock item, 7E0 22 01 AA | 7E0 | 2201AA | 6201AA | raw only (scaling not sourced) | – | OBDb pooled Chrysler list (grade C) |
| Line pressure item, 7E1 21 17 | 7E1 | 2117 | 6117 | raw only (scaling not sourced) | – | OBDb pooled Chrysler list (grade C) |
| Converter slip item, 7E0 22 B0 28 | 7E0 | 22B028 | 62B028 | raw only (scaling not sourced) | – | OBDb pooled Chrysler list (grade C) |

Wanted, but no sourced request exists yet: Desired idle RPM, Commanded vs actual gear, Input and output shaft speed, Engine oil pressure and temperature, Individual wheel speeds, A/C refrigerant pressure.

## RS2 service checks (AD 61 [id 04], then AD 62)

| Check | ID | Truck's answer (Dec 12 2026) |
|---|---|---|
| Brake life | 0x19 | 00 00 = N/A |
| Oil life | 0x1D | 00 00 = N/A |
| Oil level | 0x37 | 00 00 = N/A |
| Transmission fluid temp | 0x2B | Dec 12: 25 00, then 62 refused (C2 02), RS2 shows N/A. Dec 15 (trans temp lab): WORKS when a short hello (AD 47, AD 48) comes right before 61 2B 04; only the first 62 after each hello answers. Engine off gives the placeholder -191. 8-byte double, °F = raw/64 (provisional; tracked ambient, warm-up and 148→153 °F at idle). On the main page since v34 |
| Tire pressure | 0x2F | keep-alives, then 00 00 = N/A |
| IDs 0x30–0x91 | – | C2 05, unsupported |

## Not available so far

Not reached with the dongle commands known so far (from RS2's traffic). Whether the dongle's firmware has other commands is not proven either way; the RS2 app is being studied.

These were on the wish list. None is invented here: each needs a documented address or captured traffic, and we have neither.

| Item | Why not |
|---|---|
| Transmission (545RFE) input/output speed, line pressure, gear, TCC slip, clutch volume indexes | Chrysler-specific data from the transmission side of the PCM. Trans temp itself now reads through the Maddox (see the service checks table). The rest needs a different adapter (Vgate iCar Pro or OBDLink) with AlfaOBD |
| ABS configuration, TPMS pressures | No live-data path in RS2 for this truck, and no captured addresses |
| Engine oil temp (PID 5C) | Not in the truck's supported list. The Tests tab sweep asks anyway |
| Air flow (PID 10), EVAP pressure (PID 32) | Not on this truck (speed-density engine, PID 32 not listed) |

## Limits

- **8 sensors per stream**: RS2 always sent at most 8 PIDs in one stream request (AD 42 [64 00 01 …]), and the page follows that. It is observed RS2 behavior, **not a proven limit of the adapter**. Longer lists have not been tried.
- **Speed**: the dongle sends about 3 frames a second, one PID per frame, so with 8 PIDs each one updates about every 2.7 s. RPM and speed are put in every group to update faster.
- **Recording length**: there is no cap. Rows are kept in memory and saved to the browser's storage (IndexedDB) every 15 seconds. At about one row a second, an hour is about 3,600 rows, roughly 1 MB. The practical limit is the phone's free storage. Keep the screen on (the page asks for a wake lock).

## Exports

Each recording can be downloaded as CSV or JSON. The JSON has the same rows plus this register's details for each sensor (pid, unit, kind, formula, source), the codes, monitors and the last battery and alternator tests. In both, a value appears only if it was read fresh in that second.
