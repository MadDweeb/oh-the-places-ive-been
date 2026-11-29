// The 193 UN member states plus the two UN observer states (Vatican City, Palestine).
// These are what the "x / 195" counter counts. Territories such as Hong Kong,
// Greenland or Puerto Rico can still be marked on the map but don't add to the total.
export const COUNTED_COUNTRIES = new Set((
  'AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI ' +
  'CV KH CM CA CF TD CL CN CO KM CG CD CR CI HR CU CY CZ KP DK DJ DM DO EC EG SV GQ ER ' +
  'EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HU IS IN ID IR IQ IE IL IT ' +
  'JM JP JO KZ KE KI KW KG LA LV LB LS LR LY LI LT LU MG MW MY MV ML MT MH MR MU MX FM ' +
  'MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG MK NO OM PK PW PA PG PY PE PH PL PT QA ' +
  'KR RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA SS ES LK SD SR SE CH ' +
  'SY TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VE VN YE ZM ZW VA PS'
).split(' '));

export const TOTAL_COUNTRIES = COUNTED_COUNTRIES.size; // 195

/** Emoji flag for a two-letter ISO code, or a globe for anything else. */
export function flagFor(code) {
  if (!/^[A-Z]{2}$/.test(code)) return '🌐';
  return String.fromCodePoint(...[...code].map(c => 0x1f1a5 + c.charCodeAt(0)));
}
