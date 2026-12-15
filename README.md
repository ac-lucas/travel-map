# Travel map

https://ac-lucas.github.io/travel-map/

Sign in with Google to see the map. Pins and photos are saved in Firebase, and only people on the list can load them. Pushing to `main` updates the site.

Run it on this computer, then open http://localhost:4173

    npm start

**This repo is public.** Never add real pins, photos, backups or email addresses to it.

## Firebase

The map is one app inside a shared Firebase project. Everything it saves is under `travel` in the Realtime Database:

- `travel/access`: who can get in. The key is the Gmail address in lowercase with every dot as a comma, the value is `edit` or `view`. Example: `jane,doe@gmail,com: "edit"`. Change it in the Firebase console.
- `travel/pins`: every pin
- `travel/photos`: photos, shrunk to 1600px with location data removed

`database-rules.travel-map.json` is **only this app's section** of the rules. The rules are shared by every app in the project, so add this section next to the others. Never replace the whole file with it. Also check the rest of the rules: a `.read` or `.write` at the very top applies to everything below it, this map included.

## Backups

"Back up" on the map downloads every pin and photo as one file. Git keeps the code, not the pins.

## Files

- `app.js`: map, pins, filters, scrubber, pin form
- `store.js`: sign-in and saving
- `places.js`: place search
- `style.css`: colors are at the top
- `data/`: starter pins, offered when the map is empty
- `npm test`: checks the privacy rules and place search
- `npm start -- --fake`: the map at http://localhost:4174 with a pretend Firebase, for trying changes
- `npm install && npm run vendor`: rebuilds `vendor` after changing a dependency

## Sources

Country shapes: Natural Earth, via world-atlas. City list: [GeoNames](https://www.geonames.org), CC BY 4.0. Font: Overpass.
