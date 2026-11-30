/**
 * Калибровка датчиков: поправки, которые совмещают нарисованный горизонт
 * с реальным кадром камеры (AR, ROADMAP 2.3, ALGORITHMS.md §3).
 *
 * Три независимые причины расхождения:
 *
 *   - **азимут** — железо в кармане, соседняя машина, дешёвый магнитометр.
 *     (Магнитное склонение — самая большая систематика — убирается до этого
 *     автоматически: core/declination.ts, WMM по положению GPS.) Свайп по
 *     кадру двигает контуры вбок, поправка запоминается;
 *   - **наклон** — телефон редко держат ровно, да и датчик наклона на дешёвых
 *     аппаратах уезжает на пару градусов;
 *   - **поле зрения камеры** — самая частая причина, о которой не думают.
 *     Панорама рисуется с расчётным углом обзора, а объектив у каждого
 *     телефона свой: если углы разошлись, контуры совпадут по центру кадра и
 *     разъедутся к краям, сколько ни крути азимут. Ползунок «поле зрения»
 *     растягивает картинку под конкретный аппарат.
 *
 * Поправки переживают перезапуск: раньше подстройка свайпом жила до
 * перезагрузки страницы, и в следующий выход её приходилось делать заново.
 */

/** Угол обзора по длинной стороне кадра по умолчанию — примерно как у камеры телефона */
export const DEFAULT_CAMERA_FOV_DEG = 70;

/**
 * Угол обзора «по умолчанию» для этого аппарата: по базе моделей и запасным
 * значениям (Android, iPhone), иначе общий. К нему возвращает сброс калибровки
 * и кнопка геопозиции.
 */
export function defaultCameraFovDeg(): number {
  return getDeviceFovDeg() ?? DEFAULT_CAMERA_FOV_DEG;
}

/** Действующий угол обзора: подстроенный вручную, а если его нет — по умолчанию */
export function getCameraFovDeg(): number {
  return getCalibration().cameraFovDeg ?? defaultCameraFovDeg();
}

import { getDeviceFovDeg } from "./device-fov";

const STORAGE_KEY = "vershiny-calibration";

/**
 * Версия модели калибровки. 1 — опорная ось AR/фото сменилась с 0.62 на
 * 0.5; 2 — AR/фото перешли с линейной модели на pinhole. В обоих случаях
 * прежние tiltDeg/cameraFovDeg поглощали систематику старой модели и после
 * смены вредны — при устаревшей версии они сбрасываются, азимут сохраняется.
 */
export const CALIBRATION_VERSION = 2;

export interface Calibration {
  /** Поправка азимута, градусы (прибавляется к показаниям компаса) */
  azimuthDeg: number;
  /** Поправка наклона, градусы (плюс — горизонт выше) */
  tiltDeg: number;
  /** Поле зрения камеры по длинной стороне кадра, градусы; null — расчётное */
  cameraFovDeg: number | null;
  /**
   * Автосовмещение по кадру отключено (неустойчиво на текущем этапе,
   * только сбивает с толку). Поле оставлено для совместимости хранилища
   * и всегда false.
   */
  autoCalibrate: boolean;
  /** Версия модели, при которой поправки подбирались */
  version: number;
}

export const DEFAULT_CALIBRATION: Calibration = {
  azimuthDeg: 0,
  tiltDeg: 0,
  cameraFovDeg: null,
  autoCalibrate: false,
  version: CALIBRATION_VERSION,
};

/** Границы ползунков: за ними подстройка перестаёт быть подстройкой.
 * Минимум поля зрения — 10°: у телефонов есть телевики (5× ≈ 16°, 10× ≈ 8°),
 * и AR-оверлею надо позволять такие углы (40° отсекали телефото целиком) */
export const CALIBRATION_LIMITS = {
  tiltDeg: 20,
  fovMinDeg: 10,
  fovMaxDeg: 120,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Приведение к допустимым значениям (в хранилище мог остаться мусор) */
export function normalizeCalibration(
  raw: Partial<Calibration> | null,
): Calibration {
  if (!raw) return { ...DEFAULT_CALIBRATION };
  const azimuth = Number(raw.azimuthDeg);
  const azimuthNorm = Number.isFinite(azimuth)
    ? (((azimuth % 360) + 540) % 360) - 180
    : 0;
  const version = Number(raw.version);
  // Старая модель проекции: tilt и FOV подбирались под неё (опорная ось 0.62
  // или линейная анизотропия) — после смены они вредны, сбрасываем.
  // Азимут компаса от модели проекции не зависит — сохраняем
  if (!Number.isFinite(version) || version < CALIBRATION_VERSION) {
    return {
      azimuthDeg: azimuthNorm,
      tiltDeg: 0,
      cameraFovDeg: null,
      autoCalibrate: false,
      version: CALIBRATION_VERSION,
    };
  }
  const tilt = Number(raw.tiltDeg);
  const fov = raw.cameraFovDeg == null ? null : Number(raw.cameraFovDeg);
  return {
    azimuthDeg: azimuthNorm,
    tiltDeg: Number.isFinite(tilt)
      ? clamp(tilt, -CALIBRATION_LIMITS.tiltDeg, CALIBRATION_LIMITS.tiltDeg)
      : 0,
    cameraFovDeg:
      fov != null && Number.isFinite(fov)
        ? clamp(fov, CALIBRATION_LIMITS.fovMinDeg, CALIBRATION_LIMITS.fovMaxDeg)
        : null,
    autoCalibrate: false,
    version: CALIBRATION_VERSION,
  };
}

let current: Calibration | null = null;

export function getCalibration(): Calibration {
  if (current) return current;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    current = normalizeCalibration(stored ? JSON.parse(stored) : null);
  } catch {
    current = { ...DEFAULT_CALIBRATION }; // приватный режим или битый JSON
  }
  return current;
}

/** Изменить поправки. Возвращает применённые значения */
export function setCalibration(patch: Partial<Calibration>): Calibration {
  current = normalizeCalibration({ ...getCalibration(), ...patch });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Без хранилища поправка живёт до перезагрузки — это лучше, чем ничего
  }
  return current;
}

export function resetCalibration(): Calibration {
  return setCalibration({ ...DEFAULT_CALIBRATION });
}
