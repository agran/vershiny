/**
 * Угол обзора по модели телефона: сопоставление Build.MODEL с базой камер
 * и перевод фокусного расстояния в угол по длинной стороне кадра.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { DEVICE_CAMERAS } from "../src/core/device-camera-db";
import {
  detectDeviceFov,
  fovForModel,
  fovFromEquivMm,
  getDeviceFovDeg,
} from "../src/core/device-fov";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
});

describe("fovFromEquivMm", () => {
  it("24 мм (35 мм-эквивалент) даёт ≈71.6° по длинной стороне", () => {
    expect(fovFromEquivMm(24)).toBeCloseTo(71.6, 1);
  });

  it("чем длиннее фокусное, тем уже угол", () => {
    expect(fovFromEquivMm(23)).toBeGreaterThan(fovFromEquivMm(26));
  });
});

describe("fovForModel", () => {
  it("находит Samsung по коду с региональной буквой", () => {
    expect(fovForModel("SM-S918B")).toBeCloseTo(fovFromEquivMm(24), 6);
    expect(fovForModel("sm-s908u")).toBeCloseTo(fovFromEquivMm(23), 6);
  });

  it("при нескольких префиксах побеждает самый длинный", () => {
    expect(fovForModel("Pixel 8")).toBeCloseTo(fovFromEquivMm(25), 6);
    expect(fovForModel("Pixel 8 Pro")).toBeCloseTo(fovFromEquivMm(25), 6);
    expect(fovForModel("Pixel 8a")).toBeCloseTo(fovFromEquivMm(26), 6);
    expect(fovForModel("Pixel 6a")).toBeCloseTo(fovFromEquivMm(26), 6);
  });

  it("находит популярные в России модели по Build.MODEL", () => {
    expect(fovForModel("2312DRA50G")).toBeCloseTo(fovFromEquivMm(26), 6); // Redmi Note 13 Pro
    expect(fovForModel("23127PN0CG")).toBeCloseTo(fovFromEquivMm(23), 6); // Xiaomi 14
    expect(fovForModel("23053RN02Y")).toBeCloseTo(fovFromEquivMm(27), 6); // Redmi 12
    expect(fovForModel("RMX3771")).toBeCloseTo(fovFromEquivMm(26), 6); // realme 11 Pro
    expect(fovForModel("Infinix X6528B")).toBeCloseTo(fovFromEquivMm(27), 6); // Hot 40i
    expect(fovForModel("DNP-NX9")).toBeCloseTo(fovFromEquivMm(24), 6); // Honor 400 Pro
    expect(fovForModel("moto g84 5G")).toBeCloseTo(fovFromEquivMm(26), 6);
  });

  it("при пересечении префиксов Redmi Note 12 Pro не съедается POCO X5 Pro", () => {
    // 22101320 (POCO X5 Pro) и 22101316 (Redmi Note 12 Pro) — общий префикс 2210132/22101
    expect(fovForModel("22101320G")).toBeCloseTo(fovFromEquivMm(26), 6);
    expect(fovForModel("22101316UG")).toBeCloseTo(fovFromEquivMm(26), 6);
    expect(fovForModel("2210132G")).toBeCloseTo(fovFromEquivMm(23), 6); // Xiaomi 13 Pro
  });

  it("неизвестная модель и скрытая «K» — null", () => {
    expect(fovForModel("K")).toBeNull();
    expect(fovForModel("")).toBeNull();
    expect(fovForModel(undefined)).toBeNull();
    expect(fovForModel("XYZ-123")).toBeNull();
  });

  it("префиксы в базе уникальны: дубль означает, что вторая запись недостижима", () => {
    const seen = new Map<string, string>();
    for (const d of DEVICE_CAMERAS) {
      for (const m of d.models) {
        expect(
          seen.get(m),
          `${m}: ${d.name} vs ${seen.get(m)}`,
        ).toBeUndefined();
        seen.set(m, d.name);
      }
    }
    expect(DEVICE_CAMERAS.length).toBeGreaterThanOrEqual(200);
  });

  it("все значения базы дают правдоподобный угол", () => {
    for (const d of DEVICE_CAMERAS) {
      const fov = fovFromEquivMm(d.equivMm);
      expect(fov, d.name).toBeGreaterThan(60);
      expect(fov, d.name).toBeLessThan(80);
    }
  });
});

describe("detectDeviceFov", () => {
  beforeEach(() => {
    store.clear();
    vi.unstubAllGlobals();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
  });

  it("не Android — ничего не меняет", async () => {
    vi.stubGlobal("navigator", {
      userAgentData: { platform: "Windows", getHighEntropyValues: vi.fn() },
    });
    expect(await detectDeviceFov()).toBe(false);
  });

  it("Android: берёт модель из userAgentData и кеширует её", async () => {
    vi.stubGlobal("navigator", {
      userAgentData: {
        platform: "Android",
        getHighEntropyValues: async () => ({ model: "SM-S928B" }),
      },
    });
    expect(await detectDeviceFov()).toBe(true);
    expect(getDeviceFovDeg()).toBeCloseTo(fovFromEquivMm(24), 6);
    expect(store.get("vershiny-device-model")).toBe("SM-S928B");
  });
});
