export type TimeOfDay = 'morning' | 'noon' | 'golden-hour' | 'dusk';

export const TIME_OF_DAY_ORDER: TimeOfDay[] = [
  'morning',
  'noon',
  'golden-hour',
  'dusk',
];

export const CAMPUS_ORIGIN = {
  lat: 33.6498708,
  lon: 73.1559487,
  radiusMeters: 650,
  name: 'COMSATS University Islamabad',
} as const;

export const PLAYER_CONFIG = {
  walkSpeed: 5.8,
  sprintSpeed: 10.5,
  jumpVelocity: 7.8,
  gravity: -20,
  capsuleHalfHeight: 0.55,
  capsuleRadius: 0.35,
  eyeHeight: 1.6,
  floorHeight: 3.0,
  thirdPersonDistance: 4.8,
  thirdPersonIndoorDistance: 3.0,
  thirdPersonMinDistance: 0.55,
  thirdPersonMinZoom: 2.0,
  thirdPersonMaxZoom: 9.0,
  thirdPersonIndoorMaxZoom: 3.6,
  cameraCollisionBuffer: 0.25,
  targetAvatarHeight: 1.75,
  shoulderHeight: 1.45,
} as const;

export const BIKE_CONFIG = {
  topSpeed: 26.0, // ~2.5x sprint speed (94 km/h)
  reverseTopSpeed: 5.0,
  acceleration: 18.0,
  brakeDeceleration: 28.0,
  coastFriction: 5.5,
  turnRate: 2.2,
  maxLeanAngle: 0.36,
  wheelRadius: 0.34,
  summonDistance: 2.35,
  interactDistance: 2.7,
  dismountSideOffset: 1.2,
} as const;

export type WeatherMode = 'clear' | 'windy' | 'rain';

export const WEATHER_ORDER: WeatherMode[] = ['clear', 'windy', 'rain'];

export interface WeatherPreset {
  label: string;
  windStrength: number;
  rainFactor: number;
  fogDensityMult: number;
  sunDim: number;
  skyTurbidityAdd: number;
  overcastTint: number;
}

export const WEATHER_PRESETS: Record<WeatherMode, WeatherPreset> = {
  clear: {
    label: 'Clear',
    windStrength: 0.55,
    rainFactor: 0,
    fogDensityMult: 1.0,
    sunDim: 1.0,
    skyTurbidityAdd: 0,
    overcastTint: 0,
  },
  windy: {
    label: 'Windy',
    windStrength: 1.45,
    rainFactor: 0,
    fogDensityMult: 1.12,
    sunDim: 0.94,
    skyTurbidityAdd: 1.4,
    overcastTint: 0.08,
  },
  rain: {
    label: 'Rain',
    windStrength: 1.75,
    rainFactor: 1.0,
    fogDensityMult: 1.65,
    sunDim: 0.58,
    skyTurbidityAdd: 5.5,
    overcastTint: 0.42,
  },
};

export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface GraphicsQualityPreset {
  label: string;
  dpr: [number, number];
  shadowMapSize: number;
  shadowsEnabled: boolean;
  fogNear: number;
  fogFar: number;
  fogDensityScale: number;
  propDensity: number;
  grassCount: number;
  particleCount: number;
  postProcessing: boolean;
}

export const QUALITY_PRESETS: Record<GraphicsQuality, GraphicsQualityPreset> = {
  low: {
    label: 'Low',
    dpr: [0.75, 1],
    shadowMapSize: 1024,
    shadowsEnabled: true,
    fogNear: 180,
    fogFar: 680,
    fogDensityScale: 1.2,
    propDensity: 0.45,
    grassCount: 0,
    particleCount: 0,
    postProcessing: false,
  },
  medium: {
    label: 'Medium',
    dpr: [1, 1.25],
    shadowMapSize: 1024,
    shadowsEnabled: true,
    fogNear: 240,
    fogFar: 920,
    fogDensityScale: 1.0,
    propDensity: 0.78,
    grassCount: 0,
    particleCount: 24,
    postProcessing: false,
  },
  high: {
    label: 'High',
    dpr: [1, 1.5],
    shadowMapSize: 2048,
    shadowsEnabled: true,
    fogNear: 280,
    fogFar: 1200,
    fogDensityScale: 0.9,
    propDensity: 1.0,
    grassCount: 1600,
    particleCount: 48,
    postProcessing: false,
  },
};

export const PORTAL_POCKET_Y = -80;

export interface TimeOfDayPreset {
  label: string;
  sunPosition: [number, number, number];
  sunColor: string;
  sunIntensity: number;
  ambientIntensity: number;
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
  skyTurbidity: number;
  skyRayleigh: number;
  skyZenithColor: string;
  skyHorizonColor: string;
  cloudTint: string;
  fogColor: string;
  fogDensity: number;
  exposure: number;
}

export const TIME_OF_DAY_PRESETS: Record<TimeOfDay, TimeOfDayPreset> = {
  morning: {
    label: 'Morning',
    sunPosition: [115, 118, 72],
    sunColor: '#fff6e4',
    sunIntensity: 3.15,
    ambientIntensity: 0.28,
    hemiSkyColor: '#87c5ff',
    hemiGroundColor: '#9e8d72',
    hemiIntensity: 0.96,
    skyTurbidity: 3.0,
    skyRayleigh: 1.0,
    skyZenithColor: '#1e76d2',
    skyHorizonColor: '#b8e0fc',
    cloudTint: '#ffffff',
    fogColor: '#b7dcf7',
    fogDensity: 0.00042,
    exposure: 1.08,
  },
  noon: {
    label: 'Noon',
    sunPosition: [52, 160, 58],
    sunColor: '#fffbf2',
    sunIntensity: 3.35,
    ambientIntensity: 0.3,
    hemiSkyColor: '#8fceff',
    hemiGroundColor: '#a6967a',
    hemiIntensity: 1.0,
    skyTurbidity: 2.2,
    skyRayleigh: 0.85,
    skyZenithColor: '#196ec9',
    skyHorizonColor: '#c2e4fd',
    cloudTint: '#ffffff',
    fogColor: '#c4e3fb',
    fogDensity: 0.00036,
    exposure: 1.1,
  },
  'golden-hour': {
    label: 'Golden Hour',
    sunPosition: [-145, 38, 64],
    sunColor: '#ffbe78',
    sunIntensity: 2.75,
    ambientIntensity: 0.28,
    hemiSkyColor: '#f0c49b',
    hemiGroundColor: '#7a634b',
    hemiIntensity: 0.82,
    skyTurbidity: 7.5,
    skyRayleigh: 2.2,
    skyZenithColor: '#3a6ba5',
    skyHorizonColor: '#f5be84',
    cloudTint: '#ffe3bd',
    fogColor: '#e8c7a3',
    fogDensity: 0.00068,
    exposure: 1.06,
  },
  dusk: {
    label: 'Dusk',
    sunPosition: [-160, 12, -40],
    sunColor: '#90a2e6',
    sunIntensity: 0.92,
    ambientIntensity: 0.26,
    hemiSkyColor: '#3b4d7c',
    hemiGroundColor: '#262b3b',
    hemiIntensity: 0.68,
    skyTurbidity: 10,
    skyRayleigh: 3.5,
    skyZenithColor: '#131d38',
    skyHorizonColor: '#2c3d63',
    cloudTint: '#6a7ba3',
    fogColor: '#23304f',
    fogDensity: 0.00125,
    exposure: 0.96,
  },
};
