/**
 * Стартовый угол обзора камеры по модели телефона (только Android).
 *
 * Браузер не отдаёт фокусное расстояние, но Chrome на Android сообщает модель
 * через `navigator.userAgentData.getHighEntropyValues(["model"])` (в обычном
 * User-Agent она скрыта под «K»). По модели берём фокусное основной камеры из
 * `device-camera-db.ts` и переводим в угол обзора по длинной стороне кадра.
 * Модель кешируется: первый кадр после перезапуска уже строится по базе, не
 * дожидаясь асинхронного ответа.
 */

import { DEVICE_CAMERAS } from "./device-camera-db";

const STORAGE_KEY = "vershiny-device-model";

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

// Самый длинный префикс первым: PIXEL 8A должен победить PIXEL 8
const PATTERNS: Pattern[] = DEVICE_CAMERAS.flatMap((d) =>
  d.models.map((m) => ({
    prefix: m.toUpperCase(),
    fovDeg: fovFromEquivMm(d.equivMm),
  })),
).sort((a, b) => b.prefix.length - a.prefix.length);

/** Угол обзора по строке модели (Build.MODEL); null — модели нет в базе */
export function fovForModel(model: string | null | undefined): number | null {
  const m = (model ?? "").trim().toUpperCase();
  if (!m) return null;
  return PATTERNS.find((p) => m.startsWith(p.prefix))?.fovDeg ?? null;
}

let deviceFovDeg: number | null = null;

function readCachedModel(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Угол обзора по базе для этого телефона; null — не Android или модель неизвестна */
export function getDeviceFovDeg(): number | null {
  if (deviceFovDeg === null) deviceFovDeg = fovForModel(readCachedModel());
  return deviceFovDeg;
}

interface UaData {
  platform?: string;
  getHighEntropyValues?: (hints: string[]) => Promise<{ model?: string }>;
}

/**
 * Узнать модель и обновить угол. Зовётся один раз при старте; возвращает true,
 * если угол по базе изменился (пора пересчитать проекцию и перерисовать).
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
    deviceFovDeg = fovForModel(model);
    return deviceFovDeg !== before;
  } catch {
    return false; // Политика разрешений или старый Chrome — остаёмся на умолчании
  }
}
