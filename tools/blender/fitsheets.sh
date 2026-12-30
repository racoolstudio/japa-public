#!/bin/sh
# Contact sheets (JPEG) from fitcheck.py tiles: tools/blender/fitsheets.sh DIR [--keep]
#   DIR/tiles/lookNN   -> DIR/lookNN.jpg       (rows = poses, columns = views)
#   DIR/tiles/hair     -> DIR/hair_N.jpg       (rows = hairstyles, columns = hats x 2 views)
#   DIR/tiles/outfits_S -> DIR/outfits_S_N.jpg (4 outfits per row: idle 3/4, idle back, sit 3/4, sit back)
# The JPEG tiles are deleted afterwards unless --keep (the disk is tight).
set -e
D="$1"
[ -d "$D/tiles" ] || { echo "no tiles in $D"; exit 1; }
sheet() { # dir start count cols rows out
	ffmpeg -hide_banner -loglevel error -y -start_number "$2" -framerate 1 -i "$1/t%03d.jpg" -frames:v 1 \
		-vf "tile=$4x$5:padding=4:color=white" -q:v 4 "$6"
}
for t in "$D"/tiles/look*; do
	[ -d "$t" ] || continue
	n=$(ls "$t"/t*.jpg | wc -l | tr -d ' ')
	rows=$(( (n + 3) / 4 ))
	sheet "$t" 0 "$n" 4 "$rows" "$D/$(basename "$t").jpg"
done
if [ -d "$D/tiles/hair" ]; then
	cols=$(python3 -c "import json;print(json.load(open('$D/tiles/hair/layout.json'))['cols'])")
	n=$(ls "$D"/tiles/hair/t*.jpg | wc -l | tr -d ' ')
	rows=$(( n / cols ))
	half=$(( (rows + 1) / 2 ))
	sheet "$D/tiles/hair" 0 0 "$cols" "$half" "$D/hair_1.jpg"
	[ $(( rows - half )) -gt 0 ] && sheet "$D/tiles/hair" $(( half * cols )) 0 "$cols" $(( rows - half )) "$D/hair_2.jpg"
fi
for s in m f; do
	t="$D/tiles/outfits_$s"
	[ -d "$t" ] || continue
	n=$(ls "$t"/t*.jpg | wc -l | tr -d ' ')
	per=$(( 16 * 10 ))
	i=0; k=1
	while [ $i -lt "$n" ]; do
		left=$(( n - i )); [ $left -gt $per ] && left=$per
		sheet "$t" $i 0 16 $(( (left + 15) / 16 )) "$D/outfits_${s}_$k.jpg"
		i=$(( i + per )); k=$(( k + 1 ))
	done
done
[ "$2" = "--keep" ] || rm -rf "$D/tiles"
ls -la "$D"/*.jpg
