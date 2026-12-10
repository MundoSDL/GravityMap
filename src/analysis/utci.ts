// src/analysis/utci.ts
// The Universal Thermal Climate Index (UTCI): the air temperature, in a calm reference setting,
// that would load a person's body as much as the real wind, sun, heat radiation and humidity do.
// It works anywhere on Earth and is the usual measure of outdoor comfort.
//
// The index is Bröde et al. (2012), "Deriving the operational procedure for the Universal
// Thermal Climate Index (UTCI)", Int. J. Biometeorol. 56, 481–494 (utci.org). It is a
// polynomial fit of 210 terms to the Fiala body-heat model, so it is quick enough to run for
// every cell of a map. The coefficients were read from the open implementation in
// pythermalcomfort (MIT) and checked against it (see tests/unit/utci.test.ts).

/** Valid range of the fit; outside it the polynomial can return nonsense. */
export const UTCI_LIMITS = {
  taMin: -50,
  taMax: 50,
  /** Tmrt − Ta, °C. */
  radiantMin: -30,
  radiantMax: 70,
  /** Wind at 10 m, m/s. */
  windMin: 0.5,
  windMax: 17,
} as const;

/** [coefficient, power of Ta, power of wind, power of (Tmrt − Ta), power of vapour pressure]. */
const TERMS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [1.0, 1, 0, 0, 0],
  [0.607562052, 0, 0, 0, 0],
  [-0.0227712343, 1, 0, 0, 0],
  [0.0008064702490000001, 2, 0, 0, 0],
  [-0.00015427137200000002, 3, 0, 0, 0],
  [-3.24651735e-6, 4, 0, 0, 0],
  [7.32602852e-8, 5, 0, 0, 0],
  [1.3595907300000002e-9, 6, 0, 0, 0],
  [-2.2583652, 0, 1, 0, 0],
  [0.0880326035, 1, 1, 0, 0],
  [0.00216844454, 2, 1, 0, 0],
  [-1.53347087e-5, 3, 1, 0, 0],
  [-5.729837039999999e-7, 4, 1, 0, 0],
  [-2.55090145e-9, 5, 1, 0, 0],
  [-0.751269505, 0, 2, 0, 0],
  [-0.00408350271, 1, 2, 0, 0],
  [-5.2167067500000005e-5, 2, 2, 0, 0],
  [1.9454466699999997e-6, 3, 2, 0, 0],
  [1.1409953100000001e-8, 4, 2, 0, 0],
  [0.158137256, 0, 3, 0, 0],
  [-6.572631430000001e-5, 1, 3, 0, 0],
  [2.2269752399999997e-7, 2, 3, 0, 0],
  [-4.1611703100000005e-8, 3, 3, 0, 0],
  [-0.0127762753, 0, 4, 0, 0],
  [9.66891875e-6, 1, 4, 0, 0],
  [2.5278585200000004e-9, 2, 4, 0, 0],
  [0.00045630667200000004, 0, 5, 0, 0],
  [-1.7420254599999998e-7, 1, 5, 0, 0],
  [-5.91491269e-6, 0, 6, 0, 0],
  [0.398374029, 0, 0, 1, 0],
  [0.00018394531400000002, 1, 0, 1, 0],
  [-0.00017375451, 2, 0, 1, 0],
  [-7.607811589999999e-7, 3, 0, 1, 0],
  [3.77830287e-8, 4, 0, 1, 0],
  [5.430796730000001e-10, 5, 0, 1, 0],
  [-0.0200518269, 0, 1, 1, 0],
  [0.000892859837, 1, 1, 1, 0],
  [3.4543304799999997e-6, 2, 1, 1, 0],
  [-3.7792577399999997e-7, 3, 1, 1, 0],
  [-1.69699377e-9, 4, 1, 1, 0],
  [0.00016999241500000002, 0, 2, 1, 0],
  [-4.99204314e-5, 1, 2, 1, 0],
  [2.4741717799999996e-7, 2, 2, 1, 0],
  [1.07596466e-8, 3, 2, 1, 0],
  [8.492429320000001e-5, 0, 3, 1, 0],
  [1.35191328e-6, 1, 3, 1, 0],
  [-6.21531254e-9, 2, 3, 1, 0],
  [-4.99410301e-6, 0, 4, 1, 0],
  [-1.89489258e-8, 1, 4, 1, 0],
  [8.153001140000001e-8, 0, 5, 1, 0],
  [0.00075504309, 0, 0, 2, 0],
  [-5.650952150000001e-5, 1, 0, 2, 0],
  [-4.52166564e-7, 2, 0, 2, 0],
  [2.46688878e-8, 3, 0, 2, 0],
  [2.42674348e-10, 4, 0, 2, 0],
  [0.00015454725, 0, 1, 2, 0],
  [5.2411097e-6, 1, 1, 2, 0],
  [-8.75874982e-8, 2, 1, 2, 0],
  [-1.50743064e-9, 3, 1, 2, 0],
  [-1.56236307e-5, 0, 2, 2, 0],
  [-1.33895614e-7, 1, 2, 2, 0],
  [2.4970982400000004e-9, 2, 2, 2, 0],
  [6.51711721e-7, 0, 3, 2, 0],
  [1.94960053e-9, 1, 3, 2, 0],
  [-1.0036111299999999e-8, 0, 4, 2, 0],
  [-1.2120667300000002e-5, 0, 0, 3, 0],
  [-2.1820366e-7, 1, 0, 3, 0],
  [7.512694820000001e-9, 2, 0, 3, 0],
  [9.79063848e-11, 3, 0, 3, 0],
  [1.25006734e-6, 0, 1, 3, 0],
  [-1.8158473600000001e-9, 1, 1, 3, 0],
  [-3.5219767100000004e-10, 2, 1, 3, 0],
  [-3.3651463e-8, 0, 2, 3, 0],
  [1.3590835900000001e-10, 1, 2, 3, 0],
  [4.1703262e-10, 0, 3, 3, 0],
  [-1.3036902500000002e-9, 0, 0, 4, 0],
  [4.1390846100000003e-10, 1, 0, 4, 0],
  [9.22652254e-12, 2, 0, 4, 0],
  [-5.08220384e-9, 0, 1, 4, 0],
  [-2.2473096099999998e-11, 1, 1, 4, 0],
  [1.17139133e-10, 0, 2, 4, 0],
  [6.62154879e-10, 0, 0, 5, 0],
  [4.0386326e-13, 1, 0, 5, 0],
  [1.95087203e-12, 0, 1, 5, 0],
  [-4.73602469e-12, 0, 0, 6, 0],
  [5.12733497, 0, 0, 0, 1],
  [-0.312788561, 1, 0, 0, 1],
  [-0.0196701861, 2, 0, 0, 1],
  [0.0009996908700000001, 3, 0, 0, 1],
  [9.51738512e-6, 4, 0, 0, 1],
  [-4.66426341e-7, 5, 0, 0, 1],
  [0.548050612, 0, 1, 0, 1],
  [-0.00330552823, 1, 1, 0, 1],
  [-0.0016411944, 2, 1, 0, 1],
  [-5.16670694e-6, 3, 1, 0, 1],
  [9.526924319999999e-7, 4, 1, 0, 1],
  [-0.0429223622, 0, 2, 0, 1],
  [0.00500845667, 1, 2, 0, 1],
  [1.00601257e-6, 2, 2, 0, 1],
  [-1.81748644e-6, 3, 2, 0, 1],
  [-0.0012581350200000002, 0, 3, 0, 1],
  [-0.000179330391, 1, 3, 0, 1],
  [2.3499444099999997e-6, 2, 3, 0, 1],
  [0.00012973580800000001, 0, 4, 0, 1],
  [1.2906487e-6, 1, 4, 0, 1],
  [-2.28558686e-6, 0, 5, 0, 1],
  [-0.0369476348, 0, 0, 1, 1],
  [0.00162325322, 1, 0, 1, 1],
  [-3.1427968000000004e-5, 2, 0, 1, 1],
  [2.59835559e-6, 3, 0, 1, 1],
  [-4.77136523e-8, 4, 0, 1, 1],
  [0.0086420339, 0, 1, 1, 1],
  [-0.000687405181, 1, 1, 1, 1],
  [-9.138638719999999e-6, 2, 1, 1, 1],
  [5.15916806e-7, 3, 1, 1, 1],
  [-3.5921747600000004e-5, 0, 2, 1, 1],
  [3.2869651100000006e-5, 1, 2, 1, 1],
  [-7.10542454e-7, 2, 2, 1, 1],
  [-1.243823e-5, 0, 3, 1, 1],
  [-7.385844e-9, 1, 3, 1, 1],
  [2.2060929599999998e-7, 0, 4, 1, 1],
  [-0.0007324691800000001, 0, 0, 2, 1],
  [-1.8738196400000002e-5, 1, 0, 2, 1],
  [4.80925239e-6, 2, 0, 2, 1],
  [-8.7549204e-8, 3, 0, 2, 1],
  [2.7786293000000003e-5, 0, 1, 2, 1],
  [-5.06004592e-6, 1, 1, 2, 1],
  [1.14325367e-7, 2, 1, 2, 1],
  [2.53016723e-6, 0, 2, 2, 1],
  [-1.72857035e-8, 1, 2, 2, 1],
  [-3.9507939799999996e-8, 0, 3, 2, 1],
  [-3.59413173e-7, 0, 0, 3, 1],
  [7.043880459999999e-7, 1, 0, 3, 1],
  [-1.89309167e-8, 2, 0, 3, 1],
  [-4.797687309999999e-7, 0, 1, 3, 1],
  [7.96079978e-9, 1, 1, 3, 1],
  [1.6289705800000001e-9, 0, 2, 3, 1],
  [3.94367674e-8, 0, 0, 4, 1],
  [-1.18566247e-9, 1, 0, 4, 1],
  [3.3467804100000003e-10, 0, 1, 4, 1],
  [-1.15606447e-10, 0, 0, 5, 1],
  [-2.80626406, 0, 0, 0, 2],
  [0.548712484, 1, 0, 0, 2],
  [-0.0039942841, 2, 0, 0, 2],
  [-0.000954009191, 3, 0, 0, 2],
  [1.93090978e-5, 4, 0, 0, 2],
  [-0.308806365, 0, 1, 0, 2],
  [0.0116952364, 1, 1, 0, 2],
  [0.000495271903, 2, 1, 0, 2],
  [-1.90710882e-5, 3, 1, 0, 2],
  [0.00210787756, 0, 2, 0, 2],
  [-0.0006984457380000001, 1, 2, 0, 2],
  [2.30109073e-5, 2, 2, 0, 2],
  [0.00041785659, 0, 3, 0, 2],
  [-1.2704387100000003e-5, 1, 3, 0, 2],
  [-3.04620472e-6, 0, 4, 0, 2],
  [0.0514507424, 0, 0, 1, 2],
  [-0.00432510997, 1, 0, 1, 2],
  [8.99281156e-5, 2, 0, 1, 2],
  [-7.146639429999999e-7, 3, 0, 1, 2],
  [-0.000266016305, 0, 1, 1, 2],
  [0.000263789586, 1, 1, 1, 2],
  [-7.0119900299999996e-6, 2, 1, 1, 2],
  [-0.00010682330600000001, 0, 2, 1, 2],
  [3.61341136e-6, 1, 2, 1, 2],
  [2.29748967e-7, 0, 3, 1, 2],
  [0.000304788893, 0, 0, 2, 2],
  [-6.42070836e-5, 1, 0, 2, 2],
  [1.16257971e-6, 2, 0, 2, 2],
  [7.680233839999999e-6, 0, 1, 2, 2],
  [-5.47446896e-7, 1, 1, 2, 2],
  [-3.5993791e-8, 0, 2, 2, 2],
  [-4.36497725e-6, 0, 0, 3, 2],
  [1.6873796899999998e-7, 1, 0, 3, 2],
  [2.67489271e-8, 0, 1, 3, 2],
  [3.2392689700000003e-9, 0, 0, 4, 2],
  [-0.0353874123, 0, 0, 0, 3],
  [-0.22120119, 1, 0, 0, 3],
  [0.0155126038, 2, 0, 0, 3],
  [-0.000263917279, 3, 0, 0, 3],
  [0.0453433455, 0, 1, 0, 3],
  [-0.00432943862, 1, 1, 0, 3],
  [0.000145389826, 2, 1, 0, 3],
  [0.00021750861000000002, 0, 2, 0, 3],
  [-6.66724702e-5, 1, 2, 0, 3],
  [3.3321714e-5, 0, 3, 0, 3],
  [-0.00226921615, 0, 0, 1, 3],
  [0.000380261982, 1, 0, 1, 3],
  [-5.45314314e-9, 2, 0, 1, 3],
  [-0.0007963554480000001, 0, 1, 1, 3],
  [2.5345803400000005e-5, 1, 1, 1, 3],
  [-6.3122365800000004e-6, 0, 2, 1, 3],
  [0.000302122035, 0, 0, 2, 3],
  [-4.77403547e-6, 1, 0, 2, 3],
  [1.73825715e-6, 0, 1, 2, 3],
  [-4.09087898e-7, 0, 0, 3, 3],
  [0.614155345, 0, 0, 0, 4],
  [-0.0616755931, 1, 0, 0, 4],
  [0.00133374846, 2, 0, 0, 4],
  [0.00355375387, 0, 1, 0, 4],
  [-0.0005130278510000001, 1, 1, 0, 4],
  [0.00010244975700000002, 0, 2, 0, 4],
  [-0.00148526421, 0, 0, 1, 4],
  [-4.11469183e-5, 1, 0, 1, 4],
  [-6.80434415e-6, 0, 1, 1, 4],
  [-9.77675906e-6, 0, 0, 2, 4],
  [0.0882773108, 0, 0, 0, 5],
  [-0.00301859306, 1, 0, 0, 5],
  [0.00104452989, 0, 1, 0, 5],
  [0.000247090539, 0, 0, 1, 5],
  [0.00148348065, 0, 0, 0, 6],
];

/** Saturation vapour pressure over water in hPa (Hardy 1998, as in the UTCI reference code). */
export function saturationVapourPressureHpa(taC: number): number {
  const g = [
    -2836.5744, -6028.076559, 19.54263612, -0.02737830188, 0.000016261698, 7.0229056e-10,
    -1.8680009e-13,
  ];
  const tk = taC + 273.15;
  let es = 2.7150305 * Math.log(tk);
  for (let i = 0; i < g.length; i++) es += g[i]! * Math.pow(tk, i - 2);
  return Math.exp(es) * 0.01;
}

/** Water vapour pressure in kPa from air temperature (°C) and relative humidity (%). */
export function vapourPressureKpa(taC: number, rhPercent: number): number {
  return (saturationVapourPressureHpa(taC) * (rhPercent / 100)) / 10;
}

function powers(x: number): number[] {
  const p = [1, x];
  for (let i = 2; i <= 6; i++) p.push(p[i - 1]! * x);
  return p;
}

/**
 * UTCI in °C.
 * @param taC air temperature, °C
 * @param tmrtC mean radiant temperature, °C
 * @param windMs wind speed 10 m above ground, m/s (kept within 0.5–17, the range of the fit)
 * @param rhPercent relative humidity, %
 */
export function utci(taC: number, tmrtC: number, windMs: number, rhPercent: number): number {
  const v = Math.min(UTCI_LIMITS.windMax, Math.max(UTCI_LIMITS.windMin, windMs));
  const ta = powers(taC);
  const wv = powers(v);
  const dr = powers(tmrtC - taC);
  const pa = powers(vapourPressureKpa(taC, Math.min(100, Math.max(0, rhPercent))));
  let sum = 0;
  for (const [c, a, b, d, e] of TERMS) sum += c * ta[a]! * wv[b]! * dr[d]! * pa[e]!;
  return sum;
}

/** True when the inputs are inside the range the fit was made for. */
export function utciInRange(taC: number, tmrtC: number, windMs: number): boolean {
  return (
    taC >= UTCI_LIMITS.taMin &&
    taC <= UTCI_LIMITS.taMax &&
    tmrtC - taC >= UTCI_LIMITS.radiantMin &&
    tmrtC - taC <= UTCI_LIMITS.radiantMax &&
    windMs >= UTCI_LIMITS.windMin &&
    windMs <= UTCI_LIMITS.windMax
  );
}

export type UtciCategoryId =
  | 'extreme-cold'
  | 'very-strong-cold'
  | 'strong-cold'
  | 'moderate-cold'
  | 'slight-cold'
  | 'none'
  | 'moderate-heat'
  | 'strong-heat'
  | 'very-strong-heat'
  | 'extreme-heat';

export interface UtciCategory {
  id: UtciCategoryId;
  /** Upper edge in °C; a value on the edge belongs to this category. */
  upTo: number;
  /** Colour of the category in the legend. */
  color: string;
}

/** The ten UTCI thermal stress categories, coldest first. */
export const UTCI_CATEGORIES: readonly UtciCategory[] = [
  { id: 'extreme-cold', upTo: -40, color: '#1f2d5c' },
  { id: 'very-strong-cold', upTo: -27, color: '#2f4a8f' },
  { id: 'strong-cold', upTo: -13, color: '#4a74bd' },
  { id: 'moderate-cold', upTo: 0, color: '#7aa5d6' },
  { id: 'slight-cold', upTo: 9, color: '#b3d0e8' },
  { id: 'none', upTo: 26, color: '#cfe3c4' },
  { id: 'moderate-heat', upTo: 32, color: '#f3d98a' },
  { id: 'strong-heat', upTo: 38, color: '#eba25b' },
  { id: 'very-strong-heat', upTo: 46, color: '#cf5a2c' },
  { id: 'extreme-heat', upTo: Infinity, color: '#7d1d12' },
];

export function utciCategory(value: number): UtciCategory {
  return UTCI_CATEGORIES.find((c) => value <= c.upTo) ?? UTCI_CATEGORIES[9]!;
}

/** Map colour ramp for the UTCI overlay: (°C, colour). Pale green marks "no thermal stress". */
export const UTCI_STOPS: ReadonlyArray<[number, string]> = [
  [-27, '#2f4a8f'],
  [-13, '#4a74bd'],
  [0, '#7aa5d6'],
  [9, '#c4dcc9'],
  [17, '#d4e6c3'],
  [26, '#e9e5a6'],
  [32, '#f1c56f'],
  [38, '#e08a43'],
  [46, '#c04a24'],
  [52, '#7d1d12'],
];
