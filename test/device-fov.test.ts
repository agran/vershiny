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
  modelFromUserAgent,
} from "../src/core/device-fov";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
});

describe("modelFromUserAgent", () => {
  it("достаёт модель, где её не скрыли", () => {
    expect(
      modelFromUserAgent(
        "Mozilla/5.0 (Linux; arm_64; Android 12; M2102J20SG) YaBrowser/22.7",
      ),
    ).toBe("M2102J20SG");
    expect(
      modelFromUserAgent(
        "Mozilla/5.0 (Linux; Android 8.0.0; SM-G950F Build/R16NW) Chrome/70",
      ),
    ).toBe("SM-G950F");
    expect(
      modelFromUserAgent(
        "Mozilla/5.0 (Linux; Android 14; moto g54 5G) Chrome/124",
      ),
    ).toBe("moto g54 5G");
  });

  it("отбрасывает «K», служебные слова Firefox и не-Android", () => {
    expect(
      modelFromUserAgent("Mozilla/5.0 (Linux; Android 10; K) Chrome/124"),
    ).toBeNull();
    expect(
      modelFromUserAgent(
        "Mozilla/5.0 (Android 14; Mobile; rv:126.0) Gecko/126.0",
      ),
    ).toBeNull();
    expect(
      modelFromUserAgent("Mozilla/5.0 (Android 14; Tablet; rv:126.0)"),
    ).toBeNull();
    expect(
      modelFromUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5)"),
    ).toBeNull();
  });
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

  it("новинки вне таблицы получают значение по семейству кода", () => {
    expect(fovForModel("SM-S999B")).toBeCloseTo(fovFromEquivMm(24), 6);
    expect(fovForModel("SM-A999F")).toBeCloseTo(fovFromEquivMm(26), 6);
    expect(fovForModel("Pixel 12 Pro")).toBeCloseTo(fovFromEquivMm(25), 6);
    expect(fovForModel("Infinix X9999")).toBeCloseTo(fovFromEquivMm(27), 6);
    // Точная запись сильнее семейства: S22 Ultra — 23 мм, а не 24 как у SM-S9
    expect(fovForModel("SM-S908B")).toBeCloseTo(fovFromEquivMm(23), 6);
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

  it("Android с моделью вне базы и без семейства получает самое частое — 26 мм", async () => {
    vi.stubGlobal("navigator", {
      userAgentData: {
        platform: "Android",
        getHighEntropyValues: async () => ({ model: "XYZ-123" }),
      },
    });
    await detectDeviceFov();
    expect(getDeviceFovDeg()).toBeCloseTo(fovFromEquivMm(26), 6);
  });
});

describe("getDeviceFovDeg по платформе", () => {
  /** Свежий модуль: результат кешируется на время жизни страницы */
  async function freshFor(userAgent: string, cachedModel?: string) {
    store.clear();
    if (cachedModel) store.set("vershiny-device-model", cachedModel);
    vi.unstubAllGlobals();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    vi.stubGlobal("navigator", { userAgent: userAgent });
    vi.resetModules();
    return import("../src/core/device-fov");
  }

  it("iPhone — 26 мм: модель в Safari скрыта, это самое частое фокусное", async () => {
    const m = await freshFor(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15",
    );
    expect(m.getDeviceFovDeg()).toBeCloseTo(m.fovFromEquivMm(26), 6);
  });

  it("Android без userAgentData (Firefox) — 26 мм", async () => {
    const m = await freshFor("Mozilla/5.0 (Android 14; Mobile; rv:126.0)");
    expect(m.getDeviceFovDeg()).toBeCloseTo(m.fovFromEquivMm(26), 6);
  });

  it("Android с моделью прямо в User-Agent (Яндекс.Браузер, Samsung Internet)", async () => {
    const yandex = await freshFor(
      "Mozilla/5.0 (Linux; arm_64; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 YaBrowser/24.4.4.1015.00 SA/3 Mobile Safari/537.36",
    );
    expect(yandex.getDeviceFovDeg()).toBeCloseTo(yandex.fovFromEquivMm(24), 6);
    const samsung = await freshFor(
      "Mozilla/5.0 (Linux; Android 13; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/24.0 Chrome/117.0.0.0 Mobile Safari/537.36",
    );
    expect(samsung.getDeviceFovDeg()).toBeCloseTo(
      samsung.fovFromEquivMm(26),
      6,
    );
  });

  it("известная модель из кеша важнее платформенного значения", async () => {
    const m = await freshFor("Mozilla/5.0 (Linux; Android 10; K)", "SM-S928B");
    expect(m.getDeviceFovDeg()).toBeCloseTo(m.fovFromEquivMm(24), 6);
  });

  it("десктоп и iPad — null: остаётся общее умолчание", async () => {
    const m = await freshFor(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126",
    );
    expect(m.getDeviceFovDeg()).toBeNull();
    const ipad = await freshFor(
      "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15",
    );
    expect(ipad.getDeviceFovDeg()).toBeNull();
  });
});
