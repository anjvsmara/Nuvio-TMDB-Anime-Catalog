# TMDB Anime Catalog for Nuvio

Experimental catalog-only addon powered by TMDB. Not endorsed or certified by TMDB. No streams or metadata endpoints.

Development: `testing`. Set `TMDB_API_KEY` or `TMDB_READ_TOKEN` as an environment variable for `npm run build` (Node 22). Run `npm test`. Preview Worker reads testing only. Deployment and production scheduling are not enabled.

Seasonal lists use season premiere dates. Airing Now approximates active series using a 14-day recent episode window. Exclusions await verified TMDB IDs. Top rated and popular lists are limited to 200 results. Upcoming covers new series only. Nuvio ID compatibility requires device testing.
