#!/usr/bin/env sh
# Regenerates data/countries.topo.json from Natural Earth 1:50m admin-0 countries.
# Needs Node.js. Run from the repository root.
set -e
TMP="$(mktemp -d)"
curl -sSLo "$TMP/ne50.geojson" \
  https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson
npx --yes mapshaper@0.6 "$TMP/ne50.geojson" \
  -filter 'ISO_A2_EH!="AQ"' \
  -each 'id = (ISO_A2_EH=="-99" || (TYPE=="Dependency" && ISO_A2=="-99")) ? ADM0_A3 : ISO_A2_EH, name=NAME, lon=LABEL_X, lat=LABEL_Y' \
  -filter-fields id,name,lon,lat \
  -simplify 40% keep-shapes \
  -o format=topojson quantization=1e5 id-field=id data/countries.topo.json
rm -rf "$TMP"
