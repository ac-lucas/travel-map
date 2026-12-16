# Travel map

https://ac-lucas.github.io/travel-map/

Sign in with Google to see the map. Pins and photos are saved in Firebase, and only accounts named in the database rules can load them. Pushing to `main` updates the site; run `npm run stamp` before committing a change to the site's code, so browsers don't keep using an old copy.

Run it on this computer, then open http://localhost:4173

    npm start

**This repo is public.** Never add real pins, photos, backups or email addresses to it.

## Firebase

The map is one app inside a shared Firebase project. Everything it saves is under `travel` in the Realtime Database:

- `travel/pins`: every pin
- `travel/photos`: photos, shrunk to 1600px with location data removed

Who gets in is decided by the `travel` section of the database rules, by account ID:

    "travel": {
      ".read": "auth.uid === 'YOUR_ID'",
      ".write": "auth.uid === 'YOUR_ID'"
    }

To let someone else in, have them sign in on the map once, copy their User UID from Authentication in the Firebase console, and add `|| auth.uid === 'THEIR_ID'` to both lines (they can edit) or only to `.read` (they can look).

## Backups

"Back up" on the map downloads every pin and photo as one file. Git keeps the code, not the pins.

## Files

- `app.js`: map, pins, filters, scrubber, pin form
- `detail.js`: what appears on zoom: states, lakes, finer coastlines, city names
- `store.js`: sign-in and saving
- `places.js`: place search
- `style.css`: colors are at the top
- `npm test`: checks place search
- `npm start -- --fake`: the map at http://localhost:4174 with a pretend Firebase, for trying changes
- `npm install && npm run vendor`: rebuilds `vendor` after changing a dependency
- `npm run landmarks`: refreshes the parks and landmarks list. Missing one? Add it to `EXTRAS` in `scripts/landmarks.mjs` first

## Sources

Countries, lakes, and Canadian, Australian and Brazilian regions: Natural Earth, via world-atlas and sane-topojson. US states: US Census Bureau, via us-atlas. City list: [GeoNames](https://www.geonames.org), CC BY 4.0. National parks and landmarks: [Wikidata](https://www.wikidata.org), CC0. Font: Overpass.
