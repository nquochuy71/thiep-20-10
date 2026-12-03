const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

const CAN = ['Giáp', 'Ất', 'Bính', 'Đinh', 'Mậu', 'Kỷ', 'Canh', 'Tân', 'Nhâm', 'Quý'];
const CHI = ['Tý', 'Sửu', 'Dần', 'Mão', 'Thìn', 'Tỵ', 'Ngọ', 'Mùi', 'Thân', 'Dậu', 'Tuất', 'Hợi'];
const ZODIAC = ['Chuột', 'Trâu', 'Hổ', 'Mèo', 'Rồng', 'Rắn', 'Ngựa', 'Dê', 'Khỉ', 'Gà', 'Chó', 'Lợn'];
const WEEKDAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

function INT(value) {
  return Math.floor(value);
}

/**
 * Convert Gregorian (dd/mm/yy) to Julian Day Number.
 * Based on Dr. Ho Ngoc Duc's Vietnamese Lunar Calendar algorithm.
 */
export function jdFromDate(dd, mm, yy) {
  const a = INT((14 - mm) / 12);
  const y = yy + 4800 - a;
  const m = mm + 12 * a - 3;
  let jd = dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - INT(y / 100) + INT(y / 400) - 32045;
  if (jd < 2299161) {
    jd = dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - 32083;
  }
  return jd;
}

/**
 * Convert Julian Day Number back to Gregorian [day, month, year].
 */
export function jdToDate(jd) {
  let a;
  let b;
  let c;
  if (jd > 2299160) {
    a = jd + 32044;
    b = INT((4 * a + 3) / 146097);
    c = a - INT((b * 146097) / 4);
  } else {
    b = 0;
    c = jd + 32082;
  }
  const d = INT((4 * c + 3) / 1461);
  const e = c - INT((1461 * d) / 4);
  const m = INT((5 * e + 2) / 153);
  const day = e - INT((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * INT(m / 10);
  const year = b * 100 + d - 4800 + INT(m / 10);
  return [day, month, year];
}

function newMoon(k) {
  const T = k / 1236.85;
  const T2 = T * T;
  const T3 = T2 * T;
  const dr = Math.PI / 180;
  let jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
  jd1 = jd1 + 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
  const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
  const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
  const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
  let c1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * M * dr);
  c1 = c1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(2 * Mpr * dr);
  c1 = c1 - 0.0004 * Math.sin(3 * Mpr * dr);
  c1 = c1 + 0.0104 * Math.sin(2 * F * dr) - 0.0051 * Math.sin((M + Mpr) * dr);
  c1 = c1 - 0.0074 * Math.sin((M - Mpr) * dr) + 0.0004 * Math.sin((2 * F + M) * dr);
  c1 = c1 - 0.0004 * Math.sin((2 * F - M) * dr) - 0.0006 * Math.sin((2 * F + Mpr) * dr);
  c1 = c1 + 0.0010 * Math.sin((2 * F - Mpr) * dr) + 0.0005 * Math.sin((2 * M + Mpr) * dr);
  const deltaT =
    T < -11
      ? 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3
      : -0.000278 + 0.000265 * T + 0.000262 * T2;
  return jd1 + c1 - deltaT;
}

function getNewMoonDay(k, timeZone) {
  return INT(newMoon(k) + 0.5 + timeZone / 24);
}

function sunLongitude(jdn) {
  const T = (jdn - 2451545.0) / 36525;
  const T2 = T * T;
  const dr = Math.PI / 180;
  const M = 357.52910 + 35999.05030 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
  const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
  let DL = (1.914600 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
  DL = DL + (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.000290 * Math.sin(dr * 3 * M);
  let L = L0 + DL;
  const omega = 125.04 - 1934.136 * T;
  L = L - 0.00569 - 0.00478 * Math.sin(omega * dr);
  L = L * dr;
  L = L - Math.PI * 2 * INT(L / (Math.PI * 2));
  return L;
}

function getSunLongitude(dayNumber, timeZone) {
  return INT((sunLongitude(dayNumber - 0.5 - timeZone / 24) / Math.PI) * 6);
}

function getLunarMonth11(yy, timeZone) {
  const off = jdFromDate(31, 12, yy) - 2415021;
  const k = INT(off / 29.530588853);
  let nm = getNewMoonDay(k, timeZone);
  if (getSunLongitude(nm, timeZone) >= 9) {
    nm = getNewMoonDay(k - 1, timeZone);
  }
  return nm;
}

function getLeapMonthOffset(a11, timeZone) {
  const k = INT((a11 - 2415021.076998695) / 29.530588853 + 0.5);
  let last = 0;
  let i = 1;
  let arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
  do {
    last = arc;
    i++;
    arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
  } while (arc !== last && i < 14);
  return i - 1;
}

/**
 * Convert Solar date (dd/mm/yy) to Vietnamese Lunar date [day, month, year, isLeap].
 */
export function convertSolar2Lunar(dd, mm, yy, timeZone = 7) {
  const dayNumber = jdFromDate(dd, mm, yy);
  const k = INT((dayNumber - 2415021.076998695) / 29.530588853);
  let monthStart = getNewMoonDay(k + 1, timeZone);
  if (monthStart > dayNumber) {
    monthStart = getNewMoonDay(k, timeZone);
  }
  let a11 = getLunarMonth11(yy, timeZone);
  let b11 = a11;
  let lunarYear;
  if (a11 >= monthStart) {
    lunarYear = yy;
    a11 = getLunarMonth11(yy - 1, timeZone);
  } else {
    lunarYear = yy + 1;
    b11 = getLunarMonth11(yy + 1, timeZone);
  }
  const lunarDay = dayNumber - monthStart + 1;
  const diff = INT((monthStart - a11) / 29);
  let lunarLeap = 0;
  let lunarMonth = diff + 11;
  if (b11 - a11 > 365) {
    const leapMonthDiff = getLeapMonthOffset(a11, timeZone);
    if (diff >= leapMonthDiff) {
      lunarMonth = diff + 10;
      if (diff === leapMonthDiff) {
        lunarLeap = 1;
      }
    }
  }
  if (lunarMonth > 12) {
    lunarMonth = lunarMonth - 12;
  }
  if (lunarMonth >= 11 && diff < 4) {
    lunarYear -= 1;
  }
  return [lunarDay, lunarMonth, lunarYear, lunarLeap];
}

/**
 * Convert Vietnamese Lunar date to Solar date [day, month, year].
 */
export function convertLunar2Solar(lunarDay, lunarMonth, lunarYear, lunarLeap = 0, timeZone = 7) {
  let a11;
  let b11;
  if (lunarMonth < 11) {
    a11 = getLunarMonth11(lunarYear - 1, timeZone);
    b11 = getLunarMonth11(lunarYear, timeZone);
  } else {
    a11 = getLunarMonth11(lunarYear, timeZone);
    b11 = getLunarMonth11(lunarYear + 1, timeZone);
  }
  const k = INT(0.5 + (a11 - 2415021.076998695) / 29.530588853);
  let off = lunarMonth - 11;
  if (off < 0) {
    off += 12;
  }
  if (b11 - a11 > 365) {
    const leapOff = getLeapMonthOffset(a11, timeZone);
    let leapMonth = leapOff - 2;
    if (leapMonth < 0) {
      leapMonth += 12;
    }
    if (lunarLeap !== 0 && lunarMonth !== leapMonth) {
      return [0, 0, 0];
    }
    if (lunarLeap !== 0 || off >= leapOff) {
      off += 1;
    }
  }
  const monthStart = getNewMoonDay(k + off, timeZone);
  return jdToDate(monthStart + lunarDay - 1);
}

export function getYearCanChi(lunarYear) {
  const can = CAN[(lunarYear + 6) % 10];
  const chi = CHI[(lunarYear + 8) % 12];
  return `${can} ${chi}`;
}

export function getZodiacAnimal(lunarYear) {
  return ZODIAC[(lunarYear + 8) % 12];
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Extract Vietnam local date/time parts (UTC+7) independently of the host OS timezone.
 */
export function getVnDateParts(epochMs) {
  const shifted = new Date(epochMs + VN_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const second = shifted.getUTCSeconds();
  const millisecond = shifted.getUTCMilliseconds();
  const weekdayIndex = shifted.getUTCDay();
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    millisecond,
    weekdayName: WEEKDAYS[weekdayIndex],
    dateStr: `${pad2(day)}/${pad2(month)}/${year}`,
    timeStr: `${pad2(hour)}:${pad2(minute)}:${pad2(second)}`,
    isoVn: `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}.${String(millisecond).padStart(3, '0')}+07:00`,
  };
}

export function vnMidnightToEpochMs(year, month, day) {
  return Date.UTC(year, month - 1, day, 0, 0, 0, 0) - VN_OFFSET_MS;
}

export function splitRemainingMs(totalMs) {
  const clamped = Math.max(0, totalMs);
  const totalSeconds = Math.floor(clamped / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return {
    totalMs: clamped,
    totalSeconds,
    days,
    hours,
    minutes,
    seconds,
  };
}

/**
 * Compute authoritative Vietnam current solar/lunar info and upcoming Solar & Lunar New Year targets.
 */
export function getCountdownSnapshot(epochMs) {
  const vn = getVnDateParts(epochMs);
  const [lDay, lMonth, lYear, lLeap] = convertSolar2Lunar(vn.day, vn.month, vn.year, 7);
  const currentCanChi = getYearCanChi(lYear);

  // Target 1: Next Solar New Year (1/1 next year in Vietnam UTC+7)
  const targetSolarYear = vn.year + 1;
  const solarTargetEpochMs = vnMidnightToEpochMs(targetSolarYear, 1, 1);
  const solarTargetVn = getVnDateParts(solarTargetEpochMs);

  // Target 2: Next Lunar New Year (1/1 upcoming lunar year in Vietnam UTC+7)
  const targetLunarYear = lYear + 1;
  const [tetSolarDay, tetSolarMonth, tetSolarYear] = convertLunar2Solar(1, 1, targetLunarYear, 0, 7);
  const lunarTargetEpochMs = vnMidnightToEpochMs(tetSolarYear, tetSolarMonth, tetSolarDay);
  const lunarTargetVn = getVnDateParts(lunarTargetEpochMs);
  const targetCanChi = getYearCanChi(targetLunarYear);
  const targetZodiac = getZodiacAnimal(targetLunarYear);

  return {
    epochMs,
    timezone: 'Asia/Ho_Chi_Minh',
    utcOffset: '+07:00',
    currentSolar: {
      ...vn,
    },
    currentLunar: {
      day: lDay,
      month: lMonth,
      year: lYear,
      leap: Boolean(lLeap),
      canChi: currentCanChi,
      dateStr: `${pad2(lDay)}/${pad2(lMonth)}${lLeap ? ' (nhuận)' : ''}/${lYear}`,
    },
    isTodaySolarNewYear: vn.month === 1 && vn.day === 1,
    isTodayLunarNewYear: lMonth === 1 && lDay === 1 && !lLeap,
    solar: {
      key: 'solar',
      title: `Tết Dương lịch ${targetSolarYear}`,
      shortLabel: `Tết Tây 01/01/${targetSolarYear}`,
      targetYear: targetSolarYear,
      targetDateStr: `01/01/${targetSolarYear}`,
      targetWeekday: solarTargetVn.weekdayName,
      targetIsoVn: solarTargetVn.isoVn,
      targetEpochMs: solarTargetEpochMs,
      remaining: splitRemainingMs(solarTargetEpochMs - epochMs),
    },
    lunar: {
      key: 'lunar',
      title: `Tết Nguyên Đán ${targetCanChi} ${targetLunarYear}`,
      shortLabel: `Tết Ta 01/01 Âm lịch (${targetCanChi})`,
      targetYear: targetLunarYear,
      canChi: targetCanChi,
      zodiac: targetZodiac,
      lunarDateStr: `01/01/${targetLunarYear} Âm lịch`,
      targetDateStr: `${pad2(tetSolarDay)}/${pad2(tetSolarMonth)}/${tetSolarYear}`,
      targetWeekday: lunarTargetVn.weekdayName,
      targetIsoVn: lunarTargetVn.isoVn,
      targetEpochMs: lunarTargetEpochMs,
      remaining: splitRemainingMs(lunarTargetEpochMs - epochMs),
    },
  };
}
