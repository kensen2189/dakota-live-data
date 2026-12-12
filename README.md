# Dakota live data

A web page that reads live engine data and trouble codes from an ELM327-style
Bluetooth OBD2 dongle, built for a 2008 Dodge Dakota 4.7L.

- Open it in **Chrome** on Android, Mac or Windows (Safari and in-app browsers have no Web Bluetooth).
- Pick sensors, watch them live, record drives, download CSV, and copy a summary to paste into Claude or ChatGPT.
- Reads engine codes (stored, pending, permanent), freeze frame and emissions readiness.
- **Demo truck** button lets you try every screen without the truck.

Everything stays in your browser. Nothing is uploaded anywhere.

Files: `obd.js` (Bluetooth, ELM327 commands, decoding), `app.js` (screens), `style.css`.
