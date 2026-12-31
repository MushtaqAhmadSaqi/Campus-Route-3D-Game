import { CuboidCollider, RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import { PORTAL_POCKET_Y } from '../data/campusConfig';
import type { PortalTemplate } from '../stores/useGameStore';

interface PortalInteriorSceneProps {
  buildingName: string;
  template: PortalTemplate;
}

const ROOM_W = 18;
const ROOM_D = 14;
const ROOM_H = 4.2;

export const PORTAL_EXIT_POS: [number, number, number] = [0, PORTAL_POCKET_Y + 0.05, ROOM_D * 0.5 - 1.2];
export const PORTAL_SPAWN_POS: [number, number, number] = [0, PORTAL_POCKET_Y + 1.15, ROOM_D * 0.5 - 2.6];

function floorColorFor(template: PortalTemplate): string {
  switch (template) {
    case 'mosque':
      return '#1e5e46';
    case 'library':
      return '#7c5d42';
    case 'cafe':
      return '#9c8b78';
    case 'cs-lab':
      return '#b9c2cc';
    default:
      return '#cfc8bc';
  }
}

export function PortalInteriorScene({ template }: PortalInteriorSceneProps) {
  const halfW = ROOM_W * 0.5;
  const halfD = ROOM_D * 0.5;
  const floorColor = floorColorFor(template);

  return (
    <group name="portal-interior-pocket" position={[0, PORTAL_POCKET_Y, 0]}>
      {/* Warm local interior lighting */}
      <pointLight position={[-4, 3.6, -2]} intensity={22} distance={24} color="#fff7e6" />
      <pointLight position={[4, 3.6, -2]} intensity={22} distance={24} color="#fff7e6" />
      <pointLight position={[0, 3.5, 4]} intensity={18} distance={20} color="#e0f2fe" />

      {/* Floor, Ceiling & Walls with Rapier Colliders */}
      <RigidBody type="fixed" colliders={false} friction={0.5}>
        <CuboidCollider args={[halfW, 0.25, halfD]} position={[0, -0.25, 0]} />
        <CuboidCollider args={[halfW, 0.25, halfD]} position={[0, ROOM_H + 0.25, 0]} />
        <CuboidCollider args={[0.25, ROOM_H * 0.5, halfD]} position={[-halfW - 0.25, ROOM_H * 0.5, 0]} />
        <CuboidCollider args={[0.25, ROOM_H * 0.5, halfD]} position={[halfW + 0.25, ROOM_H * 0.5, 0]} />
        <CuboidCollider args={[halfW, ROOM_H * 0.5, 0.25]} position={[0, ROOM_H * 0.5, -halfD - 0.25]} />
        <CuboidCollider args={[halfW, ROOM_H * 0.5, 0.25]} position={[0, ROOM_H * 0.5, halfD + 0.25]} />
      </RigidBody>

      {/* Floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[ROOM_W, ROOM_D]} />
        <meshStandardMaterial color={floorColor} roughness={0.82} />
      </mesh>
      {/* Ceiling */}
      <mesh position={[0, ROOM_H, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[ROOM_W, ROOM_D]} />
        <meshStandardMaterial color="#f1efe9" roughness={0.95} />
      </mesh>
      {/* Four walls */}
      <mesh position={[0, ROOM_H * 0.5, -halfD]} receiveShadow>
        <boxGeometry args={[ROOM_W, ROOM_H, 0.2]} />
        <meshStandardMaterial color="#eae4da" roughness={0.88} />
      </mesh>
      <mesh position={[0, ROOM_H * 0.5, halfD]} receiveShadow>
        <boxGeometry args={[ROOM_W, ROOM_H, 0.2]} />
        <meshStandardMaterial color="#eae4da" roughness={0.88} />
      </mesh>
      <mesh position={[-halfW, ROOM_H * 0.5, 0]} receiveShadow>
        <boxGeometry args={[0.2, ROOM_H, ROOM_D]} />
        <meshStandardMaterial color="#e3ddd2" roughness={0.88} />
      </mesh>
      <mesh position={[halfW, ROOM_H * 0.5, 0]} receiveShadow>
        <boxGeometry args={[0.2, ROOM_H, ROOM_D]} />
        <meshStandardMaterial color="#e3ddd2" roughness={0.88} />
      </mesh>

      {/* Ceiling light strips */}
      {[-4.5, 0, 4.5].map((lx) => (
        <mesh key={lx} position={[lx, ROOM_H - 0.06, -1]}>
          <boxGeometry args={[0.5, 0.06, 6]} />
          <meshStandardMaterial color="#ffffff" emissive="#fef9c3" emissiveIntensity={1.6} />
        </mesh>
      ))}

      {/* Glowing Exit Door */}
      <group position={[0, 0, halfD - 0.25]}>
        <mesh position={[0, 1.25, 0]}>
          <boxGeometry args={[2.0, 2.5, 0.16]} />
          <meshStandardMaterial
            color="#0284c7"
            emissive="#38bdf8"
            emissiveIntensity={0.6}
            transparent
            opacity={0.75}
          />
        </mesh>
        <mesh position={[0, 0.06, -0.95]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.65, 1.0, 24]} />
          <meshStandardMaterial
            color="#38bdf8"
            emissive="#0ea5e9"
            emissiveIntensity={1.6}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>

      {/* Template-specific interior furnishings */}
      {template === 'cs-lab' && (
        <group>
          {/* Projector screen */}
          <mesh position={[0, 2.1, -halfD + 0.18]}>
            <boxGeometry args={[6.4, 2.4, 0.08]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.25} />
          </mesh>
          {/* Computer desk rows */}
          {[-4.2, -1.0, 2.2].map((z) =>
            [-4.5, 0, 4.5].map((x) => (
              <group key={`${x}-${z}`} position={[x, 0, z]}>
                <mesh position={[0, 0.74, 0]} castShadow receiveShadow>
                  <boxGeometry args={[3.2, 0.08, 0.85]} />
                  <meshStandardMaterial color="#d4c7b4" roughness={0.72} />
                </mesh>
                {[-1.0, 0, 1.0].map((mx) => (
                  <mesh key={mx} position={[mx, 1.06, -0.15]}>
                    <boxGeometry args={[0.56, 0.36, 0.06]} />
                    <meshStandardMaterial color="#0f172a" emissive="#38bdf8" emissiveIntensity={0.45} />
                  </mesh>
                ))}
                {[-1.0, 0, 1.0].map((cx) => (
                  <mesh key={`c-${cx}`} position={[cx, 0.42, 0.65]}>
                    <boxGeometry args={[0.45, 0.48, 0.42]} />
                    <meshStandardMaterial color="#334155" />
                  </mesh>
                ))}
              </group>
            ))
          )}
        </group>
      )}

      {template === 'lecture-hall' && (
        <group>
          <mesh position={[0, 2.0, -halfD + 0.18]}>
            <boxGeometry args={[7.2, 2.2, 0.08]} />
            <meshStandardMaterial color="#1f4e3d" roughness={0.65} />
          </mesh>
          {/* Podium */}
          <mesh position={[-3.2, 0.55, -halfD + 1.8]} castShadow>
            <boxGeometry args={[0.8, 1.1, 0.6]} />
            <meshStandardMaterial color="#7a5230" roughness={0.75} />
          </mesh>
          {[-3.4, -1.2, 1.0, 3.2].map((z) =>
            [-4.2, 0, 4.2].map((x) => (
              <group key={`${x}-${z}`} position={[x, 0, z]}>
                <mesh position={[0, 0.72, 0]} castShadow>
                  <boxGeometry args={[2.8, 0.08, 0.62]} />
                  <meshStandardMaterial color="#9e7248" roughness={0.78} />
                </mesh>
                <mesh position={[0, 0.4, 0.5]}>
                  <boxGeometry args={[2.6, 0.44, 0.4]} />
                  <meshStandardMaterial color="#3d4957" />
                </mesh>
              </group>
            ))
          )}
        </group>
      )}

      {template === 'library' && (
        <group>
          {/* Bookshelves along back and side walls */}
          {[-5.5, -2.0, 2.0, 5.5].map((x) => (
            <mesh key={x} position={[x, 1.35, -halfD + 0.8]} castShadow>
              <boxGeometry args={[2.6, 2.7, 0.55]} />
              <meshStandardMaterial color="#6e4a2e" roughness={0.85} />
            </mesh>
          ))}
          {[-3.5, 1.2].map((z) =>
            [-3.8, 3.8].map((x) => (
              <group key={`${x}-${z}`} position={[x, 0, z]}>
                <mesh position={[0, 0.76, 0]} castShadow>
                  <boxGeometry args={[3.8, 0.1, 1.4]} />
                  <meshStandardMaterial color="#8f6642" roughness={0.74} />
                </mesh>
                {[-1.2, 0, 1.2].map((cx) => (
                  <mesh key={cx} position={[cx, 0.44, 0.95]}>
                    <boxGeometry args={[0.45, 0.48, 0.42]} />
                    <meshStandardMaterial color="#475569" />
                  </mesh>
                ))}
              </group>
            ))
          )}
        </group>
      )}

      {template === 'cafe' && (
        <group>
          {/* Service counter */}
          <mesh position={[0, 0.58, -halfD + 2.2]} castShadow>
            <boxGeometry args={[8.5, 1.16, 1.1]} />
            <meshStandardMaterial color="#6f4e37" roughness={0.7} />
          </mesh>
          {[-3.2, 0.6].map((z) =>
            [-5.0, -1.6, 1.8, 5.2].map((x) => (
              <group key={`${x}-${z}`} position={[x, 0, z]}>
                <mesh position={[0, 0.74, 0]} castShadow>
                  <cylinderGeometry args={[0.75, 0.75, 0.08, 12]} />
                  <meshStandardMaterial color="#e7d7c1" roughness={0.6} />
                </mesh>
                <mesh position={[0, 0.37, 0]}>
                  <cylinderGeometry args={[0.1, 0.14, 0.74, 8]} />
                  <meshStandardMaterial color="#334155" />
                </mesh>
              </group>
            ))
          )}
        </group>
      )}

      {template === 'mosque' && (
        <group>
          {/* Mihrab niche accent */}
          <mesh position={[0, 1.8, -halfD + 0.2]}>
            <boxGeometry args={[2.8, 3.6, 0.22]} />
            <meshStandardMaterial color="#0f766e" roughness={0.65} />
          </mesh>
          {/* Prayer row lines */}
          {[-4.5, -2.5, -0.5, 1.5, 3.5].map((z) => (
            <mesh key={z} position={[0, 0.02, z]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[ROOM_W - 2, 0.14]} />
              <meshStandardMaterial color="#e2c985" />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
}
