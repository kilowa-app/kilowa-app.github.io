#!/bin/zsh
# Website pictures from the App Store raw pictures of the app repo (docs/screenshots/store/): iPhone 720 × 1565, iPhone
# Duo 1600 × 1126, WebP quality 88 (as the pictures of 1.0.2). Needs cwebp (brew install webp).
# Usage: tools/store-images.sh <app repo> <language> <number>... [--duo <number>...]
#   e.g. tools/store-images.sh ~/Developer/Kilowa fr 1 2 3 6 7 8 9 11 12 15 --duo 1 2 3
set -euo pipefail
store=$1/docs/screenshots/store
code=$2
shift 2
out=${0:A:h:h}/img
kind=iphone
for arg in "$@"; do
  if [[ $arg == --duo ]]; then kind=duo; continue; fi
  for raw in $store/$kind/$code-$arg-*.png(N); do
    name=${raw:t:r}
    if [[ $kind == iphone ]]; then size=(720 1565); else size=(1600 1126); fi
    cwebp -quiet -q 88 -resize $size $raw -o $out/$kind-$name.webp
    print "$kind-$name.webp"
  done
done
