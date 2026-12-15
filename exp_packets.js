// Maddox experiments: the ONLY packets the experiments page may send, from the reviewed test table (rev 2).
// Key = command byte + data bytes (hex). The page builds AD cmd len data sum8 from these and refuses anything else.
// 62 is the only exception: it is allowed with a 2-byte, non-zero item reference that the dongle itself just returned to 61.
// Excluded on purpose (never on this list): AD 06 (Mode 08 and actuations), 4A subs other than 06, 49, 3E, 70-75, FB,
// 8C-8E, E2-E6 and E5 (chip id), EE, F0-F3, 0x80 tunnel, 3C subs other than 01/02, any erase/reset/flash command.
// Removed in 2.0: AD 05 (Mode 06) and AD 04 (Mode 05). Both were refused with C2 04 on the truck on Dec 13 (recorded as rejected).
window.EXP_PACKETS={
 'E1:':'H, I1: bootloader, firmware and database version strings',
 'E7:':'H: product id',
 '47:':'I1, I4: clear vehicle discovery info (hello start)',
 '48:':'I1, I4: start vehicle discovery (hello finish)',
 '40:':'I1: VIN (masked everywhere)',
 '41:':'I1: supported Mode 01 PID list',
 '43:':'I2, I3, B0/B1/BQ, RPM fallback: reset the single-read / stream setup',
 '45:':'I3, trans temp lab: do the single read (vehicle speed or coolant)',
 '46:00':'I2, B0/B1/BQ, RPM fallback: stop the live stream',
 '46:01':'B0/B1/BQ, RPM fallback: start the live stream',
 '42:32 00 00 0D':'I3, trans temp lab: single read of vehicle speed (RS2 form)',
 '42:32 00 00 05':'trans temp lab: single read of coolant temp (same RS2 form as the speed read, Mode 01 PID 05)',
 '42:64 00 01 0C 05 0D 0B 11 06 07 42':'B0/B1/BQ, RPM fallback: proven DakotaScan stream (RPM, coolant, speed, MAP, TPS, STFT B1, LTFT B1, module voltage)',
 '3C:01':'Engine check, I1 (before discovery), engine-start watch after button 1: RPM measured by the dongle',
 '3C:02':'Engine check, link check before every test, I1: battery voltage at the plug',
 '61:01':'T4: OEM all-items list (list only, never followed by 62)',
 '61:2B 04':'T5: OEM item 0x042B, transmission fluid temp',
 '61:2F 04':'T10: OEM item 0x042F, tire pressure (RS2 Service Checks)',
 '4B:':'T6: IM readiness (offline-mode read)',
 '01:':'T7: vehicle data buffer',
 '4A:06 00':'T8: stored vehicle profiles list (read)',
 '03:':'T9: freeze frame',
 '3F:':'T9: code counts'};
// 62 needs refs: the Set of references (hex "25 00") that validated 61 replies returned on the current connection.
window.EXP_ALLOWED=(c,d,refs)=>{const h=x=>x.toString(16).padStart(2,'0').toUpperCase();const k=Array.from(d,h).join(' ');
 if(c===0x62)return d.length===2&&(d[0]|d[1])!==0&&!!refs&&refs.has(k);
 return !!window.EXP_PACKETS[h(c)+':'+k]};
