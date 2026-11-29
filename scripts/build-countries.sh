#!/usr/bin/env sh
# Regenerates data/countries.topo.json from Natural Earth 1:10m admin-0 countries
# (the most detailed set), lightly simplified. Needs Node.js. Run from the repository root.
set -e
TMP="$(mktemp -d)"
curl -sSLo "$TMP/ne10.geojson" \
  https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson
# Small territories without their own ISO code get Natural Earth's 3-letter code,
# so they don't share an id with (and shadow) the country they belong to.
npx --yes mapshaper@0.6 "$TMP/ne10.geojson" \
  -filter 'ISO_A2_EH!="AQ"' \
  -each 'id = (ISO_A2_EH=="-99" || (ISO_A2=="-99" && TYPE!="Sovereign country" && TYPE!="Country" && ISO_A2_EH!="XK")) ? ADM0_A3 : ISO_A2_EH, name=NAME, lon=LABEL_X, lat=LABEL_Y' \
  -filter-fields id,name,lon,lat \
  -simplify 50% keep-shapes \
  -rename-layers countries \
  -o format=topojson quantization=1e6 id-field=id data/countries.topo.json
rm -rf "$TMP"
