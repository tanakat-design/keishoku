#!/bin/sh
# 東京用の一式を本体から生成する。
#   ./build-tokyo.sh
# 設定は tokyo.conf に書く（TOKYO_API_URL / TOKYO_SHEET_ID）。
# 生成物： tokyo/index.html tokyo/pop.html tokyo/order.html tokyo/sw.js
#          tokyo/manifest.webmanifest gas/Code.tokyo.gs
# 本体（index.html ほか）を直したら必ずこれを流し直す。手で tokyo/ を編集しない。
set -eu
cd "$(dirname "$0")"
. ./tokyo.conf

[ -n "${TOKYO_API_URL:-}" ] || { echo "tokyo.conf に TOKYO_API_URL が無い"; exit 1; }
[ -n "${TOKYO_SHEET_ID:-}" ] || { echo "tokyo.conf に TOKYO_SHEET_ID が無い"; exit 1; }
[ -n "${TOKYO_SCRIPT_ID:-}" ] || { echo "tokyo.conf に TOKYO_SCRIPT_ID が無い"; exit 1; }

SRC_API=$(sed -n "s/^const API_URL = '\([^']*\)';.*/\1/p" index.html | head -1)
[ -n "$SRC_API" ] || { echo "index.html の API_URL を読めない"; exit 1; }

mkdir -p tokyo
for f in index.html pop.html order.html sw.js; do
  sed -e '/\/\/ 大阪版のみ$/d' -e "s#$SRC_API#$TOKYO_API_URL#g" \
      -e "s#\(['\"]\)assets/#\1../assets/#g" \
      -e "s#href=\"assets/#href=\"../assets/#g" \
      "$f" > "tokyo/$f"
done

sed -e 's#"軽食 在庫管理"#"軽食 在庫管理（東京）"#' \
    -e 's#"short_name": "軽食"#"short_name": "軽食東京"#' \
    -e 's#"assets/#"../assets/#g' \
    manifest.webmanifest > tokyo/manifest.webmanifest

SRC_SHEET=$(sed -n "s/^const SPREADSHEET_ID = '\([^']*\)';.*/\1/p" gas/Code.gs | head -1)
[ -n "$SRC_SHEET" ] || { echo "gas/Code.gs の SPREADSHEET_ID を読めない"; exit 1; }
# setupInfo() は大阪のURL・スクリプトIDを直書きしているので、ここも東京のものに直す。
# 直さないと「設定メモ」シートに大阪の値が並び、読んだ人が大阪のプロジェクトを触ってしまう。
sed -e '/\/\/ 大阪版のみ$/d' -e "s#$SRC_SHEET#$TOKYO_SHEET_ID#g" \
    -e "s#$SRC_API#$TOKYO_API_URL#g" \
    -e "s#'18bldE18xsyoErj76LxhIf60b5j7__kzLQ7pO2_AS4N_swxRCe5uY5pNQ'#'$TOKYO_SCRIPT_ID'#" \
    -e "s#'1A-MfICMYBVBkASQjoxnacHcVh7cgsppcQ8WyPD1-8Ut1eKUPj2JH47oy'#'（東京には無い。Webアプリだけで動く）'#" \
    -e "s#'JOPT 軽食在庫管理アプリ'#'JOPT 軽食在庫管理アプリ（東京）'#" \
    -e "s#PAGES + '?openExternalBrowser=1'#PAGES + 'tokyo/?openExternalBrowser=1'#" \
    -e "s#'メニュー「軽食アプリ」→「設定メモを作る・更新」'#'GASエディタで setupInfo() を実行する'#" \
    -e "s#'このメニューはここから出ている。「管理者PINを表示」は別の番号を見せるので見ない'#'東京は作っていない。シートのメニューも出ない'#" \
    gas/Code.gs > gas/Code.tokyo.gs

echo "生成した："
for f in tokyo/index.html tokyo/pop.html tokyo/order.html tokyo/sw.js tokyo/manifest.webmanifest gas/Code.tokyo.gs; do
  printf '  %s\n' "$f"
done
echo
echo "確認："
grep -c "$TOKYO_API_URL" tokyo/index.html tokyo/pop.html tokyo/order.html tokyo/sw.js
grep -c "$TOKYO_SHEET_ID" gas/Code.tokyo.gs
echo "本体のURLが残っていないこと（0が並べばよい）："
grep -c "$SRC_API" tokyo/index.html tokyo/pop.html tokyo/order.html tokyo/sw.js || true
