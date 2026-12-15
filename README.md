# Travel map

Start it, then open http://localhost:4173

    npm start

Stop it with Ctrl+C. There is nothing to install: the map, font and city list are in `public/vendor`.

## Where things are saved

- `public/data/pins.json`: every pin
- `public/data/images/`: images, shrunk to 1600px with location data removed

Commit these to keep a version of your map:

    git add public/data && git commit -m "Update pins" && git push

Images removed from a pin are deleted the next time the server starts.

## Files

- `server.mjs`: serves the site and saves pins. Only this computer can reach it.
- `public/app.js`: map, pins, filters, scrubber, pin form
- `public/places.js`: place search
- `public/style.css`: colors are at the top
- `npm test`: checks saving and search

A hosted copy of `public/` shows the map without the add and edit buttons.

## Sources

Country shapes: Natural Earth, via world-atlas. City list: [GeoNames](https://www.geonames.org), CC BY 4.0. Font: Overpass.
