// Eight conventional regions (八地方区分). 三重県 is placed in 近畿, 新潟県 in 中部, 沖縄県 in 九州・沖縄.
export const REGIONS = [
  { id: 'hokkaido', name: '北海道', kana: 'ほっかいどう', en: 'Hokkaido', prefs: ['01'] },
  { id: 'tohoku', name: '東北', kana: 'とうほく', en: 'Tohoku', prefs: ['02', '03', '04', '05', '06', '07'] },
  { id: 'kanto', name: '関東', kana: 'かんとう', en: 'Kanto', prefs: ['08', '09', '10', '11', '12', '13', '14'] },
  { id: 'chubu', name: '中部', kana: 'ちゅうぶ', en: 'Chubu', prefs: ['15', '16', '17', '18', '19', '20', '21', '22', '23'] },
  { id: 'kinki', name: '近畿', kana: 'きんき', en: 'Kinki', prefs: ['24', '25', '26', '27', '28', '29', '30'] },
  { id: 'chugoku', name: '中国', kana: 'ちゅうごく', en: 'Chugoku', prefs: ['31', '32', '33', '34', '35'] },
  { id: 'shikoku', name: '四国', kana: 'しこく', en: 'Shikoku', prefs: ['36', '37', '38', '39'] },
  { id: 'kyushu', name: '九州・沖縄', kana: 'きゅうしゅう・おきなわ', en: 'Kyushu & Okinawa', prefs: ['40', '41', '42', '43', '44', '45', '46', '47'] },
];

export const PREF_EN = {
  '01': 'Hokkaido', '02': 'Aomori', '03': 'Iwate', '04': 'Miyagi', '05': 'Akita', '06': 'Yamagata', '07': 'Fukushima',
  '08': 'Ibaraki', '09': 'Tochigi', '10': 'Gunma', '11': 'Saitama', '12': 'Chiba', '13': 'Tokyo', '14': 'Kanagawa',
  '15': 'Niigata', '16': 'Toyama', '17': 'Ishikawa', '18': 'Fukui', '19': 'Yamanashi', '20': 'Nagano', '21': 'Gifu',
  '22': 'Shizuoka', '23': 'Aichi', '24': 'Mie', '25': 'Shiga', '26': 'Kyoto', '27': 'Osaka', '28': 'Hyogo',
  '29': 'Nara', '30': 'Wakayama', '31': 'Tottori', '32': 'Shimane', '33': 'Okayama', '34': 'Hiroshima',
  '35': 'Yamaguchi', '36': 'Tokushima', '37': 'Kagawa', '38': 'Ehime', '39': 'Kochi', '40': 'Fukuoka', '41': 'Saga',
  '42': 'Nagasaki', '43': 'Kumamoto', '44': 'Oita', '45': 'Miyazaki', '46': 'Kagoshima', '47': 'Okinawa',
};
