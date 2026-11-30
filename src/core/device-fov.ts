/**
 * Стартовый угол обзора камеры по устройству.
 *
 * Браузер не отдаёт фокусное расстояние, поэтому оно подбирается по цепочке:
 *   1. точная модель Android — Chrome сообщает её через
 *      `navigator.userAgentData.getHighEntropyValues(["model"])` (в обычном
 *      User-Agent она скрыта под «K»), а Яндекс.Браузер, Samsung Internet и
 *      другие оставляют её прямо в User-Agent; фокусное основной камеры берётся
 *      из `device-camera-db.ts`;
 *   2. семейство кода (SM-S9…, PIXEL…, INFINIX…) — для новинок вне таблицы;
 *   3. платформа: Android-телефон вне базы и любой iPhone (модель в Safari
 *      скрыта) получают 26 мм — это самое частое фокусное основной камеры
 *      (у 53 % записей базы; у iPhone X–14, 15, 16, 17 без Pro). Pro-версии
 *      (24 мм) и старые SE (28 мм) отличаются на ~4° — добирает калибровка.
 * На десктопе и в прочих браузерах null: действует общее умолчание.
 * Модель Android кешируется: первый кадр после перезапуска уже строится по
 * базе, не дожидаясь асинхронного ответа.
 */

import { DEVICE_CAMERAS, FAMILY_CAMERAS } from "./device-camera-db";

const STORAGE_KEY = "vershiny-device-model";

/** Самое частое фокусное основной камеры телефона (эквивалент 35 мм) */
const COMMON_EQUIV_MM = 26;

/**
 * Длинная сторона сенсора 4:3 в эквиваленте 35 мм: диагональ 43.27 мм · 4/5.
 * Видеопоток 16:9 срезает сенсор сверху и снизу — длинная сторона сохраняется.
 */
const LONG_SIDE_MM = 34.64;

/** Угол обзора по длинной стороне кадра, градусы, для эквивалентного фокусного */
export function fovFromEquivMm(equivMm: number): number {
  return (2 * Math.atan(LONG_SIDE_MM / (2 * equivMm)) * 180) / Math.PI;
}

interface Pattern {
  prefix: string;
  fovDeg: number;
}

// Самый длинный префикс первым: PIXEL 8A должен победить PIXEL 8, а точная
// модель — запасное значение семейства
const PATTERNS: Pattern[] = [...DEVICE_CAMERAS, ...FAMILY_CAMERAS]
  .flatMap((d) =>
    d.models.map((m) => ({
      prefix: m.toUpperCase(),
      fovDeg: fovFromEquivMm(d.equivMm),
    })),
  )
  .sort((a, b) => b.prefix.length - a.prefix.length);

/** Угол обзора по строке модели (Build.MODEL); null — ни модели, ни семейства в базе нет */
export function fovForModel(model: string | null | undefined): number | null {
  const m = (model ?? "").trim().toUpperCase();
  if (!m) return null;
  return PATTERNS.find((p) => m.startsWith(p.prefix))?.fovDeg ?? null;
}

/** Телефон, у которого модель не определилась: Android или iPhone (iPad и десктоп — нет) */
function platformFovDeg(): number | null {
  return /Android|iPhone/.test(userAgent())
    ? fovFromEquivMm(COMMON_EQUIV_MM)
    : null;
}

function userAgent(): string {
  return typeof navigator === "undefined" ? "" : (navigator.userAgent ?? "");
}

/**
 * Модель из User-Agent: там, где Chrome её прячет под «K», многие другие
 * браузеры оставляют её как есть — Яндекс.Браузер, Samsung Internet, браузеры
 * Xiaomi и Huawei, часть встроенных. В Firefox модели нет вовсе («Android 14;
 * Mobile; rv:…»): вместо неё стоит служебное слово, и оно отбрасывается.
 */
export function modelFromUserAgent(ua: string): string | null {
  const m = /Android[ \d.]*;\s*([^;)]+)/.exec(ua);
  if (!m) return null;
  const model = m[1].replace(/\s+Build\/.*$/, "").trim();
  if (
    model.length < 2 ||
    /^(K|Mobile|Tablet|wv|U|[a-z]{2}(-[A-Za-z]{2})?)$/i.test(model)
  )
    return null;
  return model;
}

/** undefined — ещё не считали; null — для этого устройства базы нет */
let resolved: number | null | undefined;

function readCachedModel(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Угол обзора для этого устройства; null — не телефон, действует общее умолчание */
export function getDeviceFovDeg(): number | null {
  if (resolved === undefined) {
    const model = readCachedModel() || modelFromUserAgent(userAgent());
    resolved = fovForModel(model) ?? platformFovDeg();
  }
  return resolved;
}

interface UaData {
  platform?: string;
  getHighEntropyValues?: (hints: string[]) => Promise<{ model?: string }>;
}

/**
 * Узнать модель и обновить угол. Зовётся один раз при старте; возвращает true,
 * если угол изменился (пора пересчитать проекцию и перерисовать). Браузеры без
 * `userAgentData` (Firefox, Safari) ничего не ждут: их значение уже посчитано
 * синхронно по User-Agent и платформе.
 */
export async function detectDeviceFov(): Promise<boolean> {
  const uaData = (navigator as Navigator & { userAgentData?: UaData })
    .userAgentData;
  if (uaData?.platform !== "Android" || !uaData.getHighEntropyValues) {
    return false;
  }
  try {
    const { model } = await uaData.getHighEntropyValues(["model"]);
    const before = getDeviceFovDeg();
    if (model) {
      try {
        localStorage.setItem(STORAGE_KEY, model);
      } catch {
        // Без хранилища модель определяется заново при каждом запуске
      }
    }
    // userAgentData есть → это Android, даже если UA урезан до «K»; браузер
    // мог вернуть пустую модель (Яндекс.Браузер, политика) — берём её из UA
    resolved =
      fovForModel(model || modelFromUserAgent(userAgent())) ??
      fovFromEquivMm(COMMON_EQUIV_MM);
    return resolved !== before;
  } catch {
    return false; // Политика разрешений или старый Chrome — остаёмся на прежнем
  }
}
