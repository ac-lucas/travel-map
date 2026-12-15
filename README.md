# Travel map

Private travel map. Sign in with Google to see it; pins and photos are saved in Firebase.

Run it on this computer, then open http://localhost:4173

    npm start

## Firebase

The map is one app inside the shared `house-motives` project. Everything it saves is under `travelMap` in the Realtime Database:

- `travelMap/access`: who can get in. The key is the Gmail address in lowercase with every dot as a comma, the value is `edit` or `view`. Example: `jane,doe@gmail,com: "edit"`. Change it in the Firebase console.
- `travelMap/pins`: every pin
- `travelMap/photos`: photos, shrunk to 1600px with location data removed

`database-rules.travel-map.json` is **only this app's section** of the rules. The rules are shared by every app in the project, so add this section next to the others. Never replace the whole file with it. Also check the rest of the rules: a `.read` or `.write` at the very top applies to everything below it, this map included.

`firebase.json` leaves the database rules out and names its own hosting site (`amy-travel-map`), so deploying from here can't replace another app's rules or website.

## Backups

"Back up" on the map downloads every pin and photo as one file. Git keeps the code, not the pins.

## Files

- `public/app.js`: map, pins, filters, scrubber, pin form
- `public/store.js`: sign-in and saving
- `public/places.js`: place search
- `public/style.css`: colors are at the top
- `data/`: the pins from before Firebase, offered for copying on the first sign-in on this computer
- `npm test`: checks the privacy rules and place search
- `npm start -- --fake`: the map at http://localhost:4174 with a pretend Firebase, for trying changes
- `npm install && npm run vendor`: rebuilds `public/vendor` after changing a dependency

## Sources

Country shapes: Natural Earth, via world-atlas. City list: [GeoNames](https://www.geonames.org), CC BY 4.0. Font: Overpass.
