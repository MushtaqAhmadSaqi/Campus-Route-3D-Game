/**
 * Registry of optional custom `.glb` landmarks placed in `public/models/`.
 * Any file dropped into `public/models/<file>` is detected automatically at build/dev time
 * via `virtual:campus-models` (zero 404 requests when absent).
 */
export interface CustomLandmarkSpec {
  id: string;
  file: string;
  label: string;
  position: [number, number]; // [x, z] meters
  yaw?: number;
  targetHeight: number;
}

export const CUSTOM_LANDMARKS: CustomLandmarkSpec[] = [
  {
    id: 'main-gate',
    file: 'main_gate.glb',
    label: 'COMSATS Main Gate',
    position: [152, 8],
    yaw: Math.PI * 0.5,
    targetHeight: 9.5,
  },
  {
    id: 'library-landmark',
    file: 'library.glb',
    label: 'Junaid Zaidi Library',
    position: [-186, 276],
    yaw: 0,
    targetHeight: 16,
  },
  {
    id: 'mosque-dome',
    file: 'mosque_dome.glb',
    label: 'COMSATS Mosque Dome',
    position: [-61, -32],
    yaw: 0,
    targetHeight: 18,
  },
];
