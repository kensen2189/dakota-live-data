# Dakota live data

A web page that reads live engine data and trouble codes from an ELM327-style
Bluetooth OBD2 dongle, built for a 2008 Dodge Dakota 4.7L.

- Open it in **Chrome** on Android, Mac or Windows (Safari and in-app browsers have no Web Bluetooth).
- Pick sensors, watch them live, record drives, download CSV, and copy a summary to paste into Claude or ChatGPT.
- Reads engine codes (stored, pending, permanent), freeze frame and emissions readiness.
- **Demo truck** button lets you try every screen without the truck.

Everything stays in your browser. Nothing is uploaded anywhere.

## Innova mode (Maddox / Innova RepairSolutions2 dongles)

These dongles don't really speak ELM327. They use Innova's own binary protocol over BLE (service `fff0`: write `fff2` with response, notify `fff1`). The page tries this mode first when you tap Bluetooth. **Verified on a real truck, Dec 2026:** 18 live sensors streaming, all-module code scan and erase.

- Request: `AD cmd len data… sum8`. Reply: `DA|DD cmd+1 lenLo lenHi data… sum8`. `sum8` is the low byte of the sum of every byte before it.
- `DD C1 00` means OK, `DD C2 xx` means refused, and `DD C3` is a keep-alive.
- Hello: `E1` (firmware), `47`, `48`, `40` (VIN), `41` (supported PIDs).
- Live data:
  - `43`, then `42 [64 00 01 pid×≤8]`, then `46 [01]` to start; `46 [00]` stops it.
  - Frames come back as `DA 46 [01 pid bytes]` and decode with standard OBD2 formulas.
- Codes go through the `80` tunnel, function `65`:
  - `[04 00 03 00]` lists modules.
  - `[04 00 05 sys mod]` reads a module's codes.
  - `[04 00 06 sys mod]` erases them.

Files: `obd.js` (Bluetooth, ELM327 commands, decoding), `app.js` (screens), `style.css`.

See [REGISTER.md](REGISTER.md) for every value the page reads, where it comes from, its formula, and what is not available through this dongle.

See [ENHANCED-RESEARCH.md](ENHANCED-RESEARCH.md) for Dodge-specific (enhanced) data candidates such as transmission temp, their sources, and why the Maddox can't send them yet.
