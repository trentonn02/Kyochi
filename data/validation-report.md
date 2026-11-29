# Kyouchi — geographic data validation report

Generated 2026-11-29T02:28:56.194Z

Source: 国土数値情報（行政区域データ）N03-20260101, 国土交通省 (2026-01-01); readings: 総務省 全国地方公共団体コード (R6.1.1)

## Prefectures
- ✅ 47 prefectures — 47
- ✅ 1都1道2府43県 — {"道":1,"県":43,"都":1,"府":2}
- ✅ every prefecture has reading, English name, region
- ✅ 8 regions partition the 47 prefectures

## Administrative units

| kind | count |
|---|---|
| designated-city | 20 |
| city-ward | 171 |
| city | 772 |
| town | 743 |
| village | 189 |
| unassigned | 7 |
| special-ward | 23 |

- ✅ administrative codes are unique — 1925 entities
- ✅ every unit belongs to the prefecture encoded in its code
- ✅ exactly 23 Tokyo special wards — 23
- ✅ special wards are independent (no parent) and in 東京都
- ✅ 20 designated cities (政令指定都市) — 20
- ✅ every designated-city ward has a valid parent designated city in the same prefecture — 171 wards
- ✅ designated city ↔ ward relationships are symmetric

市 792 (incl. 20 政令市) + 町 743 + 村 189 = 1724 municipalities (incl. 6 北方領土 villages); + 23 特別区 = 1747 市区町村.

- ✅ 1,718 市町村 excluding the 6 北方領土 villages (official count) — 1718
- ✅ 6 北方領土 villages flagged — 色丹村、泊村、留夜別村、留別村、紗那村、蘂取村
- ✅ every learning unit has an official reading split into stem + suffix
- ✅ every learning unit has an English name
- ✅ 郡 stored as metadata for towns/villages — 923 units with 郡

## Identical names

26 names are shared by more than one unit (distinguished by code + prefecture):

- 伊達市: 01233 北海道 / 07213 福島県
- 松前町: 01331 北海道 / 38401 愛媛県
- 森町: 01345 北海道 / 22461 静岡県
- 泊村: 01403 北海道 / 01696 北海道
- 日高町: 01601 北海道 / 30382 和歌山県
- 清水町: 01636 北海道 / 22341 静岡県
- 池田町: 01644 北海道 / 18382 福井県 / 20481 長野県 / 21404 岐阜県
- 南部町: 02445 青森県 / 19366 山梨県 / 31389 鳥取県
- 川崎町: 04324 宮城県 / 40605 福岡県
- 美里町: 04505 宮城県 / 11381 埼玉県 / 43348 熊本県
- 美郷町: 05434 秋田県 / 32448 島根県 / 45431 宮崎県
- 朝日町: 06323 山形県 / 16343 富山県 / 24343 三重県
- 金山町: 06361 山形県 / 07445 福島県
- 川西町: 06382 山形県 / 29361 奈良県
- 小国町: 06401 山形県 / 43424 熊本県
- 昭和村: 07446 福島県 / 10448 群馬県
- 南牧村: 10383 群馬県 / 20305 長野県
- 高山村: 10428 群馬県 / 20543 長野県
- 明和町: 10522 群馬県 / 24442 三重県
- 府中市: 13206 東京都 / 34208 広島県
- 美浜町: 18442 福井県 / 23446 愛知県 / 30381 和歌山県
- 川上村: 20304 長野県 / 29452 奈良県
- 高森町: 20403 長野県 / 43428 熊本県
- 日野町: 25383 滋賀県 / 31402 鳥取県
- 太子町: 27381 大阪府 / 28464 兵庫県
- 広川町: 30362 和歌山県 / 40544 福岡県
- ✅ identically named units have distinct codes

## Geometry
- ✅ national overview contains every code exactly once — 1905/1905
- ✅ national overview has 47 prefecture outlines
- ✅ per-prefecture files contain every code once, in the right file — 1905
- ✅ all unit geometries have correct ring winding (spherical area sane)
- ✅ detailed maps: all 125130 source polygons (incl. every islet) are represented by their own code within 40 m — worst offset 38.9 m
- ✅ overview map: all 125130 source polygons represented within 400 m — worst offset 386.7 m

Polygon part counts after simplification: detailed 115 units and overview 400 units have fewer parts than the source because simplified islets merged with adjacent land of the same unit (territory preserved; see coverage checks).

747 units consist of more than one polygon. Largest: 小笠原村 4812, 石巻市 3294, 宇和島市 2670, 長崎市 2243, 志摩市 2038, 男鹿市 2024, 南伊勢町 1974, 南三陸町 1875.

所属未定地 (boundary undetermined, not learning units): 12000 千葉県, 13000 東京都, 23000 愛知県, 30000 和歌山県, 40000 福岡県, 46000 鹿児島県, 47000 沖縄県

**All checks passed.**